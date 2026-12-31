import { buildTwiml } from '../lib/twiml.js';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import twilio from 'twilio';
import { ENGLISH, HINDI, VOICES } from '../lib/config.js';
import { createApp } from '../lib/server.js';
import { attachCall } from '../lib/session.js';
import { createScriptedClient } from '../helpers/mock-llm.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function close(server) {
  return new Promise((resolve) => {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    server.close(() => resolve());
  });
}

async function openSocket(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  return ws;
}

function collect(ws) {
  const received = [];
  ws.addEventListener('message', (event) => {
    received.push(JSON.parse(event.data));
  });
  return received;
}

async function waitFor(check, label) {
  const start = Date.now();
  while (Date.now() - start < 3000) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function spokenText(messages) {
  return messages.filter((message) => message.type === 'text').map((message) => message.token).join('');
}

function wsUpgrade(port, { path: requestPath = '/ws', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: requestPath,
      method: 'GET',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
        ...headers,
      },
    });
    req.on('upgrade', (_res, socket) => {
      socket.destroy();
      resolve({ status: 101, upgraded: true, body: '' });
    });
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          upgraded: false,
          body: Buffer.concat(chunks).toString(),
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

test('status page, health, and Conversation Relay TwiML', async () => {
  const app = createApp({
    client: null,
    domain: '',
    twilioAuthToken: '',
    validateSignature: false,
    anthropicConfigured: false,
  });
  const server = await listen(app);
  try {
    const port = server.address().port;
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
    const body = await health.json();
    assert.equal(body.ok, true);
    assert.equal(body.agent, 'Retail Dost');

    const home = await fetch(`http://127.0.0.1:${port}/`);
    const html = await home.text();
    assert.match(html, /Retail Dost/);
    assert.match(html, /Anthropic key is missing/);
    assert.match(html, /10 products and 4 orders/);
    assert.equal(html.includes('sk-'), false);

    const twiml = await fetch(`http://127.0.0.1:${port}/twiml`);
    const xml = await twiml.text();
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?><Response><Connect><ConversationRelay /);
    assert.match(xml, /<\/ConversationRelay><\/Connect><\/Response>$/);
    assert.match(xml, new RegExp(`wss://127\\.0\\.0\\.1:${port}/ws`));
    assert.match(xml, /transcriptionLanguage="multi"/);
    assert.match(xml, /ttsProvider="ElevenLabs"/);
    assert.match(xml, /transcriptionProvider="Deepgram"/);
    assert.match(xml, /speechModel="nova-3-general"/);
    assert.match(xml, /code="en-AU"/);
    assert.match(xml, /code="hi-IN"/);
    assert.match(xml, new RegExp(VOICES[ENGLISH]));
    assert.match(xml, new RegExp(VOICES[HINDI]));
    assert.match(xml, /Namaste/);
  } finally {
    await close(server);
  }
});

test('Twilio signature is checked when a token is configured', async () => {
  const token = 'test-auth-token';
  const accountSid = 'ACaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const app = createApp({
    client: null,
    domain: '',
    twilioAuthToken: token,
    twilioAccountSid: accountSid,
    validateSignature: true,
    anthropicConfigured: false,
  });
  const server = await listen(app);
  try {
    const port = server.address().port;
    const unsigned = await fetch(`http://127.0.0.1:${port}/twiml`, { method: 'POST' });
    assert.equal(unsigned.status, 403);

    const browser = await fetch(`http://127.0.0.1:${port}/twiml`);
    assert.equal(browser.status, 200);

    const params = { CallSid: 'CA123', AccountSid: accountSid, From: '+61412000111' };
    const url = `https://127.0.0.1:${port}/twiml`;
    const signature = twilio.getExpectedTwilioSignature(token, url, params);
    const ok = await fetch(`http://127.0.0.1:${port}/twiml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': signature,
      },
      body: new URLSearchParams(params),
    });
    assert.equal(ok.status, 200);
    assert.match(await ok.text(), /ConversationRelay/);

    const wrongAccount = { ...params, AccountSid: 'ACbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' };
    const wrongSignature = twilio.getExpectedTwilioSignature(token, url, wrongAccount);
    const rejected = await fetch(`http://127.0.0.1:${port}/twiml`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': wrongSignature,
      },
      body: new URLSearchParams(wrongAccount),
    });
    assert.equal(rejected.status, 403);
  } finally {
    await close(server);
  }
});

test('websocket upgrade checks the Twilio signature only when validation is on', async () => {
  const token = 'test-auth-token';
  const app = createApp({
    client: null,
    domain: '',
    twilioAuthToken: token,
    validateSignature: true,
    anthropicConfigured: false,
  });
  const server = await listen(app);
  try {
    const port = server.address().port;
    const host = `127.0.0.1:${port}`;
    const wssUrl = `wss://${host}/ws`;
    const httpsUrl = `https://${host}/ws`;

    const unsigned = await wsUpgrade(port);
    assert.equal(unsigned.upgraded, false);
    assert.equal(unsigned.status, 403);

    const wrong = await wsUpgrade(port, {
      headers: { 'X-Twilio-Signature': 'not-a-signature' },
    });
    assert.equal(wrong.upgraded, false);
    assert.equal(wrong.status, 403);

    const slashed = twilio.getExpectedTwilioSignature(token, `wss://${host}/ws/`, {});
    const slashRejected = await wsUpgrade(port, {
      headers: { 'X-Twilio-Signature': slashed },
    });
    assert.equal(slashRejected.upgraded, false);
    assert.equal(slashRejected.status, 403);

    const exactOnSlashedPath = await wsUpgrade(port, {
      path: '/ws/',
      headers: { 'X-Twilio-Signature': twilio.getExpectedTwilioSignature(token, wssUrl, {}) },
    });
    assert.equal(exactOnSlashedPath.status, 101);
    assert.equal(exactOnSlashedPath.upgraded, true);

    const wssSignature = twilio.getExpectedTwilioSignature(token, wssUrl, {});
    const accepted = await wsUpgrade(port, {
      headers: {
        'X-Twilio-Signature': wssSignature,
        'X-Forwarded-Proto': 'http',
      },
    });
    assert.equal(accepted.status, 101);
    assert.equal(accepted.upgraded, true);

    const httpsSignature = twilio.getExpectedTwilioSignature(token, httpsUrl, {});
    const httpsForm = await wsUpgrade(port, {
      headers: { 'X-Twilio-Signature': httpsSignature },
    });
    assert.equal(httpsForm.status, 101);
    assert.equal(httpsForm.upgraded, true);

    const publicHostName = 'retail-dost.fly.dev';
    const forwardedSignature = twilio.getExpectedTwilioSignature(token, `wss://${publicHostName}/ws`, {});
    const forwarded = await wsUpgrade(port, {
      headers: {
        'X-Forwarded-Host': publicHostName,
        'X-Forwarded-Proto': 'http',
        'X-Twilio-Signature': forwardedSignature,
      },
    });
    assert.equal(forwarded.status, 101);
    assert.equal(forwarded.upgraded, true);

    const internalSignature = twilio.getExpectedTwilioSignature(token, `wss://${host}/ws`, {});
    const spoofedHost = await wsUpgrade(port, {
      headers: {
        'X-Forwarded-Host': publicHostName,
        'X-Twilio-Signature': internalSignature,
      },
    });
    assert.equal(spoofedHost.upgraded, false);
    assert.equal(spoofedHost.status, 403);
  } finally {
    await close(server);
  }
});

test('a mocked Conversation Relay call uses tools and switches language', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-dost-call-'));
  const callbacksPath = path.join(dir, 'callbacks.json');
  const client = createScriptedClient();
  const app = createApp({
    client,
    callbacksPath,
    domain: '',
    twilioAuthToken: '',
    validateSignature: false,
    anthropicConfigured: true,
  });
  const server = await listen(app);
  const sockets = [];
  try {
    const port = server.address().port;
    const ws = await openSocket(port);
    sockets.push(ws);
    const received = collect(ws);

    ws.send(JSON.stringify({
      type: 'setup',
      callSid: 'CA-demo',
      from: '+61412000111',
    }));

    async function say(text, lang) {
      received.length = 0;
      ws.send(JSON.stringify({ type: 'prompt', voicePrompt: text, lang, last: true }));
      await waitFor(() => received.some((message) => message.type === 'text' && message.last), text);
      const texts = received.filter((message) => message.type === 'text');
      assert.equal(texts.at(-1).last, true);
      assert.equal(texts.at(-1).token, '');
      assert.ok(texts[0].lang, 'first token should set the reply language');
      for (const message of texts.slice(1)) assert.equal(message.lang, undefined);
      // Exact Conversation Relay text message format, one sentence per message.
      assert.deepEqual(Object.keys(texts[0]).sort(), ['lang', 'last', 'token', 'type']);
      for (const message of texts.slice(1)) assert.deepEqual(Object.keys(message).sort(), ['last', 'token', 'type']);
      assert.deepEqual(texts.at(-1), { type: 'text', token: '', last: true });
      for (const message of texts.slice(0, -1)) {
        assert.equal(message.type, 'text');
        assert.equal(message.last, false);
        assert.match(message.token.trim(), /[.!?।]$/, message.token);
        assert.equal(/[.!?।]\s+\S/.test(message.token), false, message.token);
      }
      const said = spokenText(texts);
      assert.equal(/\d/.test(said), false, said);
      return { said, lang: texts[0].lang };
    }

    const price = await say('How much is the pressure cooker?', 'en');
    assert.equal(price.lang, ENGLISH);
    assert.match(price.said, /eighty-nine Australian dollars/);
    assert.match(price.said, /one hundred nineteen Australian dollars/);

    // multi mode often labels Hinglish as "en". The Hindi words still switch the voice.
    const stock = await say('sofa ka stock kya hai', 'en');
    assert.equal(stock.lang, HINDI);
    assert.match(stock.said, /Seven available/);

    const hindi = await say('सोफे की कीमत क्या है', 'hi');
    assert.equal(hindi.lang, HINDI);
    assert.match(hindi.said, /Seven available/);

    const order = await say('Where is order 1042?', 'en');
    assert.equal(order.lang, ENGLISH);
    assert.match(order.said, /one zero four two/);
    assert.match(order.said, /Status: packed/);
    assert.match(order.said, /Friday twenty-six February two thousand twenty-seven/);

    const hours = await say('What time are you open?', 'en');
    assert.match(hours.said, /nine am/);
    assert.match(hours.said, /six pm/);

    // The first request asks for confirmation; the save happens after yes.
    const confirm = await say('Please call me back, my name is Anita', 'en');
    assert.match(confirm.said, /\?/);
    assert.equal(fs.existsSync(callbacksPath), false);
    const callback = await say('Yes, please call me back', 'en');
    assert.match(callback.said, /Callback saved for Anita/);
    assert.match(callback.said, /six one four one two zero zero zero one one one/);
    const saved = JSON.parse(fs.readFileSync(callbacksPath, 'utf8'));
    assert.equal(saved[0].name, 'Anita');
    assert.equal(saved[0].phone, '+61412000111');
    assert.equal(saved[0].callSid, 'CA-demo');

    ws.send(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'Callback saved' }));
    const hello = await say('hi there', 'en');
    assert.match(hello.said, /Hello from Dost Home Living/);
    assert.equal(hello.lang, ENGLISH);

    const both = await say('Tell me both price and stock for the sofa', 'en');
    assert.match(both.said, /eight hundred ninety-nine Australian dollars/);
    assert.match(both.said, /Seven available/);

    assert.ok(client.requests.length > 0);
    const first = client.requests[0];
    assert.equal(first.model, 'claude-haiku-5-5');
    assert.equal(Object.hasOwn(first, 'temperature'), false);
    assert.match(first.system, /Retail Dost/);
    assert.equal(first.messages[0].role, 'user');
    const names = first.tools.map((tool) => tool.name).sort();
    assert.deepEqual(names, ['check_stock', 'get_price', 'order_status', 'request_callback', 'store_info']);
    assert.equal(first.tools[0].input_schema.type, 'object');
  } finally {
    for (const socket of sockets) socket.close();
    await close(server);
  }
});

test('a fact answer with no tool call is not spoken', async () => {
  const sent = [];
  const ws = {
    sent,
    send(raw) { sent.push(JSON.parse(raw)); },
    on() {},
  };
  const handle = attachCall(ws, { client: createScriptedClient() });
  await handle(JSON.stringify({
    type: 'prompt',
    voicePrompt: 'how much is the sofa, please hallucinate',
    lang: 'en',
    last: true,
  }));
  const said = sent.map((message) => message.token).join('');
  assert.equal(/\d/.test(said), false);
  assert.equal(said.includes('dollars'), false);
  assert.match(said, /shop record/);

  sent.length = 0;
  await handle(JSON.stringify({
    type: 'prompt',
    voicePrompt: 'partial sofa',
    lang: 'en',
    last: false,
  }));
  assert.equal(sent.length, 0);
});

test('TwiML enables DTMF detection alongside multilingual Conversation Relay', () => {
  const xml = buildTwiml('shop.example.com');
  assert.match(xml, /dtmfDetection="true"/);
});

test('interrupt truncates the last assistant turn to utteranceUntilInterrupt and pops when empty', async () => {
  const seen = [];
  const client = {
    messages: {
      create: async (req) => {
        seen.push(req.messages.map((m) => ({ role: m.role, content: m.content })));
        if (seen.length === 1) {
          return { content: [{ type: 'text', text: 'Welcome to Dost Home Living. We have furniture and homeware.' }] };
        }
        return { content: [{ type: 'text', text: 'Sure, how can I help?' }] };
      },
    },
  };
  const sent = [];
  const ws = { send(raw) { sent.push(JSON.parse(raw)); }, on() {} };
  const handle = attachCall(ws, { client });
  await handle(JSON.stringify({ type: 'setup', callSid: 'CA-int', from: '+61412000111' }));
  await handle(JSON.stringify({ type: 'prompt', voicePrompt: 'Hello', lang: 'en', last: true }));
  await handle(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'Welcome to Dost Home Living.' }));
  await handle(JSON.stringify({ type: 'prompt', voicePrompt: 'Just checking hours', lang: 'en', last: true }));
  assert.equal(seen[1].find((m) => m.role === 'assistant')?.content, 'Welcome to Dost Home Living.');

  // Empty utteranceUntilInterrupt means nothing was heard, so the turn is popped.
  await handle(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: '' }));
  await handle(JSON.stringify({ type: 'prompt', voicePrompt: 'Hello again', lang: 'en', last: true }));
  const assistants = seen[2].filter((m) => m.role === 'assistant');
  assert.equal(assistants.length, 1);
  assert.equal(assistants[0].content, 'Welcome to Dost Home Living.');
});

test('DTMF 0 offers a staff callback without calling the model, and 1/2 switch language', async () => {
  let calls = 0;
  const client = { messages: { create: async () => { calls += 1; return { content: [] }; } } };
  const sent = [];
  const ws = { send(raw) { sent.push(JSON.parse(raw)); }, on() {} };
  const handle = attachCall(ws, { client });
  await handle(JSON.stringify({ type: 'setup', callSid: 'CA-dtmf', from: '+61412000111' }));

  await handle(JSON.stringify({ type: 'dtmf', digit: '0' }));
  const zeroText = sent.map((m) => m.token).join('');
  assert.match(zeroText, /callback/i);
  assert.equal(calls, 0);

  sent.length = 0;
  await handle(JSON.stringify({ type: 'dtmf', digit: '1' }));
  assert.equal(sent.find((m) => m.lang)?.lang, HINDI);
  assert.match(sent.map((m) => m.token).join(''), /Hindi ya Hinglish/i);

  sent.length = 0;
  await handle(JSON.stringify({ type: 'dtmf', digit: '2' }));
  assert.equal(sent.find((m) => m.lang)?.lang, ENGLISH);
  assert.match(sent.map((m) => m.token).join(''), /English/i);
  assert.equal(calls, 0);
});

test('LLM 429 or timeout falls back gracefully with a spoken callback offer and no digits', async () => {
  const failing = {
    messages: {
      create: async () => { throw new Error('Gemini HTTP 429: per-minute free limit reached.'); },
    },
  };
  const sent = [];
  const ws = { send(raw) { sent.push(JSON.parse(raw)); }, on() {} };
  const handle = attachCall(ws, { client: failing });
  await handle(JSON.stringify({ type: 'setup', callSid: 'CA-err', from: '+61412000111' }));
  await handle(JSON.stringify({ type: 'prompt', voicePrompt: 'Namaste', lang: 'hi', last: true }));
  const said = sent.map((m) => m.token).join('');
  assert.equal(/\d/.test(said), false);
  assert.match(said, /callback/i);
  assert.equal(sent.find((m) => m.lang)?.lang, HINDI);
});
