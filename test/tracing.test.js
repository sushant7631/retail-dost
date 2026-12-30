import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  isPlaceholder,
  redactForTrace,
  tracingBaseUrl,
  tracingConfigured,
  tracingSummary,
} from '../lib/tracing.js';
import { attachCall } from '../lib/session.js';
import { createScriptedClient } from '../helpers/mock-llm.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Langfuse stays off when keys are missing, empty, or placeholders', () => {
  assert.equal(tracingConfigured({}), false);
  assert.equal(tracingConfigured({ LANGFUSE_PUBLIC_KEY: '', LANGFUSE_SECRET_KEY: '' }), false);
  assert.equal(tracingConfigured({
    LANGFUSE_PUBLIC_KEY: 'pk-lf-your-public-key',
    LANGFUSE_SECRET_KEY: 'sk-lf-your-secret-key',
  }), false);
  assert.equal(tracingConfigured({
    LANGFUSE_PUBLIC_KEY: 'pk-lf-...',
    LANGFUSE_SECRET_KEY: 'sk-lf-...',
  }), false);
  assert.equal(isPlaceholder('your-public-key'), true);
  assert.equal(tracingSummary({}), 'off');
  assert.equal(tracingBaseUrl({}), 'https://cloud.langfuse.com');
  assert.equal(tracingBaseUrl({ LANGFUSE_BASE_URL: 'https://your-langfuse-host.example.com' }), 'https://cloud.langfuse.com');
});

test('trace redaction hides phone numbers and secrets', () => {
  const redacted = redactForTrace({
    phone: '+61412000111',
    from: '+61412000111',
    query: 'sofa',
    note: 'Call +61412000111 with key sk-lf-not-a-real-secret',
    result: 'Callback saved for Anita. The phone number, one digit at a time, is six one four. A teammate at the shop will call them back.',
  });
  assert.equal(redacted.phone, '[phone hidden]');
  assert.equal(redacted.from, '[phone hidden]');
  assert.equal(redacted.query, 'sofa');
  assert.equal(redacted.note.includes('+61412000111'), false);
  assert.equal(redacted.note.includes('sk-lf-not-a-real-secret'), false);
  assert.match(redacted.result, /phone number is saved/);
  assert.equal(redacted.result.includes('six one four'), false);
});

test('a mocked call still answers when Langfuse keys are absent', async () => {
  const previous = {
    LANGFUSE_PUBLIC_KEY: process.env.LANGFUSE_PUBLIC_KEY,
    LANGFUSE_SECRET_KEY: process.env.LANGFUSE_SECRET_KEY,
    LANGFUSE_BASE_URL: process.env.LANGFUSE_BASE_URL,
  };
  delete process.env.LANGFUSE_PUBLIC_KEY;
  delete process.env.LANGFUSE_SECRET_KEY;
  delete process.env.LANGFUSE_BASE_URL;
  const sent = [];
  const ws = {
    sent,
    send(raw) { sent.push(JSON.parse(raw)); },
    on() {},
  };
  try {
    const handle = attachCall(ws, { client: createScriptedClient() });
    await handle(JSON.stringify({
      type: 'setup',
      callSid: 'CA-trace-off',
      from: '+61412000111',
    }));
    await handle(JSON.stringify({
      type: 'prompt',
      voicePrompt: 'How much is the pressure cooker?',
      lang: 'en',
      last: true,
    }));
    const said = sent.map((message) => message.token).join('');
    assert.match(said, /eighty-nine Australian dollars/);
    assert.equal(/\d/.test(said), false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('enabled tracing posts a redacted turn to a local mock, never to Langfuse cloud', async () => {
  const child = spawn(process.execPath, [path.join(root, 'helpers', 'tracing-enabled-child.mjs')], {
    cwd: root,
    env: {
      ...process.env,
      LANGFUSE_PUBLIC_KEY: 'pk-lf-retail-dost-test',
      LANGFUSE_SECRET_KEY: 'sk-lf-retail-dost-test',
      LANGFUSE_OTEL_COMPRESSION: 'none',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(code, 0, stderr || stdout);
  const jsonLine = stdout.trim().split('\n').filter((line) => line.startsWith('{')).at(-1);
  const result = JSON.parse(jsonLine);
  assert.equal(result.ok, true);
  assert.ok(result.requests >= 1, 'the mock Langfuse host should receive a trace');
  assert.match(result.spoken, /eighty-nine Australian dollars/);
  assert.equal(result.body.includes('+61412000111'), false);
  assert.equal(result.body.includes('61412000111'), false);
  assert.equal(result.body.includes('sk-lf-retail-dost-test'), false);
  assert.equal(result.hosts.every((host) => host === '127.0.0.1'), true);
  assert.match(result.body, /pressure cooker|get_price|assistant-turn|llm-call/i);
  const traces = [...result.body.matchAll(/"traceId":"([a-f0-9]+)"/g)].map((match) => match[1]);
  assert.ok(traces.length >= 2, 'the turn, model call, and tool should share a trace');
  assert.equal(new Set(traces).size, 1);
});
