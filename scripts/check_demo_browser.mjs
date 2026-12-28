#!/usr/bin/env node
// Headless Chrome check for the zero-spend /demo page.
//
//   node scripts/check_demo_browser.mjs            checks only
//   node scripts/check_demo_browser.mjs --screenshots   also writes docs/demo-desktop.png and docs/demo-mobile.png
//
// Starts the local server on a free port, opens /demo in headless Chrome,
// clicks judge presets, and checks that the Live Tool Trace renders, that the
// browser console has no errors, and that there is no horizontal overflow at
// 1280x800 and 375x812. It never calls Twilio or Anthropic.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../lib/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']
  .map((name) => '/usr/bin/' + name)
  .find((candidate) => fs.existsSync(candidate));

export function chromeAvailable() {
  return Boolean(CHROME) && typeof WebSocket === 'function';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      } else if (message.method) {
        for (const listener of this.listeners) listener(message);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(listener) { this.listeners.push(listener); }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ' ' + JSON.stringify(result.exceptionDetails.exception || {}));
    return result.result.value;
  }
}

async function waitFor(cdp, expression, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cdp.evaluate(expression)) return true;
    await sleep(100);
  }
  throw new Error('Timed out waiting for: ' + expression);
}

async function clickPreset(cdp, id) {
  await cdp.evaluate('document.body.dataset.presetDone = ""');
  await cdp.evaluate('document.querySelector(' + JSON.stringify('[data-preset="' + id + '"]') + ').click()');
  await waitFor(cdp, 'document.body.dataset.presetDone === ' + JSON.stringify(id));
}

async function layout(cdp) {
  return cdp.evaluate(`(() => {
    const doc = document.documentElement;
    const width = doc.clientWidth;
    const overflowing = [];
    for (const node of document.querySelectorAll('body *')) {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && (rect.right > width + 1 || rect.left < -1)) {
        overflowing.push((node.id ? '#' + node.id : node.tagName.toLowerCase() + (node.className && typeof node.className === 'string' ? '.' + node.className.split(' ')[0] : '')) + ' right=' + Math.round(rect.right));
      }
    }
    return {
      innerWidth: window.innerWidth,
      scrollWidth: doc.scrollWidth,
      clientWidth: width,
      bodyScrollWidth: document.body.scrollWidth,
      overflowing: overflowing.slice(0, 10),
    };
  })()`);
}

async function traceSummary(cdp) {
  return cdp.evaluate(`(() => ({
    turns: document.querySelectorAll('#log .turn').length,
    traceCards: document.querySelectorAll('#trace .trace-turn').length,
    toolCalls: [...document.querySelectorAll('#trace .call')].map((node) => node.dataset.tool),
    languages: [...document.querySelectorAll('#trace .pill.lang')].map((node) => node.dataset.language),
    noCallNotes: document.querySelectorAll('#trace [data-nocall]').length,
    badge: (document.getElementById('spend-badge') || {}).textContent || '',
    presets: document.querySelectorAll('#presets [data-preset]').length,
    transcript: [...document.querySelectorAll('#log .turn')].map((node) => node.textContent.trim()),
  }))()`);
}

export async function runBrowserCheck({ screenshots = false, docsDir = path.join(ROOT, 'docs') } = {}) {
  if (!chromeAvailable()) return { skipped: true, reason: 'Chrome or WebSocket is not available', checks: [] };
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });

  const app = createApp({ validateSignature: false });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.on('listening', resolve));
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-dost-chrome-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  chrome.stderr.on('data', (chunk) => { stderr += chunk; });

  const shots = {};
  try {
    let wsUrl = '';
    for (let i = 0; i < 100 && !wsUrl; i += 1) {
      const file = path.join(profile, 'DevToolsActivePort');
      if (fs.existsSync(file)) {
        const [debugPort, browserPath] = fs.readFileSync(file, 'utf8').trim().split('\n');
        if (debugPort && browserPath) wsUrl = 'ws://127.0.0.1:' + debugPort + browserPath;
      }
      if (!wsUrl) await sleep(100);
    }
    if (!wsUrl) throw new Error('Chrome did not expose DevTools. ' + stderr.slice(-400));
    const browserWs = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => { browserWs.addEventListener('open', resolve); browserWs.addEventListener('error', reject); });
    const browser = new Cdp(browserWs);
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const targets = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*/, '/json/list'))).json();
    const page = targets.find((t) => t.id === targetId);
    const pageWs = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { pageWs.addEventListener('open', resolve); pageWs.addEventListener('error', reject); });
    const cdp = new Cdp(pageWs);

    const consoleErrors = [];
    cdp.on((message) => {
      if (message.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(message.params.type)) {
        consoleErrors.push(message.params.args.map((a) => a.value ?? a.description).join(' '));
      }
      if (message.method === 'Runtime.exceptionThrown') {
        consoleErrors.push(message.params.exceptionDetails.text + ' ' + (message.params.exceptionDetails.exception?.description || ''));
      }
      if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
        consoleErrors.push(message.params.entry.text + ' ' + (message.params.entry.url || ''));
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Page.enable');

    const viewports = [
      { name: 'desktop', width: 1280, height: 800, mobile: false, file: 'demo-desktop.png' },
      { name: 'mobile', width: 375, height: 812, mobile: true, file: 'demo-mobile.png' },
    ];
    const results = {};

    for (const vp of viewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile });
      await cdp.send('Page.navigate', { url: base + '/demo' });
      await waitFor(cdp, 'document.readyState === "complete" && document.querySelectorAll("#presets [data-preset]").length === 4');

      const initial = await traceSummary(cdp);
      check(vp.name + ': four judge presets render', initial.presets === 4, initial.presets);
      check(vp.name + ': zero-spend badge visible', /Zero-Spend Mode \(\$0 API \/ \$0 Twilio\)/.test(initial.badge), initial.badge);

      // Preset 1: English stock and price.
      await clickPreset(cdp, 'en-stock-price');
      const p1 = await traceSummary(cdp);
      check(vp.name + ': preset 1 trace shows get_price and check_stock', p1.toolCalls.includes('get_price') && p1.toolCalls.includes('check_stock'), p1.toolCalls.join(','));
      check(vp.name + ': preset 1 language en', p1.languages[0] === 'en', p1.languages.join(','));

      if (vp.name === 'desktop') {
        // Preset 2: Hindi order 1042, digit by digit.
        await clickPreset(cdp, 'hi-order-1042');
        const p2 = await traceSummary(cdp);
        check('desktop: preset 2 trace shows order_status, language hi', p2.toolCalls.join(',') === 'order_status' && p2.languages[0] === 'hi', p2.toolCalls.join(',') + ' / ' + p2.languages.join(','));
        check('desktop: preset 2 reads order digit by digit', p2.transcript.some((t) => /एक शून्य चार दो/.test(t)), '');
        // Preset 3: Hinglish partial order refused with no tool call.
        await clickPreset(cdp, 'hinglish-partial-104');
        const p3 = await traceSummary(cdp);
        check('desktop: preset 3 makes no tool call and notes the refusal', p3.toolCalls.length === 0 && p3.noCallNotes === 1 && p3.languages[0] === 'hinglish', JSON.stringify({ tools: p3.toolCalls, notes: p3.noCallNotes, lang: p3.languages }));
        // Preset 4: out of stock, callback, details, explicit yes.
        await clickPreset(cdp, 'callback-confirm');
        const p4 = await traceSummary(cdp);
        check('desktop: preset 4 shows check_stock then request_callback after yes', p4.toolCalls.join(',') === 'check_stock,request_callback' && p4.traceCards === 4, p4.toolCalls.join(',') + ' cards=' + p4.traceCards);
        check('desktop: preset 4 asks for confirmation before saving', p4.transcript.some((t) => /Should I save this callback/.test(t)), '');
        // Reset clears transcript and trace.
        await cdp.evaluate('document.getElementById("reset").click()');
        const after = await traceSummary(cdp);
        check('desktop: Reset conversation clears transcript and trace', after.turns === 0 && after.traceCards === 0, JSON.stringify({ turns: after.turns, cards: after.traceCards }));
        // Keyboard focus is visible on the first preset.
        const focus = await cdp.evaluate(`(() => {
          const b = document.querySelector('#presets [data-preset]');
          b.focus();
          const s = getComputedStyle(b);
          return { visible: b.matches(':focus-visible'), outline: s.outlineStyle + ' ' + s.outlineWidth };
        })()`);
        check('desktop: keyboard focus ring visible on preset button', focus.visible && !/^none/.test(focus.outline), JSON.stringify(focus));
        // Leave preset 4 on screen for the desktop screenshot (full judge story).
        await clickPreset(cdp, 'callback-confirm');
      } else {
        // Mobile screenshot shows the Hindi order trace under the transcript.
        await clickPreset(cdp, 'hi-order-1042');
        const pm = await traceSummary(cdp);
        check('mobile: Hindi order trace renders', pm.toolCalls.join(',') === 'order_status', pm.toolCalls.join(','));
      }

      // Drop the keyboard focus ring left by the focus check so screenshots show the resting state.
      await cdp.evaluate('document.activeElement && document.activeElement.blur()');
      const lay = await layout(cdp);
      check(vp.name + ' ' + vp.width + 'x' + vp.height + ': no horizontal overflow', lay.scrollWidth <= lay.clientWidth && lay.bodyScrollWidth <= lay.clientWidth && lay.overflowing.length === 0, JSON.stringify(lay));

      if (screenshots) {
        fs.mkdirSync(docsDir, { recursive: true });
        // Full-page capture at the viewport width so nothing is cut off.
        const metrics = await cdp.send('Page.getLayoutMetrics');
        const height = Math.ceil(metrics.cssContentSize.height);
        const shot = await cdp.send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width: vp.width, height, scale: 1 },
        });
        const target = path.join(docsDir, vp.file);
        fs.writeFileSync(target, Buffer.from(shot.data, 'base64'));
        shots[vp.name] = { path: target, width: vp.width, height };
      }
      results[vp.name] = { layout: lay };
    }

    check('zero browser console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
    pageWs.close();
    browserWs.close();
    return { skipped: false, checks, shots, port, results };
  } finally {
    // Wait until Chrome has really exited before deleting its folder.
    // Deleting too early sometimes failed with ENOTEMPTY.
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise((resolve) => chrome.once('exit', resolve));
      chrome.kill('SIGKILL');
      await Promise.race([exited, sleep(5000)]);
    }
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    // Chrome's helper processes can write for a moment longer, so retry.
    // A leftover temp folder should never fail the check itself.
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (error) {
      console.warn('Could not remove the temporary Chrome folder: ' + error.message);
    }
  }
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (invokedDirectly) {
  const screenshots = process.argv.includes('--screenshots');
  const outcome = await runBrowserCheck({ screenshots });
  if (outcome.skipped) {
    console.log('SKIP: ' + outcome.reason);
    process.exit(0);
  }
  let failed = 0;
  for (const c of outcome.checks) {
    console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.detail !== '' && c.detail !== undefined ? '  [' + (typeof c.detail === 'string' ? c.detail : JSON.stringify(c.detail)) + ']' : ''));
    if (!c.ok) failed += 1;
  }
  for (const [name, shot] of Object.entries(outcome.shots)) console.log('screenshot ' + name + ': ' + shot.path + ' (' + shot.width + 'x' + shot.height + ')');
  console.log((outcome.checks.length - failed) + '/' + outcome.checks.length + ' browser checks passed');
  process.exit(failed ? 1 : 0);
}
