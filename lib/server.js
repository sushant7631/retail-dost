// The small web server Twilio talks to.
// GET  /           a plain status page for the shop owner
// GET  /health     used by Fly.io and Railway
// POST /twiml      tells Twilio to open Conversation Relay
// WS   /ws         the live call

import express from 'express';
import expressWs from 'express-ws';
import twilio from 'twilio';
import Anthropic from '@anthropic-ai/sdk';
import { attachCall } from './session.js';
import { loadStore } from './tools.js';
import { buildTwiml } from './twiml.js';
import { geminiChosen, geminiClientFromEnv } from './gemini.js';
import { JUDGE_PRESETS, simulateTurn } from './simulate.js';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function cleanDomain(value) {
  let host = String(value || '').trim();
  host = host.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!host) return '';
  // Ignore the placeholder from .env.example if it was left unchanged.
  if (host.includes('your-ngrok-hostname') || host.includes('example.com')) return '';
  return host;
}

export function publicHost(req, domain) {
  const configured = cleanDomain(domain);
  if (configured) return configured;
  const forwarded = req.headers['x-forwarded-host'];
  const raw = (Array.isArray(forwarded) ? forwarded[0] : forwarded) || req.headers.host || '';
  return cleanDomain(String(raw).split(',')[0]);
}

function pick(options, key, envName) {
  if (Object.prototype.hasOwnProperty.call(options, key)) return options[key];
  return process.env[envName];
}

function signatureIsOn(flag, authToken) {
  if (flag === true || flag === 'true') return true;
  if (flag === false || flag === 'false') return false;
  return String(authToken || '').length > 0;
}

function postAllowed(req, { authToken, accountSid, validateSignature, domain }) {
  if (accountSid && req.body && req.body.AccountSid && req.body.AccountSid !== accountSid) {
    console.error('[Retail Dost] The Account SID on this webhook does not match .env.');
    return false;
  }
  if (!validateSignature) return true;
  const signature = req.get('x-twilio-signature') || '';
  const host = publicHost(req, domain);
  const url = `https://${host}${req.originalUrl}`;
  const ok = twilio.validateRequest(authToken, signature, url, req.body || {});
  if (!ok) console.error('[Retail Dost] Twilio signature check failed.');
  return ok;
}

function headerValue(req, name) {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0] || '';
  return value || '';
}

// Conversation Relay connects to the url in the TwiML, which is wss://host/ws
// with no trailing slash. The upgrade is a GET, so there is no POST body to
// fold into the signature. Fly terminates TLS and the app sees plain HTTP, so
// the scheme on the request is not the scheme Twilio signed.
function relayUpgradePath(req) {
  const raw = req.url || '';
  const path = raw.split('?')[0];
  return path === '/ws' || path === '/ws/';
}

function relaySignatureUrls(host, req) {
  const raw = req.url || '';
  const query = raw.includes('?') ? raw.slice(raw.indexOf('?')) : '';
  return [`wss://${host}/ws${query}`, `https://${host}/ws${query}`];
}

function upgradeAllowed(req, { authToken, validateSignature, domain }) {
  if (!validateSignature) return true;
  if (!relayUpgradePath(req)) return false;
  const signature = headerValue(req, 'x-twilio-signature');
  const host = publicHost(req, domain);
  if (!signature || !authToken || !host) {
    console.error('[Retail Dost] Twilio signature check failed for /ws.');
    return false;
  }
  // Twilio signs wss://host/ws. Also accept the https form of that same host
  // and path, in case a proxy presents the handshake that way. Params stay
  // empty: the handshake has no body, and any query string is already in the URL.
  let ok = false;
  for (const url of relaySignatureUrls(host, req)) {
    if (twilio.validateRequest(authToken, signature, url, {})) ok = true;
  }
  if (!ok) console.error('[Retail Dost] Twilio signature check failed for /ws.');
  return ok;
}

function shopSummary() {
  try {
    const store = loadStore();
    return `${store.products.length} products and ${store.orders.length} orders are loaded from data/store-data.json.`;
  } catch (error) {
    return `The shop file could not be read (${error.message}).`;
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderHome({ host, anthropicConfigured, twilioTokenSet, validateSignature, gemini }) {
  const webhook = escapeHtml(host ? `https://${host}/twiml` : '/twiml');
  let keyLine = anthropicConfigured
    ? 'The Anthropic key is set, so the assistant can answer.'
    : 'The Anthropic key is missing. The server will run, but a caller will not get shop answers until you add ANTHROPIC_API_KEY to the .env file.';
  // Optional free model, chosen with LLM_PROVIDER=gemini.
  if (gemini) {
    keyLine = gemini.configured
      ? 'The Gemini key is set, so the assistant can answer.'
      : 'LLM_PROVIDER is gemini, but GEMINI_API_KEY is missing. A caller will not get shop answers until you add it.';
  }
  const twilioLine = twilioTokenSet
    ? `The Twilio auth token is set. Signature checks are ${validateSignature ? 'on' : 'off'}.`
    : 'The Twilio auth token is not set. That is fine for a first local test. Add it before you leave the server on the public internet.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Retail Dost</title>
  <style>
    body { font-family: Georgia, "Iowan Old Style", serif; margin: 0; background: #f6f1e8; color: #241c14; }
    main { max-width: 38rem; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; }
    h1 { font-weight: 500; letter-spacing: -0.03em; margin-bottom: 0.25rem; }
    p, li { line-height: 1.5; }
    code { font-family: ui-monospace, monospace; font-size: 0.95em; }
    a { color: #6b3a1f; }
  </style>
</head>
<body>
  <main>
    <h1>Retail Dost</h1>
    <p>Phone assistant for the fictional shop Dost Home Living, Parramatta.</p>
    <p>${shopSummary()}</p>
    <p>${keyLine}</p>
    <p>${twilioLine}</p>
    <h2>Twilio voice webhook</h2>
    <p>In the Twilio phone number, set “A call comes in” to <strong>Webhook</strong>, method <strong>HTTP POST</strong>, and this URL:</p>
    <p><code>${webhook}</code></p>
    <p>Zero-spend simulated caller (no phone number, no paid API): <a href="/demo">/demo</a></p>
    <p>Health check: <a href="/health">/health</a></p>
  </main>
</body>
</html>`;
}

export function createApp(options = {}) {
  const app = express();
  const domain = pick(options, 'domain', 'DOMAIN');
  const authToken = pick(options, 'twilioAuthToken', 'TWILIO_AUTH_TOKEN') || '';
  const accountSid = pick(options, 'twilioAccountSid', 'TWILIO_ACCOUNT_SID') || '';
  const validateSignature = signatureIsOn(pick(options, 'validateSignature', 'VALIDATE_TWILIO_SIGNATURE'), authToken);

  // verifyClient runs before the 101 Switching Protocols response. A false
  // result is a normal HTTP rejection, and the WebSocket is never accepted.
  expressWs(app, undefined, {
    wsOptions: {
      verifyClient(info, done) {
        try {
          const allowed = upgradeAllowed(info.req, { authToken, validateSignature, domain });
          if (!allowed) {
            done(false, 403, 'Twilio signature check failed.');
            return;
          }
          done(true);
        } catch (error) {
          console.error('[Retail Dost] Twilio signature check failed for /ws.', error.message);
          done(false, 403, 'Twilio signature check failed.');
        }
      },
    },
  });
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json({ limit: '32kb' }));
  // Claude is the default. Gemini is used only when LLM_PROVIDER=gemini.
  const useGemini = geminiChosen();
  const client = Object.prototype.hasOwnProperty.call(options, 'client')
    ? options.client
    : useGemini
      ? geminiClientFromEnv()
      : (process.env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null);
  const gemini = useGemini ? { configured: Boolean(client) } : null;
  const anthropicConfigured = Object.prototype.hasOwnProperty.call(options, 'anthropicConfigured')
    ? Boolean(options.anthropicConfigured)
    : Boolean(process.env.ANTHROPIC_API_KEY);

  const demoPage = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'demo.html');

  // Free simulated caller. Judges can try Hindi, English and Hinglish
  // without a Twilio number and without an Anthropic key.
  app.get('/demo', (_req, res) => {
    res.type('html').send(fs.readFileSync(demoPage, 'utf8'));
  });

  // The four one-click judge presets shown on /demo. Read-only, no keys.
  app.get('/api/demo-presets', (_req, res) => {
    res.json({ zeroSpend: true, presets: JUDGE_PRESETS });
  });

  app.post('/api/simulate', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      // A live model reply is opt-in twice: the operator must set
      // DEMO_ALLOW_LIVE_MODEL=true on the server, and the request must ask.
      // Without the operator switch, a public visitor cannot spend the
      // server's Gemini or Anthropic key through /api/simulate.
      // The hosted copy uses Gemini, so this is also how the owner can
      // produce one traced turn without a Twilio phone number.
      const wantsLive = body.useLiveModel === true && process.env.DEMO_ALLOW_LIVE_MODEL === 'true';
      const liveClient = wantsLive && geminiChosen() ? geminiClientFromEnv() : null;
      const apiKey = wantsLive && !geminiChosen() ? String(process.env.ANTHROPIC_API_KEY || '') : '';
      const result = await simulateTurn({
        text: body.text,
        sessionId: body.sessionId,
        useLiveModel: wantsLive,
        apiKey,
        client: liveClient || undefined,
        storePath: options.storePath,
        callbacksPath: options.demoCallbacksPath,
      });
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: 'The simulated caller could not answer.', detail: String(error.message || error).slice(0, 180) });
    }
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, agent: 'Retail Dost', store: 'Dost Home Living' });
  });

  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  app.get('/', (req, res) => {
    res.type('html').send(renderHome({
      host: publicHost(req, domain),
      anthropicConfigured,
      gemini,
      twilioTokenSet: Boolean(authToken),
      validateSignature,
    }));
  });

  // Allow ten calls from each caller in a ten-minute window.
  // Store only hashes of caller numbers, and keep this cache bounded.
  const callerWindows = new Map();
  const callerLimit = 10;
  const callerWindowMs = 10 * 60 * 1000;

  function callerRateLimited(from) {
    const now = Date.now();
    const caller = typeof from === 'string' && from ? from : 'unknown';
    const key = createHash('sha256').update(caller).digest('hex');
    for (const [id, window] of callerWindows) {
      if (now - window.start >= callerWindowMs) callerWindows.delete(id);
    }
    let window = callerWindows.get(key);
    if (!window) {
      // Drop the oldest window if the cache fills up.
      if (callerWindows.size >= 5000) callerWindows.delete(callerWindows.keys().next().value);
      window = { start: now, calls: 0 };
      callerWindows.set(key, window);
    }
    window.calls += 1;
    return window.calls > callerLimit;
  }

  const sendTwiml = (req, res) => {
    if (req.method === 'POST' && !postAllowed(req, { authToken, accountSid, validateSignature, domain })) {
      res.status(403).type('text/plain').send('Twilio signature check failed.');
      return;
    }
    // Count only incoming Twilio POST requests, after checking the signature.
    // Browser previews use GET and are not affected.
    if (req.method === 'POST' && callerRateLimited(req.body?.From)) {
      const response = new twilio.twiml.VoiceResponse();
      response.say('You have called several times recently. Please try again in ten minutes.');
      response.hangup();
      res.type('text/xml').send(response.toString());
      return;
    }
    const host = publicHost(req, domain);
    if (!host) {
      res.status(500).type('text/plain').send('This server needs a public hostname. Set DOMAIN, or call it through a host Twilio can reach.');
      return;
    }
    res.type('text/xml').send(buildTwiml(host));
  };

  // GET is so you can open the webhook in a browser and see the XML.
  // Twilio itself should be set to HTTP POST.
  app.get('/twiml', sendTwiml);
  app.post('/twiml', sendTwiml);

  app.ws('/ws', (ws) => {
    attachCall(ws, {
      client,
      callbacksPath: options.callbacksPath,
      storePath: options.storePath,
      model: options.model,
    });
  });

  return app;
}
