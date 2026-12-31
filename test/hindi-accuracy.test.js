import assert from 'node:assert/strict';
import test from 'node:test';
import { executeTool } from '../lib/tools.js';
import { chooseReplyLanguage } from '../lib/language.js';
import { simulateTurn, resetSessions } from '../lib/simulate.js';
import { ENGLISH, HINDI } from '../lib/config.js';

test('shop tools understand Devanagari product words and order digits', () => {
  assert.match(executeTool('get_price', { query: 'सोफ़ा' }), /eight hundred ninety-nine/);
  assert.match(executeTool('check_stock', { query: 'डाइनिंग टेबल' }), /oak dining table/);
  assert.match(executeTool('check_stock', { query: 'रिलाइनर' }), /Out of stock/);
  assert.match(executeTool('order_status', { order_no: '१०४२' }), /one zero four two.*packed/);
  assert.match(executeTool('get_price', { query: 'डिजिटल घड़ी' }), /No product matched/);
  assert.match(executeTool('get_price', { query: 'bed' }), /Which one do you mean/);
});

test('Roman Hindi question words pick the Hindi voice, English stays English', () => {
  assert.equal(chooseReplyLanguage('order 1042 kab aayega?', 'en', ENGLISH), HINDI);
  assert.equal(chooseReplyLanguage('Dukaan kab khulti hai?', 'en', ENGLISH), HINDI);
  assert.equal(chooseReplyLanguage('how much is the sofa?', 'en', ENGLISH), ENGLISH);
});

test('judge simulator answers Devanagari, returns, and Hindi order questions', async () => {
  resetSessions();
  const sofa = await simulateTurn({ text: 'सोफ़ा कितने का है?', sessionId: 'hi-sofa-nukta' });
  assert.equal(sofa.tools[0]?.name, 'get_price');
  assert.match(sofa.reply, /eight hundred ninety-nine/);

  resetSessions();
  const returns = await simulateTurn({ text: 'can I return a sofa?', sessionId: 'returns' });
  assert.equal(returns.tools[0]?.name, 'store_info');
  assert.match(returns.reply, /^Returns: thirty-day/);

  resetSessions();
  const order = await simulateTurn({ text: 'ऑर्डर 1042 का स्टेटस क्या है?', sessionId: 'hi-order-date' });
  assert.match(order.reply, /एक शून्य चार दो/);
  assert.match(order.reply, /Delivery: Friday twenty-six February/);
  assert.equal(/\d/.test(order.reply), false);
});
