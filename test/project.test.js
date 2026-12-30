import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(name) {
  return fs.readFileSync(path.join(root, name), 'utf8');
}

test('licence, env template, and starter notice are in place', () => {
  const license = read('LICENSE');
  assert.match(license, /MIT License/);
  assert.match(license, /Copyright \(c\) 2026 Sushant/);

  const notice = read('NOTICE');
  assert.match(notice, /ISC/);
  assert.match(notice, /ai-phone-agent-conversation-relay-javascript/);

  const example = read('.env.example');
  for (const name of ['ANTHROPIC_API_KEY', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'DOMAIN']) {
    assert.match(example, new RegExp(`^${name}=$`, 'm'));
  }
  assert.match(example, /^LANGFUSE_PUBLIC_KEY=pk-lf-your-public-key$/m);
  assert.match(example, /^LANGFUSE_SECRET_KEY=sk-lf-your-secret-key$/m);
  assert.match(example, /^LANGFUSE_HOST=https:\/\/cloud\.langfuse\.com$/m);
  assert.match(example, /^# LANGFUSE_BASE_URL=https:\/\/cloud\.langfuse\.com$/m);
  assert.equal(fs.existsSync(path.join(root, '.env')), false);

  const starter = read('vendor/twilio-conversation-relay-starter/index.js');
  assert.match(starter, /conversationRelay/);
  assert.match(starter, /lookup_flight_status/);
  assert.match(read('vendor/twilio-conversation-relay-starter/package.json'), /"license": "ISC"/);
});

test('deploy files exist and do not contain secrets', () => {
  for (const name of ['Dockerfile', 'fly.toml', 'railway.toml', 'start.sh', 'README.md']) {
    assert.equal(fs.existsSync(path.join(root, name)), true, name);
  }
  const fly = read('fly.toml');
  assert.match(fly, /min_machines_running\s*=\s*1/);
  assert.equal(fly.includes('sk-'), false);
  assert.equal(read('Dockerfile').includes('sk-'), false);
  const readme = read('README.md');
  assert.match(readme, /docs\/open-agentic-web-participant-badge\.svg/);
  assert.match(readme, /Open Agentic Web Challenge participant/);
  assert.match(readme, /LANGFUSE_PUBLIC_KEY/);
  assert.match(readme, /LANGFUSE_SECRET_KEY/);
  assert.match(readme, /LANGFUSE_HOST/);
  assert.match(readme, /LANGFUSE_BASE_URL/);
  assert.match(readme, /hindi_reply_match/);
  assert.match(readme, /reply_grounded/);
  assert.match(readme, /docs\/langfuse-trace\.png/);
  assert.equal(fs.existsSync(path.join(root, 'docs', 'langfuse-trace.png')), true);
  assert.doesNotMatch(readme, /LANGFUSE_DASHBOARD_SCREENSHOT/);
  assert.match(readme, /Retail Dost/);
});
