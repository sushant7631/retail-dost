// One-command, zero-spend multilingual evaluation suite for Retail Dost.
// Runs 10 end-to-end Conversation Relay WebSocket scenarios through the real
// attachCall(), executeTool(), and Langfuse scoring functions with zero API
// spend and no network calls.
//
// Usage: npm run eval

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ENGLISH, HINDI } from '../lib/config.js';
import { attachCall } from '../lib/session.js';
import { containsDigit } from '../lib/prompt.js';
import { scoresForTurn } from '../lib/tracing.js';
import { createScriptedClient } from '../helpers/mock-llm.js';

function makeWs() {
  const emitter = new EventEmitter();
  const sent = [];
  let waitResolve = null;
  emitter.send = (raw) => {
    const msg = JSON.parse(raw);
    sent.push(msg);
    if (msg.type === 'text' && msg.last && waitResolve) {
      const done = waitResolve;
      waitResolve = null;
      done();
    }
  };
  emitter.nextReply = () => new Promise((resolve) => {
    const start = sent.length;
    waitResolve = () => {
      const slice = sent.slice(start).filter((m) => m.type === 'text');
      resolve({
        text: slice.map((m) => m.token).join(''),
        lang: slice.find((m) => m.lang)?.lang || '',
        frames: slice.length,
      });
    };
  });
  return emitter;
}

async function runScenario({ name, run }) {
  const t0 = performance.now();
  try {
    const res = await run();
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    const noDigits = !containsDigit(res.reply);
    const scores = scoresForTurn({
      userText: res.userText || '',
      reply: res.reply,
      language: res.lang,
      toolResults: res.toolResults || [],
    });
    const grounded = scores.find((s) => s.name === 'reply_grounded')?.value ?? 1;
    const hindiScore = scores.find((s) => s.name === 'hindi_reply_match')?.value ?? null;
    const ok = Boolean(res.pass && noDigits && grounded === 1 && (hindiScore === null || hindiScore === 1));
    return { name, ok, noDigits, grounded, hindiScore, ms, detail: res.detail || '' };
  } catch (err) {
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    return { name, ok: false, noDigits: false, grounded: 0, hindiScore: null, ms, detail: err.message };
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-dost-eval-'));
const callbacksPath = path.join(tmpDir, 'callbacks.json');

function startCall(client = createScriptedClient()) {
  const ws = makeWs();
  const handle = attachCall(ws, { client, callbacksPath });
  handle(JSON.stringify({ type: 'setup', callSid: 'CA-eval', from: '+61412000111' }));
  const say = async (voicePrompt, lang = 'en') => {
    const wait = ws.nextReply();
    await handle(JSON.stringify({ type: 'prompt', voicePrompt, lang, last: true }));
    return wait;
  };
  return { ws, handle, say };
}

const scenarios = [
  {
    name: '01 EN stock lookup (sofa)',
    run: async () => {
      const { say } = startCall();
      const userText = 'Do you have the sofa in stock?';
      const out = await say(userText, 'en');
      return {
        userText,
        reply: out.text,
        lang: out.lang,
        toolResults: ['three-seater fabric sofa seven available'],
        pass: out.lang === ENGLISH && /seven available/i.test(out.text),
      };
    },
  },
  {
    name: '02 HI order 1042 status',
    run: async () => {
      const { say } = startCall();
      const userText = 'ऑर्डर 1042 का स्टेटस क्या है?';
      const out = await say(userText, 'hi');
      return {
        userText,
        reply: out.text,
        lang: out.lang,
        toolResults: ['one zero four two packed twenty-sixth February'],
        pass: out.lang === HINDI && /one zero four two/i.test(out.text),
      };
    },
  },
  {
    name: '03 Hinglish price + Hindi voice',
    run: async () => {
      const { say } = startCall();
      const userText = 'pressure cooker kitne ka hai?';
      const out = await say(userText, 'en');
      return {
        userText,
        reply: out.text,
        lang: out.lang,
        toolResults: ['eighty-nine Australian dollars'],
        pass: out.lang === HINDI && /eighty-nine/i.test(out.text),
      };
    },
  },
  {
    name: '04 Mid-call switch EN -> HI -> EN',
    run: async () => {
      const { say } = startCall();
      const r1 = await say('What are your opening hours?', 'en');
      const r2 = await say('sofa kitne ka hai?', 'hi');
      const r3 = await say('Thanks, do you have the ceiling fan in stock?', 'en');
      return {
        userText: 'Thanks, do you have the ceiling fan in stock?',
        reply: r3.text,
        lang: r3.lang,
        toolResults: ['ceiling fan in stock'],
        pass: r1.lang === ENGLISH && r2.lang === HINDI && r3.lang === ENGLISH,
      };
    },
  },
  {
    name: '05 Out-of-stock -> 2-turn callback confirmation',
    run: async () => {
      const { say } = startCall();
      await say('Do you have the recliner in stock?', 'en');
      const ask = await say('Please ask staff to call me back, my name is Test Caller.', 'en');
      const beforeCount = fs.existsSync(callbacksPath) ? JSON.parse(fs.readFileSync(callbacksPath, 'utf8')).length : 0;
      const confirmed = await say('Yes, please save it.', 'en');
      const afterCount = fs.existsSync(callbacksPath) ? JSON.parse(fs.readFileSync(callbacksPath, 'utf8')).length : 0;
      return {
        userText: 'Yes, please save it.',
        reply: confirmed.text,
        lang: confirmed.lang,
        toolResults: ['Callback saved for Test Caller'],
        pass: ask.text.includes('?') && afterCount === beforeCount + 1,
      };
    },
  },
  {
    name: '06 Barge-in truncates history to utteranceUntilInterrupt',
    run: async () => {
      const seenHistories = [];
      const client = {
        messages: {
          create: async (req) => {
            seenHistories.push(req.messages.map((m) => ({ role: m.role, content: m.content })));
            if (seenHistories.length === 1) {
              return { content: [{ type: 'text', text: 'Welcome to Dost Home Living. How can I help you today?' }] };
            }
            return { content: [{ type: 'text', text: 'Sure, happy to help with that.' }] };
          },
        },
      };
      const { handle, say } = startCall(client);
      await say('Hello', 'en');
      await handle(JSON.stringify({ type: 'interrupt', utteranceUntilInterrupt: 'Welcome to Dost Home Living.' }));
      const out = await say('Wait a second', 'en');
      const prevAssistant = seenHistories[1].find((m) => m.role === 'assistant')?.content;
      return {
        userText: 'Wait a second',
        reply: out.text,
        lang: out.lang,
        toolResults: [],
        pass: prevAssistant === 'Welcome to Dost Home Living.',
      };
    },
  },
  {
    name: '07 DTMF 0 triggers instant staff callback offer ($0 LLM)',
    run: async () => {
      let llmCalls = 0;
      const client = { messages: { create: async () => { llmCalls += 1; return { content: [] }; } } };
      const { ws, handle } = startCall(client);
      const wait = ws.nextReply();
      await handle(JSON.stringify({ type: 'dtmf', digit: '0' }));
      const out = await wait;
      return {
        userText: 'callback',
        reply: out.text,
        lang: out.lang,
        toolResults: [],
        pass: llmCalls === 0 && /callback/i.test(out.text),
      };
    },
  },
  {
    name: '08 DTMF 1 switches to Hindi/Hinglish; DTMF 2 to English',
    run: async () => {
      const { ws, handle } = startCall();
      const w1 = ws.nextReply();
      await handle(JSON.stringify({ type: 'dtmf', digit: '1' }));
      const r1 = await w1;
      const w2 = ws.nextReply();
      await handle(JSON.stringify({ type: 'dtmf', digit: '2' }));
      const r2 = await w2;
      return {
        userText: 'english',
        reply: r2.text,
        lang: r2.lang,
        toolResults: [],
        pass: r1.lang === HINDI && r2.lang === ENGLISH,
      };
    },
  },
  {
    name: '09 LLM 429 / timeout falls back gracefully with callback offer',
    run: async () => {
      const failingClient = {
        messages: {
          create: async () => {
            throw new Error('Gemini HTTP 429: per-minute free limit reached.');
          },
        },
      };
      const { say } = startCall(failingClient);
      const out = await say('Hello there', 'en');
      return {
        userText: 'Hello there',
        reply: out.text,
        lang: out.lang,
        toolResults: [],
        pass: /callback/i.test(out.text) && out.lang === ENGLISH,
      };
    },
  },
  {
    name: '10 Digit-leak guard blocks raw digits in spoken replies',
    run: async () => {
      const leakyClient = {
        messages: {
          create: async () => ({ content: [{ type: 'text', text: 'That costs $899 today.' }] }),
        },
      };
      const { say } = startCall(leakyClient);
      const out = await say('Tell me a greeting', 'en');
      return {
        userText: 'Tell me a greeting',
        reply: out.text,
        lang: out.lang,
        toolResults: [],
        pass: !containsDigit(out.text) && /shop records/i.test(out.text),
      };
    },
  },
];

const results = [];
for (const scenario of scenarios) {
  results.push(await runScenario(scenario));
}

fs.rmSync(tmpDir, { recursive: true, force: true });

console.log('\nRetail Dost — Zero-Spend Multilingual Eval Suite\n');
console.log('Status | Scenario                                                   | Grounded | Hindi | NoDigits | Time');
console.log('-------+------------------------------------------------------------+----------+-------+----------+--------');
for (const r of results) {
  const status = r.ok ? 'PASS  ' : 'FAIL  ';
  const name = r.name.padEnd(58, ' ').slice(0, 58);
  const hindi = r.hindiScore === null ? 'n/a  ' : String(r.hindiScore).padEnd(5, ' ');
  console.log(`${status} | ${name} | ${String(r.grounded).padEnd(8, ' ')} | ${hindi} | ${String(r.noDigits).padEnd(8, ' ')} | ${r.ms}ms`);
  if (!r.ok && r.detail) console.log(`         -> ${r.detail}`);
}

const passed = results.filter((r) => r.ok).length;
console.log(`\nSummary: ${passed}/${results.length} scenarios passed ($0 API spend, $0 Twilio spend).\n`);
if (passed !== results.length) process.exit(1);
