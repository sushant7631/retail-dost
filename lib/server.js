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

function renderHome({ host, anthropicConfigured, twilioTokenSet, validateSignature }) {
  const webhook = escapeHtml(host ? `https://${host}/twiml` : '/twiml');
  const keyLine = anthropicConfigured
    ? 'The Anthropic key is set, so the assistant can answer.'
    : 'The Anthropic key is missing. The server will run, but a caller will not get shop answers until you add ANTHROPIC_API_KEY to the .env file.';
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
    <p>Health check: <a href="/health">/health</a></p>
  </main>
</body>
</html>`;
}

export function createApp(options = {}) {
  const app = express();
  expressWs(app);
  app.use(express.urlencoded({ extended: false }));

  const domain = pick(options, 'domain', 'DOMAIN');
  const authToken = pick(options, 'twilioAuthToken', 'TWILIO_AUTH_TOKEN') || '';
  const accountSid = pick(options, 'twilioAccountSid', 'TWILIO_ACCOUNT_SID') || '';
  const validateSignature = signatureIsOn(pick(options, 'validateSignature', 'VALIDATE_TWILIO_SIGNATURE'), authToken);
  const client = Object.prototype.hasOwnProperty.call(options, 'client')
    ? options.client
    : (process.env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null);
  const anthropicConfigured = Object.prototype.hasOwnProperty.call(options, 'anthropicConfigured')
    ? Boolean(options.anthropicConfigured)
    : Boolean(process.env.ANTHROPIC_API_KEY);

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
      twilioTokenSet: Boolean(authToken),
      validateSignature,
    }));
  });

  const sendTwiml = (req, res) => {
    if (req.method === 'POST' && !postAllowed(req, { authToken, accountSid, validateSignature, domain })) {
      res.status(403).type('text/plain').send('Twilio signature check failed.');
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
