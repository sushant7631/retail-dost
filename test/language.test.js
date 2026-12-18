import assert from 'node:assert/strict';
import test from 'node:test';
import { ENGLISH, HINDI } from '../lib/config.js';
import { chooseReplyLanguage } from '../lib/language.js';

test('English stays on the Australian English voice', () => {
  assert.equal(chooseReplyLanguage('How much is the sofa?', 'en'), ENGLISH);
  assert.equal(chooseReplyLanguage('What time do you open?', 'en-US'), ENGLISH);
  assert.equal(chooseReplyLanguage('hello', undefined, ENGLISH), ENGLISH);
});

test('Hindi, Hinglish, and a Hindi speech tag use the Hindi voice', () => {
  assert.equal(chooseReplyLanguage('sofa ka price kya hai', 'en'), HINDI);
  assert.equal(chooseReplyLanguage('सोफे की कीमत क्या है', 'en'), HINDI);
  assert.equal(chooseReplyLanguage('delivery please', 'hi'), HINDI);
  assert.equal(chooseReplyLanguage('namaste', 'en-AU'), HINDI);
  assert.equal(chooseReplyLanguage('hello', undefined, HINDI), HINDI);
});
