// Child process for the enabled Langfuse path.
// It talks only to a local mock. It never calls cloud.langfuse.com.

import http from 'node:http';
import { attachCall } from '../lib/session.js';
import { createScriptedClient } from '../helpers/mock-llm.js';
import { flushTracing, startTracingIfConfigured, stopTracingForTests } from '../lib/tracing.js';

const realFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const host = new URL(String(url), 'http://127.0.0.1').hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error('Blocked a request to ' + host);
  }
  return realFetch(url, options);
};

const received = [];
const mock = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    received.push({
      url: req.url,
      host: req.headers.host,
      body: Buffer.concat(chunks),
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
});

await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
const port = mock.address().port;
process.env.LANGFUSE_HOST = `http://127.0.0.1:${port}`;
delete process.env.LANGFUSE_BASE_URL;

try {
  const started = await startTracingIfConfigured();
  if (!started) throw new Error('Tracing did not start with the fake test keys.');

  const sent = [];
  const ws = {
    send(raw) { sent.push(JSON.parse(raw)); },
    on() {},
  };
  const handle = attachCall(ws, { client: createScriptedClient() });
  await handle(JSON.stringify({
    type: 'setup',
    callSid: 'CA-trace-on',
    from: '+61412000111',
  }));
  await handle(JSON.stringify({
    type: 'prompt',
    voicePrompt: 'How much is the pressure cooker?',
    lang: 'en',
    last: true,
  }));
  await handle(JSON.stringify({
    type: 'prompt',
    voicePrompt: 'sofa ka stock kya hai?',
    lang: 'en',
    last: true,
  }));
  await flushTracing();

  const spoken = sent.map((message) => message.token).join('');
  const body = received.map((item) => item.body.toString('utf8')).join('\n');
  const hosts = received.map((item) => String(item.host || '').split(':')[0]);
  process.stdout.write(JSON.stringify({
    ok: true,
    requests: received.length,
    spoken,
    body,
    hosts,
    paths: received.map((item) => item.url),
  }));
} catch (error) {
  process.stderr.write(String(error && error.stack || error));
  process.exitCode = 1;
} finally {
  await stopTracingForTests();
  await new Promise((resolve) => mock.close(resolve));
}
