import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../lib/server.js';
import { executeTool } from '../lib/tools.js';
import { resetSessions, simulateTurn } from '../lib/simulate.js';

function tempCallbacks() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-dost-demo-'));
  return path.join(dir, 'demo-callbacks.json');
}

test('simulated English recliner answer uses the real stock and price tools', async () => {
  resetSessions();
  const result = await simulateTurn({
    text: 'Is the recliner armchair in stock, and what does it cost?',
    sessionId: 'en',
    callbacksPath: tempCallbacks(),
  });
  assert.equal(result.mode, 'simulated');
  assert.equal(result.zeroSpend, true);
  assert.equal(result.style, 'english');
  const names = result.tools.map((tool) => tool.name);
  assert.ok(names.includes('get_price'));
  assert.ok(names.includes('check_stock'));
  assert.match(result.reply, /four hundred ninety-nine Australian dollars/);
  assert.match(result.reply, /Out of stock/);
  assert.match(result.reply, /callback/i);
  assert.equal(result.tools[0].result, executeTool('get_price', { query: 'recliner armchair' }));
});

test('simulated Hinglish sofa price comes from get_price', async () => {
  resetSessions();
  const result = await simulateTurn({ text: 'sofa kitne ka hai?', sessionId: 'hinglish' });
  assert.equal(result.style, 'hinglish');
  assert.equal(result.voice, 'hi-IN');
  assert.equal(result.tools[0].name, 'get_price');
  assert.equal(result.reply, executeTool('get_price', { query: 'sofa' }));
  assert.match(result.reply, /eight hundred ninety-nine Australian dollars/);
});

test('simulated Hindi order 1042 is read back digit by digit', async () => {
  resetSessions();
  const result = await simulateTurn({ text: 'ऑर्डर 1042 का स्टेटस क्या है?', sessionId: 'hi' });
  assert.equal(result.style, 'hindi');
  assert.equal(result.tools[0].name, 'order_status');
  assert.equal(result.tools[0].args.order_no, '1042');
  assert.match(result.reply, /एक शून्य चार दो/);
  assert.match(result.reply, /पैक हो गया है/);
  assert.match(result.tools[0].result, /Status: packed/);
  assert.equal(/\d/.test(result.reply), false);
});

test('a partial order number is not guessed', async () => {
  resetSessions();
  const result = await simulateTurn({ text: 'Where is order 104?', sessionId: 'partial' });
  assert.equal(result.tools.length, 0);
  assert.match(result.reply, /digit by digit/i);
  assert.match(result.reply, /will not guess/i);
  assert.doesNotMatch(result.reply, /out for delivery/);
});

test('an unknown product offers a staff callback and invents no price', async () => {
  resetSessions();
  const result = await simulateTurn({ text: 'Do you sell a washing machine?', sessionId: 'unknown' });
  assert.match(result.reply, /No product matched/);
  assert.match(result.reply, /callback/i);
  assert.doesNotMatch(result.reply, /Australian dollars/);
});

test('callback is saved only after the caller confirms', async () => {
  resetSessions();
  const callbacksPath = tempCallbacks();
  const ask = await simulateTurn({ text: 'Please arrange a staff callback', sessionId: 'cb', callbacksPath });
  assert.equal(ask.tools.length, 0);
  assert.equal(fs.existsSync(callbacksPath), false);

  const details = await simulateTurn({
    text: 'My name is Priya, phone 0400 000 000',
    sessionId: 'cb',
    callbacksPath,
  });
  assert.match(details.reply, /Should I save this callback/);
  assert.match(details.reply, /zero four zero zero/);
  assert.equal(fs.existsSync(callbacksPath), false);

  const saved = await simulateTurn({ text: 'yes', sessionId: 'cb', callbacksPath });
  assert.equal(saved.tools[0].name, 'request_callback');
  const stored = JSON.parse(fs.readFileSync(callbacksPath, 'utf8'));
  assert.equal(stored[0].name, 'Priya');
  assert.equal(stored[0].phone, '0400000000');
});

test('demo mode stays deterministic when no API key is present', async () => {
  resetSessions();
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const result = await simulateTurn({ text: 'What are your opening hours?', sessionId: 'nokey' });
    assert.equal(result.mode, 'simulated');
    assert.equal(result.zeroSpend, true);
    assert.equal(result.tools[0].name, 'store_info');
    assert.match(result.reply, /Monday to Saturday nine am to six pm/);
  } finally {
    if (previous !== undefined) process.env.ANTHROPIC_API_KEY = previous;
  }
});

test('asking for the live model without an explicit key stays on the free simulator', async () => {
  resetSessions();
  const result = await simulateTurn({
    text: 'sofa kitne ka hai?',
    sessionId: 'live-missing',
    useLiveModel: true,
    apiKey: '',
  });
  assert.equal(result.mode, 'simulated');
  assert.equal(result.zeroSpend, true);
  assert.match(result.liveModel, /no API key was explicitly provided/);
});

test('live model is used only when explicitly requested with a provided client', async () => {
  resetSessions();
  let calls = 0;
  const client = {
    messages: {
      async create() {
        calls += 1;
        return {
          content: [
            { type: 'tool_use', id: 'toolu_1', name: 'get_price', input: { query: 'sofa' } },
          ],
        };
      },
    },
  };
  // First round asks for the tool. Second round speaks the tool result.
  let round = 0;
  client.messages.create = async () => {
    calls += 1;
    round += 1;
    if (round === 1) {
      return { content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_price', input: { query: 'sofa' } }] };
    }
    return { content: [{ type: 'text', text: 'The sofa price is in the shop file.' }] };
  };
  const skipped = await simulateTurn({ text: 'How much is the sofa?', sessionId: 'live-off', client });
  assert.equal(skipped.mode, 'simulated');
  assert.equal(calls, 0);

  const live = await simulateTurn({
    text: 'How much is the sofa?',
    sessionId: 'live-on',
    useLiveModel: true,
    client,
  });
  assert.equal(live.mode, 'live');
  assert.ok(calls >= 1);
  assert.equal(live.tools[0].name, 'get_price');
});

async function withServer(run) {
  const app = createApp({ validateSignature: false });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.on('listening', resolve));
  const { port } = server.address();
  try {
    await run(port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('GET /demo and POST /api/simulate work without keys, and /twiml is unchanged', async () => {
  await withServer(async (port) => {
    const demo = await fetch('http://127.0.0.1:' + port + '/demo');
    assert.equal(demo.status, 200);
    const html = await demo.text();
    assert.match(html, /zero-spend/i);
    assert.match(html, /synthetic/i);

    const simulated = await fetch('http://127.0.0.1:' + port + '/api/simulate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'ऑर्डर 1042 का स्टेटस क्या है?', sessionId: 'http-hi' }),
    });
    assert.equal(simulated.status, 200);
    const body = await simulated.json();
    assert.equal(body.mode, 'simulated');
    assert.match(body.reply, /एक शून्य चार दो/);

    const twiml = await fetch('http://127.0.0.1:' + port + '/twiml');
    assert.equal(twiml.status, 200);
    const xml = await twiml.text();
    assert.match(xml, /ConversationRelay/);
    assert.match(xml, /\/ws/);

    const health = await fetch('http://127.0.0.1:' + port + '/health');
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.ok, true);
  });
});

test('POST /api/simulate ignores useLiveModel unless the server sets DEMO_ALLOW_LIVE_MODEL=true', async () => {
  resetSessions();
  const { createServer } = await import('node:http');
  // Stand-in for Anthropic on this machine, so no real or paid call is ever made.
  let modelCalls = 0;
  const mock = createServer((req, res) => {
    modelCalls += 1;
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'msg_local',
        type: 'message',
        role: 'assistant',
        model: 'local-mock',
        content: [{ type: 'text', text: 'Hello from the local stand-in model.' }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      }));
    });
  });
  mock.listen(0, '127.0.0.1');
  await new Promise((resolve) => mock.on('listening', resolve));

  const keys = ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'DEMO_ALLOW_LIVE_MODEL'];
  const saved = keys.map((key) => process.env[key]);
  process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:' + mock.address().port;
  process.env.ANTHROPIC_API_KEY = 'local-mock';
  delete process.env.DEMO_ALLOW_LIVE_MODEL;

  try {
    await withServer(async (port) => {
      const ask = async (sessionId, useLiveModel = true) => {
        const response = await fetch('http://127.0.0.1:' + port + '/api/simulate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: 'Hello there', sessionId, useLiveModel }),
        });
        assert.equal(response.status, 200);
        return response.json();
      };

      for (const setting of [undefined, 'false', '1', 'TRUE']) {
        if (setting === undefined) delete process.env.DEMO_ALLOW_LIVE_MODEL;
        else process.env.DEMO_ALLOW_LIVE_MODEL = setting;
        const body = await ask('guard-' + setting);
        assert.equal(body.mode, 'simulated');
        assert.equal(body.zeroSpend, true);
        assert.equal(body.liveModel, undefined);
        assert.equal(modelCalls, 0);
      }

      process.env.DEMO_ALLOW_LIVE_MODEL = 'true';
      const notAsked = await ask('guard-not-asked', false);
      assert.equal(notAsked.mode, 'simulated');
      assert.equal(modelCalls, 0);

      const allowed = await ask('guard-allowed');
      assert.equal(allowed.mode, 'live');
      assert.equal(allowed.zeroSpend, false);
      assert.equal(modelCalls, 1);
    });
  } finally {
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
    mock.closeAllConnections();
    await new Promise((resolve) => mock.close(resolve));
  }
});

// ---- Judge presets, Live Tool Trace, and /demo page checks (28 December 2026) ----

test('judge presets cover English stock/price, Hindi order, Hinglish partial order, and confirmed callback', async () => {
  const { JUDGE_PRESETS } = await import('../lib/simulate.js');
  assert.deepEqual(JUDGE_PRESETS.map((p) => p.id), ['en-stock-price', 'hi-order-1042', 'hinglish-partial-104', 'callback-confirm']);

  resetSessions();
  const run = async (preset, sessionId) => {
    const out = [];
    for (const text of preset.turns) out.push(await simulateTurn({ text, sessionId, callbacksPath: tempCallbacks() }));
    return out;
  };

  const [en] = await run(JUDGE_PRESETS[0], 'preset-en');
  assert.equal(en.language, 'en');
  assert.deepEqual(en.trace.toolCalls.map((c) => c.name), ['get_price', 'check_stock']);
  assert.equal(en.trace.toolCalls[0].result, executeTool('get_price', en.trace.toolCalls[0].args));
  assert.equal(en.trace.source, 'data/store-data.json');
  assert.equal(en.zeroSpend, true);

  const [hi] = await run(JUDGE_PRESETS[1], 'preset-hi');
  assert.equal(hi.language, 'hi');
  assert.equal(hi.trace.language, 'hi');
  assert.equal(hi.trace.toolCalls[0].name, 'order_status');
  assert.deepEqual(hi.trace.toolCalls[0].args, { order_no: '1042' });
  assert.match(hi.reply, /एक शून्य चार दो/);

  const [hinglish] = await run(JUDGE_PRESETS[2], 'preset-hinglish');
  assert.equal(hinglish.language, 'hinglish');
  assert.equal(hinglish.trace.toolCalls.length, 0);
  assert.match(hinglish.trace.note, /No executeTool\(\) call/);
  assert.match(hinglish.reply, /guess nahi karunga/);

  const callbacksPath = tempCallbacks();
  const cb = [];
  for (const text of JUDGE_PRESETS[3].turns) cb.push(await simulateTurn({ text, sessionId: 'preset-cb', callbacksPath }));
  assert.deepEqual(cb[0].trace.toolCalls.map((c) => c.name), ['check_stock']);
  assert.match(cb[0].reply, /Out of stock/);
  assert.equal(cb[1].trace.toolCalls.length, 0);
  assert.match(cb[0].reply, /staff callback/);
  assert.match(cb[1].reply, /Please tell me your name/);
  assert.equal(cb[2].trace.toolCalls.length, 0);
  assert.match(cb[2].reply, /Should I save this callback/);
  assert.equal(cb[3].trace.toolCalls[0].name, 'request_callback');
  assert.equal(cb[3].trace.toolCalls[0].source, 'data/demo-callbacks.json');
  assert.equal(JSON.parse(fs.readFileSync(callbacksPath, 'utf8'))[0].name, 'Priya');
  for (const turn of [...cb, en, hi, hinglish]) {
    assert.equal(turn.mode, 'simulated');
    assert.equal(turn.zeroSpend, true);
  }
});

test('GET /demo shows judge presets, Live Tool Trace, zero-spend badge, reset, and ARIA labels; presets endpoint is read-only', async () => {
  await withServer(async (port) => {
    const demo = await fetch('http://127.0.0.1:' + port + '/demo');
    assert.equal(demo.status, 200);
    const html = await demo.text();
    assert.match(html, /<\/script>/);
    assert.doesNotMatch(html, /<\\\//);
    assert.match(html, /Live Tool Trace/);
    assert.match(html, /Zero-Spend Mode \(\$0 API \/ \$0 Twilio\)/);
    assert.match(html, /Reset conversation/);
    assert.match(html, /id="trace"/);
    assert.match(html, /aria-label="Live tool trace"/);
    assert.match(html, /aria-label="Reset conversation/);
    assert.match(html, /:focus-visible/);
    assert.match(html, /\/api\/demo-presets/);
    assert.match(html, /@media \(max-width: 520px\)/);

    const presets = await fetch('http://127.0.0.1:' + port + '/api/demo-presets');
    assert.equal(presets.status, 200);
    const body = await presets.json();
    assert.equal(body.zeroSpend, true);
    assert.equal(body.presets.length, 4);

    const simulated = await fetch('http://127.0.0.1:' + port + '/api/simulate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'order 104 kahan hai?', sessionId: 'http-trace' }),
    });
    const trace = await simulated.json();
    assert.equal(trace.language, 'hinglish');
    assert.equal(trace.trace.toolCalls.length, 0);
    assert.equal(trace.zeroSpend, true);
  });
});

test('headless Chrome smoke test of /demo presets, trace, console, and mobile overflow', async (t) => {
  const { chromeAvailable, runBrowserCheck } = await import('../scripts/check_demo_browser.mjs');
  if (!chromeAvailable()) {
    t.skip('Chrome is not available');
    return;
  }
  const outcome = await runBrowserCheck({ screenshots: false });
  assert.equal(outcome.skipped, false);
  const failed = outcome.checks.filter((c) => !c.ok);
  assert.deepEqual(failed.map((c) => c.name + ' ' + JSON.stringify(c.detail)), []);
  assert.ok(outcome.checks.length >= 19);
});
