// Checks for the optional Gemini adapter.
// A small local web server pretends to be Gemini. No real API is called.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createGeminiClient, geminiChosen, geminiClientFromEnv, toGeminiSteps } from '../lib/gemini.js';
import { attachCall } from '../lib/session.js';
import { createApp } from '../lib/server.js';

// Safety net: these checks may only talk to this computer.
const realFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const host = new URL(String(url)).hostname;
  if (host !== '127.0.0.1') throw new Error('Blocked a request to ' + host);
  return realFetch(url, options);
};

const say = (text) => ({ status: 'completed', steps: [
  { type: 'thought', signature: 'sig-text' },
  { type: 'model_output', content: [{ type: 'text', text }] },
] });
const call = (...calls) => ({ status: 'requires_action', steps: [
  { type: 'thought', signature: 'sig-tool' },
  ...calls.map(([name, args], i) => ({ type: 'function_call', id: 'call_' + i, name, arguments: args })),
] });

// Start a pretend Gemini. answer(body, n) returns a reply or { http, body }.
async function fakeGemini(answer) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      requests.push({ body, key: req.headers['x-goog-api-key'] });
      const out = answer(body, requests.length);
      res.writeHead(out.http || 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out.http ? out.body : out));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1beta/interactions';
  const client = createGeminiClient({ apiKey: 'fake-key', endpoint, retryDelayMs: 5 });
  const close = () => { server.closeAllConnections(); server.close(); };
  return { client, requests, close };
}

function phoneCall(client) {
  const sent = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-gemini-'));
  const callbacksPath = path.join(dir, 'callbacks.json');
  const handle = attachCall({ send: (raw) => sent.push(JSON.parse(raw)), on() {} }, { client, callbacksPath });
  return {
    callbacksPath,
    async setup() { await handle(JSON.stringify({ type: 'setup', callSid: 'CAtest', from: '+61400000123' })); },
    async interrupt() { await handle(JSON.stringify({ type: 'interrupt' })); },
    async ask(voicePrompt, lang = 'en') {
      sent.length = 0;
      await handle(JSON.stringify({ type: 'prompt', voicePrompt, lang, last: true }));
      return { text: sent.map((m) => m.token).join(''), lang: sent[0]?.lang };
    },
  };
}

const results = (body) => body.input.filter((s) => s.type === 'function_result').map((s) => s.result[0].text).join(' ');

test('Claude stays the default unless LLM_PROVIDER=gemini', () => {
  assert.equal(geminiChosen({}), false);
  assert.equal(geminiChosen({ GEMINI_API_KEY: 'x' }), false);
  assert.equal(geminiChosen({ LLM_PROVIDER: 'gemini' }), true);
  assert.equal(geminiClientFromEnv({ LLM_PROVIDER: 'gemini' }), null);
  assert.equal(geminiClientFromEnv({ GEMINI_API_KEY: 'x' }).provider, 'gemini');
});

test('English stock and price go through two shop tools', async () => {
  const g = await fakeGemini((body, n) => n === 1
    ? call(['check_stock', { query: 'cotton bedsheet set' }], ['get_price', { query: 'cotton bedsheet set' }])
    : say(results(body)));
  try {
    const reply = await phoneCall(g.client).ask('Is the queen cotton bedsheet set in stock, and how much is it?');
    const [first, second] = g.requests.map((r) => r.body);
    assert.equal(g.requests[0].key, 'fake-key');
    assert.equal(first.model, 'gemini-3.5-flash-lite');
    assert.equal(first.store, false);
    assert.equal(first.generation_config.thinking_level, 'low');
    assert.equal(first.tools.length, 5);
    assert.ok(first.tools.every((t) => t.type === 'function' && t.parameters.type === 'object'));
    assert.match(first.system_instruction, /Answer in English/);
    assert.deepEqual(second.input.map((s) => s.type),
      ['user_input', 'thought', 'function_call', 'function_call', 'function_result', 'function_result']);
    assert.equal(second.input[1].signature, 'sig-tool');
    assert.equal(second.input[4].name, 'check_stock');
    assert.equal(second.input[5].call_id, 'call_1');
    assert.equal(reply.lang, 'en-AU');
    assert.match(reply.text, /eighty.four/i);
    assert.match(reply.text, /one hundred (and )?twenty.nine/i);
  } finally { g.close(); }
});

test('Hindi order question uses the Hindi voice and Hinglish instruction', async () => {
  const g = await fakeGemini((body, n) => n === 1
    ? call(['order_status', { order_no: '1042' }])
    : say('Aapka order: ' + results(body)));
  try {
    const reply = await phoneCall(g.client).ask('ऑर्डर 1042 का स्टेटस क्या है?', 'hi');
    assert.match(g.requests[0].body.system_instruction, /Hinglish/);
    assert.equal(g.requests[0].body.input[0].content[0].text, 'ऑर्डर 1042 का स्टेटस क्या है?');
    assert.equal(reply.lang, 'hi-IN');
    assert.match(reply.text, /one zero four two/i);
  } finally { g.close(); }
});

test('earlier turns are sent along, and an interruption joins caller lines', async () => {
  const g = await fakeGemini(() => say('Hello there.'));
  try {
    const phone = phoneCall(g.client);
    await phone.ask('Hello');
    await phone.ask('How are you?');
    assert.deepEqual(g.requests[1].body.input.map((s) => s.type), ['user_input', 'model_output', 'user_input']);
    await phone.interrupt();
    await phone.ask('Wait');
    assert.deepEqual(g.requests[2].body.input.map((s) => s.type), ['user_input', 'model_output', 'user_input']);
    assert.equal(g.requests[2].body.input[2].content[0].text, 'How are you? Wait');
  } finally { g.close(); }
});

test('a callback is saved but its phone number is not sent to Gemini', async () => {
  const g = await fakeGemini((body, n) => n % 2 === 1
    ? call(['request_callback', { name: 'Anita', phone: 'caller', reason: 'recliner' }])
    : say(results(body)));
  try {
    const phone = phoneCall(g.client);
    await phone.setup();
    // The first request only asks the caller to confirm.
    await phone.ask('Please call me back');
    assert.equal(fs.existsSync(phone.callbacksPath), false);
    const reply = await phone.ask('Yes, please call me back');
    assert.match(fs.readFileSync(phone.callbacksPath, 'utf8'), /Anita/);
    const sentBack = results(g.requests[3].body);
    assert.match(sentBack, /The phone number is saved\./);
    assert.doesNotMatch(sentBack, /one digit at a time/);
    assert.match(reply.text, /Callback saved for Anita/);
  } finally { g.close(); }
});

test('the no-digits guard still applies to Gemini replies', async () => {
  const g = await fakeGemini((body, n) => n === 1 ? call(['get_price', { query: 'sofa' }]) : say('It costs 899 dollars.'));
  try {
    const reply = await phoneCall(g.client).ask('How much is the sofa?');
    assert.doesNotMatch(reply.text, /\d/);
    assert.match(reply.text, /shop records/);
  } finally { g.close(); }
});

test('a busy reply is retried once, and a used-up quota is not', async () => {
  const busy = await fakeGemini((body, n) => n === 1 ? { http: 503, body: { error: { code: 'service_unavailable', message: 'busy' } } } : say('Hello.'));
  const spent = await fakeGemini(() => ({ http: 429, body: { error: { code: 'quota_exceeded', message: 'daily quota' } } }));
  try {
    assert.equal((await phoneCall(busy.client).ask('Hello')).text, 'Hello.');
    assert.equal(busy.requests.length, 2);
    assert.match((await phoneCall(spent.client).ask('Hello')).text, /cannot reach the shop records/);
    assert.equal(spent.requests.length, 1);
  } finally { busy.close(); spent.close(); }
});

test('empty replies are left out of the history', () => {
  const steps = toGeminiSteps([{ role: 'user', content: 'Hi' }, { role: 'assistant', content: '' }, { role: 'user', content: 'Hello?' }]);
  assert.equal(steps.length, 1);
});

test('the status page names the chosen model', async () => {
  const saved = { ...process.env };
  const page = async () => {
    const server = createApp({ validateSignature: false }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const html = await (await fetch('http://127.0.0.1:' + server.address().port + '/')).text();
    server.closeAllConnections(); server.close();
    return html;
  };
  try {
    delete process.env.LLM_PROVIDER; delete process.env.ANTHROPIC_API_KEY;
    process.env.GEMINI_API_KEY = 'fake-key';
    assert.match(await page(), /Anthropic key is missing/);
    process.env.LLM_PROVIDER = 'gemini';
    assert.match(await page(), /Gemini key is set/);
    delete process.env.GEMINI_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'fake-claude';
    assert.match(await page(), /GEMINI_API_KEY is missing/);
  } finally {
    for (const k of ['LLM_PROVIDER', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
});

test('after the daily allowance runs out, Gemini is not asked again for a while', async () => {
  const g = await fakeGemini(() => ({ http: 429, body: { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for requests per day' } } }));
  try {
    const phone = phoneCall(g.client);
    assert.match((await phone.ask('Hello')).text, /cannot reach the shop records/);
    assert.match((await phone.ask('Hello again')).text, /cannot reach the shop records/);
    assert.equal(g.requests.length, 1);
  } finally { g.close(); }
});

test('a long retry delay is not waited out on a live call', async () => {
  const g = await fakeGemini(() => ({ http: 429, body: { error: { message: 'Rate limit per minute. Please retry in 40s.' } } }));
  try {
    assert.match((await phoneCall(g.client).ask('Hello')).text, /cannot reach the shop records/);
    assert.equal(g.requests.length, 1);
  } finally { g.close(); }
});

test('the per-minute limit is respected before sending', async () => {
  const client = createGeminiClient({ apiKey: 'fake-key', endpoint: 'http://127.0.0.1:9/x', maxPerMinute: 1, maxWaitMs: 10 });
  const request = { system: 'x', messages: [{ role: 'user', content: 'Hi' }], tools: [] };
  await assert.rejects(client.messages.create(request));
  await assert.rejects(client.messages.create(request), /per-minute free limit/);
});

test('if Gemini fails after a shop lookup, the caller still hears that answer', async () => {
  const g = await fakeGemini((body, n) => n === 1
    ? call(['get_price', { query: 'ceiling fan' }])
    : { http: 429, body: { error: { code: 'quota_exceeded', message: 'daily quota' } } });
  try {
    const reply = await phoneCall(g.client).ask('How much is the ceiling fan?');
    assert.match(reply.text, /two hundred nineteen/);
  } finally { g.close(); }
});

test('Hinglish Gemini replies use Hindi clock times and one voice', async () => {
  const g = await fakeGemini((body, n) => n === 1
    ? call(['store_info', { topic: 'hours' }])
    : say('Dukaan Sunday subah ten am se dopahar four pm tak khuli rehti hai. Kya main aur madad kar sakti hoon?'));
  try {
    const reply = await phoneCall(g.client).ask('Dukaan kab khulti hai?', 'hi');
    assert.match(reply.text, /subah das baje se shaam chaar baje/);
    assert.match(reply.text, /sakta hoon/);
  } finally { g.close(); }
});

test('a high-demand 503 is retried even when a long wait is suggested', async () => {
  const g = await fakeGemini((body, n) => n < 3
    ? { http: 503, body: { error: { message: 'high demand. Please retry in 30s.' } } }
    : say('Hello.'));
  try {
    assert.equal((await phoneCall(g.client).ask('Hello')).text, 'Hello.');
    assert.equal(g.requests.length, 3);
  } finally { g.close(); }
});

test('leaked model reasoning is never spoken', async () => {
  const g = await fakeGemini(() => say('The user wants a callback. Callback rule: do not call request_callback. Kya main save kar doon?'));
  try {
    const reply = await phoneCall(g.client).ask('Mujhe callback chahiye', 'hi');
    assert.doesNotMatch(reply.text, /request_callback|user/i);
    assert.match(reply.text, /callback save kar doon\?/);
  } finally { g.close(); }
});

test('a Hinglish reply to an English caller is asked again in English', async () => {
  const g = await fakeGemini((body, n) => say(n === 1 ? 'Haan, main yahan hoon.' : 'Yes, I am here.'));
  try {
    assert.equal((await phoneCall(g.client).ask('Hello there')).text, 'Yes, I am here.');
    assert.equal(g.requests.length, 2);
  } finally { g.close(); }
});
