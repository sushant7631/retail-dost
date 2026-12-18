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
});
