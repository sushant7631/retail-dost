// Checks that fictional order 1042 uses the updated delivery date.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { simulateTurn, resetSessions } from '../lib/simulate.js';

const spoken = 'Friday twenty-six February two thousand twenty-seven';

test('fictional order 1042 is due on Friday 26 February 2027', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../data/store-data.json', import.meta.url), 'utf8'));
  const order = data.orders.find((row) => row.order_no === '1042');
  assert.equal(order.delivery_date, 'Friday 26 February 2027');
  assert.equal(new Date('2027-02-26T00:00:00Z').getUTCDay(), 5);
});

test('English, Hinglish and Hindi order questions return the updated delivery date', async () => {
  resetSessions();
  const questions = [
    'when will order 1042 arrive?',
    'order 1042 kab aayega?',
    'ऑर्डर 1042 का स्टेटस क्या है?',
  ];
  for (const [index, text] of questions.entries()) {
    const result = await simulateTurn({ text, sessionId: 'order-date-' + index });
    assert.equal(result.mode, 'simulated');
    assert.equal(result.zeroSpend, true);
    assert.match(result.tools[0].result, new RegExp(spoken));
    if (index < 2) assert.match(result.reply, new RegExp(spoken));
    // The Hindi status preset leaves out the date, as it did before.
    assert.equal(/\d/.test(result.reply), false);
    assert.doesNotMatch(JSON.stringify(result), /twenty December|20 December/);
    assert.equal(result.inventedNumbers, false);
  }
});
