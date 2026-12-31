#!/usr/bin/env node
// Latency check for the phone path: time from the caller's finished sentence
// (Conversation Relay "prompt") to the first spoken text and to the end of
// the reply ("last": true).
//
//   npm run latency
//       Starts this repo's server on 127.0.0.1 with the model from .env
//       (LLM_PROVIDER=gemini and GEMINI_API_KEY), plays the prompts below over
//       a local WebSocket that speaks the Conversation Relay protocol, and
//       prints p50/p95. Needs a Gemini key. Spends only free-tier requests.
//
//   npm run latency -- --mock
//       Same run with the stand-in model from the tests. No key, no network.
//       Useful to check the script itself.
//
//   npm run latency -- --repeat 2 --pace-ms 9000
//       Repeat the prompt list, and wait between turns to stay under the
//       free limit of 15 Gemini requests a minute.
//
// Twilio speech recognition and speech playback add their own time on a real
// phone call. This measures only the server and model part.

import 'dotenv/config';
import { performance } from 'node:perf_hooks';
import { createApp } from '../lib/server.js';
import { createScriptedClient } from '../helpers/mock-llm.js';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
};
const useMock = args.includes('--mock');
const repeat = Math.max(1, flag('--repeat', 1));
const paceMs = flag('--pace-ms', useMock ? 0 : 9000);

// Fictional caller lines, in English, Hinglish and Hindi (Devanagari).
const PROMPTS = [
  { lang: 'en', text: 'Hi, how much is the three-seater fabric sofa?' },
  { lang: 'en', text: 'sofa kitne ka hai?' },
  { lang: 'hi', text: 'ऑर्डर 1042 का स्टेटस क्या है?' },
  { lang: 'en', text: 'Mera order number 1042 hai, delivery kab hogi?' },
  { lang: 'hi', text: 'आपकी दुकान कब खुलती है?' },
  { lang: 'en', text: 'Kya recliner armchair abhi stock mein hai?' },
  { lang: 'hi', text: 'सोफ़ा कितने का है?' },
  { lang: 'en', text: 'What are your opening hours?' },
];

if (!useMock && !process.env.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY is not set. Add it to .env, or run: npm run latency -- --mock');
  process.exit(2);
}
if (!useMock) process.env.LLM_PROVIDER = 'gemini';

// Count model requests so the report shows how many free requests were used.
let modelRequests = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (String(input).includes('generativelanguage.googleapis.com')) modelRequests += 1;
  return realFetch(input, init);
};

const app = useMock ? createApp({ client: createScriptedClient() }) : createApp();
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.on('listening', resolve));
const port = server.address().port;

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, index)]);
}

async function openCall() {
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws');
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-latency', from: '+61400000000' }));
  return ws;
}

function askTurn(ws, prompt) {
  return new Promise((resolve) => {
    let started = 0;
    let first = null;
    const tokens = [];
    let lang = '';
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type !== 'text') return;
      if (first === null && msg.token) first = performance.now() - started;
      if (msg.lang) lang = msg.lang;
      tokens.push(msg.token || '');
      if (msg.last) {
        ws.removeEventListener('message', onMessage);
        resolve({ firstMs: first ?? performance.now() - started, fullMs: performance.now() - started, reply: tokens.join(''), lang });
      }
    };
    ws.addEventListener('message', onMessage);
    started = performance.now();
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: prompt.text, lang: prompt.lang, last: true }));
    setTimeout(() => {
      ws.removeEventListener('message', onMessage);
      resolve({ firstMs: null, fullMs: performance.now() - started, reply: '(no reply within 30 s)', lang: '' });
    }, 30000).unref();
  });
}

const ws = await openCall();
const rows = [];
let turn = 0;
for (let r = 0; r < repeat; r += 1) {
  for (const prompt of PROMPTS) {
    if (turn > 0 && paceMs) await new Promise((resolve) => setTimeout(resolve, paceMs));
    turn += 1;
    const out = await askTurn(ws, prompt);
    rows.push({ ...prompt, ...out });
    const f = out.firstMs === null ? '  n/a' : String(Math.round(out.firstMs)).padStart(5);
    console.log(String(turn).padStart(2) + '  first ' + f + ' ms  full ' + String(Math.round(out.fullMs)).padStart(5) + ' ms  [' + (out.lang || '?') + '] ' + prompt.text);
    console.log('      ' + out.reply);
  }
}
ws.close();
server.close();

const first = rows.map((row) => row.firstMs).filter((v) => v !== null);
const full = rows.map((row) => row.fullMs);
console.log('');
console.log('Model: ' + (useMock ? 'stand-in test model' : (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite')) + ', turns: ' + rows.length + ', model requests: ' + modelRequests);
console.log('First spoken text  p50 ' + percentile(first, 50) + ' ms   p95 ' + percentile(first, 95) + ' ms');
console.log('Full reply         p50 ' + percentile(full, 50) + ' ms   p95 ' + percentile(full, 95) + ' ms');
if (args.includes('--json')) {
  console.log(JSON.stringify({ rows, firstP50: percentile(first, 50), firstP95: percentile(first, 95), fullP50: percentile(full, 50), fullP95: percentile(full, 95), modelRequests }, null, 2));
}
process.exit(0);
