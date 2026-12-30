// Retail Dost
//
// Phone agent for the fictional shop Dost Home Living.
// Sushant: from this folder, run ./start.sh  (or: npm install && npm start)
//
// The WebSocket call loop is adapted from Twilio's Conversation Relay sample:
//   https://github.com/twilio-samples/ai-phone-agent-conversation-relay-javascript
//   commit 0ecf9a8fc8c4ee351ae3bd2ef55a97163b936f55
// A copy of that sample is in vendor/twilio-conversation-relay-starter/.
// Its package.json declares the ISC licence. See NOTICE.

import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './lib/server.js';
import { defaultStorePath } from './lib/tools.js';
import { geminiChosen } from './lib/gemini.js';
import { startTracingIfConfigured, tracingSummary } from './lib/tracing.js';

const app = createApp();

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return fileURLToPath(import.meta.url) === path.resolve(entry);
}

if (invokedDirectly()) {
  const port = Number(process.env.PORT) || 8000;
  // Tracing stays off when the Langfuse keys are missing or still placeholders.
  await startTracingIfConfigured();
  const server = app.listen(port, '0.0.0.0');
  server.on('listening', () => {
    const domain = process.env.DOMAIN || `localhost:${port}`;
    console.log('');
    console.log('Retail Dost is listening.');
    console.log(`  Local page:  http://localhost:${port}`);
    console.log(`  Health:      http://localhost:${port}/health`);
    console.log(`  Shop file:   ${defaultStorePath()}`);
    console.log(`  Webhook:     https://${domain}/twiml`);
    const useGemini = geminiChosen();
    if (useGemini) console.log(`  Gemini key:  ${process.env.GEMINI_API_KEY ? 'set' : 'MISSING'}`);
    else console.log(`  Anthropic key: ${process.env.ANTHROPIC_API_KEY ? 'set' : 'MISSING'}`);
    console.log(`  Twilio token:${process.env.TWILIO_AUTH_TOKEN ? ' set' : ' not set'}`);
    console.log(`  Langfuse tracing: ${tracingSummary()}`);
    console.log('');
    if (useGemini) {
      if (!process.env.GEMINI_API_KEY) console.log('Add GEMINI_API_KEY to the .env file, then start again, before a real phone call.');
    } else if (!process.env.ANTHROPIC_API_KEY) {
      console.log('Add ANTHROPIC_API_KEY to the .env file, then start again, before a real phone call.');
    }
  });
  server.on('error', (error) => {
    console.error(`Retail Dost could not start: ${error.message}`);
    if (error.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Set PORT to another number in the .env file.`);
    }
    process.exit(1);
  });
}

export { app };
