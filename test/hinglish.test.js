// Checks for the Hinglish tidy-up in lib/hinglish.js.
import assert from 'node:assert/strict';
import test from 'node:test';
import { polishHinglish } from '../lib/hinglish.js';
import { buildSystemPrompt, containsDigit, replyStatesShopFact } from '../lib/prompt.js';

test('Hinglish clock times are said the Hindi way', () => {
  assert.equal(
    polishHinglish('Delivery Friday twenty-six February two thousand twenty-seven ko subah nine am se dopahar one pm ke beech hogi.'),
    'Delivery Friday twenty-six February two thousand twenty-seven ko subah nau baje se dopahar ek baje ke beech hogi.',
  );
  assert.equal(
    polishHinglish('Sunday subah ten am se dopahar four pm tak khuli rehti hai.'),
    'Sunday subah das baje se shaam chaar baje tak khuli rehti hai.',
  );
  assert.equal(polishHinglish('Dukaan khuli hai six pm.'), 'Dukaan khuli hai shaam chhe baje.');
  assert.equal(polishHinglish('Hours: nine am to six pm.'), 'Hours: subah nau baje se shaam chhe baje.');
  assert.equal(
    polishHinglish('Delivery ko subah nine se dopahar one baje ke beech hogi.'),
    'Delivery ko subah nau baje se dopahar ek baje ke beech hogi.',
  );
  assert.equal(polishHinglish('Dukaan shaam six baje band hoti hai.'), 'Dukaan shaam chhe baje band hoti hai.');
  assert.equal(
    polishHinglish('Monday se Saturday subah nau am se shaam chhe baje tak khuli rehti hai.'),
    'Monday se Saturday subah nau baje se shaam chhe baje tak khuli rehti hai.',
  );
  assert.equal(polishHinglish('Chhah pm tak.'), 'Shaam chhe baje tak.');
  assert.equal(containsDigit(polishHinglish('nine am to six pm')), false);
});

test('prices and counts are left alone', () => {
  const text = 'Ceiling fan ki keemat two hundred nineteen Australian dollars hai, aur fifteen stock mein hain.';
  assert.equal(polishHinglish(text), text);
  const count = 'Subah two sofas aayenge.';
  assert.equal(polishHinglish(count), count);
});

test('the assistant speaks in one consistent voice', () => {
  assert.equal(polishHinglish('Kya main aap ki madad kar sakti hoon?'), 'Kya main aap ki madad kar sakta hoon?');
  assert.equal(polishHinglish('Main check karungi.'), 'Main check karunga.');
  assert.equal(polishHinglish('Delivery kal hogi.'), 'Delivery kal hogi.');
  assert.match(buildSystemPrompt({ replyLanguage: 'hi-IN' }), /masculine first person/);
  assert.doesNotMatch(buildSystemPrompt({ replyLanguage: 'en-AU' }), /masculine/);
});

test('a Hinglish clock time still counts as a shop fact', () => {
  assert.equal(replyStatesShopFact('Dukaan subah nau baje khulti hai.'), true);
});

test('a date translated into Hindi goes back to the tool wording', () => {
  assert.equal(polishHinglish('Nayi stock bees January ko aayegi.'), 'Nayi stock twenty January ko aayegi.');
});
