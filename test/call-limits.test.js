import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { attachCall, maxCallSeconds } from '../lib/session.js';
import { createApp } from '../lib/server.js';
import { createScriptedClient } from '../helpers/mock-llm.js';
import { ENGLISH, HINDI } from '../lib/config.js';

function setup(t, { value, client = createScriptedClient() } = {}) {
  const previous = process.env.MAX_CALL_SECONDS;
  if (value === undefined) delete process.env.MAX_CALL_SECONDS;
  else process.env.MAX_CALL_SECONDS = value;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ws = new EventEmitter();
  const sent = [];
  ws.send = (raw) => sent.push(JSON.parse(raw));
  const handle = attachCall(ws, { client });
  t.after(() => {
    ws.emit('close');
    t.mock.timers.reset();
    if (previous === undefined) delete process.env.MAX_CALL_SECONDS;
    else process.env.MAX_CALL_SECONDS = previous;
  });
  return {
    ws,
    sent,
    ask: (voicePrompt, lang = 'en') => handle(JSON.stringify({
      type: 'prompt', voicePrompt, lang, last: true,
    })),
  };
}

const ends = (sent) => sent.filter((message) => message.type === 'end');

test('MAX_CALL_SECONDS accepts whole seconds and falls back to 180', () => {
  assert.equal(maxCallSeconds(null), 180);
  assert.equal(maxCallSeconds('60'), 60);
  assert.equal(maxCallSeconds(' 120 '), 120);
  assert.equal(maxCallSeconds(''), 180);
  for (const value of ['0', '-1', 'abc', '1.5', '180abc', 'Infinity', 'NaN', '1e3', '14401', '999999999999999999']) {
    assert.equal(maxCallSeconds(value), 180, value);
  }
});

for (const scenario of [
  { name: 'English', prompt: 'Hello', lang: 'en', language: ENGLISH, words: /time limit/ },
  { name: 'Hindi', prompt: 'नमस्ते', lang: 'hi', language: HINDI, words: /is call ka time/ },
  { name: 'Hinglish', prompt: 'Mujhe help chahiye', lang: 'en', language: HINDI, words: /is call ka time/ },
]) {
  test('default call limit says goodbye in ' + scenario.name + ' and ends at three minutes', async (t) => {
    const c = setup(t);
    await c.ask(scenario.prompt, scenario.lang);
    c.sent.length = 0;

    t.mock.timers.tick(164999);
    assert.deepEqual(c.sent, []);
    t.mock.timers.tick(1);
    assert.equal(c.sent.length, 1);
    assert.equal(c.sent[0].type, 'text');
    assert.equal(c.sent[0].lang, scenario.language);
    assert.match(c.sent[0].token, scenario.words);

    // New questions cannot interrupt the goodbye or start more model work.
    await c.ask('Hello again');
    assert.equal(c.sent.length, 1);

    t.mock.timers.tick(14999);
    assert.equal(ends(c.sent).length, 0);
    t.mock.timers.tick(1);
    assert.deepEqual(c.sent.at(-1), { type: 'end' });
    t.mock.timers.tick(180000);
    assert.equal(ends(c.sent).length, 1);
  });
}

test('custom MAX_CALL_SECONDS changes the warning and end times', (t) => {
  const c = setup(t, { value: '60' });
  t.mock.timers.tick(45000);
  assert.equal(c.sent[0].type, 'text');
  assert.equal(ends(c.sent).length, 0);
  t.mock.timers.tick(15000);
  assert.deepEqual(c.sent.at(-1), { type: 'end' });
});

test('invalid MAX_CALL_SECONDS still ends the call after 180 seconds', (t) => {
  const c = setup(t, { value: 'invalid' });
  t.mock.timers.tick(179999);
  assert.equal(ends(c.sent).length, 0);
  t.mock.timers.tick(1);
  assert.equal(ends(c.sent).length, 1);
});

test('hanging up clears the call timers', (t) => {
  const c = setup(t);
  t.mock.timers.tick(10000);
  c.ws.emit('close');
  t.mock.timers.tick(180000);
  assert.deepEqual(c.sent, []);
});

test('a late model reply does not speak over the goodbye', async (t) => {
  let finish;
  const client = { messages: { create: () => new Promise((resolve) => { finish = resolve; }) } };
  const c = setup(t, { client });
  const pending = c.ask('Hello');
  while (!finish) await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(165000);
  finish({ content: [{ type: 'text', text: 'This reply arrived late.' }] });
  await pending;
  assert.equal(c.sent.length, 1);
  assert.match(c.sent[0].token, /time limit/);
  t.mock.timers.tick(15000);
  assert.deepEqual(c.sent.at(-1), { type: 'end' });
});

test('incoming calls are limited per caller and the limit resets', async (t) => {
  const app = createApp({ client: null, domain: 'retail.test', twilioAuthToken: '', validateSignature: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const call = async (from) => {
    const response = await fetch(base + '/twiml', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ From: from }),
    });
    assert.equal(response.status, 200);
    return response.text();
  };
  try {
    for (let i = 0; i < 10; i += 1) assert.match(await call('+12025550101'), /ConversationRelay/);
    const blocked = await call('+12025550101');
    assert.match(blocked, /<Hangup\s*\/>/);
    assert.doesNotMatch(blocked, /ConversationRelay/);
    assert.match(await call('+12025550102'), /ConversationRelay/);
    assert.match(await (await fetch(base + '/twiml')).text(), /ConversationRelay/);
    now += 10 * 60 * 1000;
    assert.match(await call('+12025550101'), /ConversationRelay/);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
