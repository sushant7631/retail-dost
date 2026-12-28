import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSystemPrompt, questionNeedsShopFacts, replyStatesShopFact, suggestShopTool } from '../lib/prompt.js';
import { attachCall } from '../lib/session.js';

test('Hindi and Hinglish shop questions need a tool', () => {
  const questions = [
    'आपकी दुकान का पता क्या है?',
    'एड्रेस बताइए',
    'दुकान कहाँ है?',
    'दुकान कब खुलती है?',
    'दुकान का समय क्या है?',
    'टाइमिंग क्या है?',
    'वापसी कैसे होगी?',
    'रिटर्न पॉलिसी क्या है?',
    'डिलीवरी कब होगी?',
    'इसकी कीमत कितनी है?',
    'क्या यह उपलब्ध है?',
    'मेरा ऑर्डर कहाँ है?',
    'Shop ka pata batao',
    'Aapki dukaan kahan hai?',
    'Store ki timing kya hai?',
    'Dukaan kab khulti hai?',
    'Kab band hoti hai?',
    'Sofa kitne ka hai?',
  ];
  for (const q of questions) assert.equal(questionNeedsShopFacts(q), true, q);
  assert.equal(suggestShopTool('आपकी दुकान का पता क्या है?'), 'store_info');
  assert.equal(suggestShopTool('सीलिंग फैन की कीमत कितनी है?'), 'get_price');
  for (const q of ['Hello', 'नमस्ते', 'Thank you', 'Please call me back about my order']) {
    assert.equal(questionNeedsShopFacts(q), false, q);
  }
});

test('a reply that states a shop fact is recognised', () => {
  for (const r of [
    'Dost Home Living ki shop eighty-eight Church Street, Parramatta mein hai.',
    'It costs two hundred dollars.',
    'We open at nine am.',
    'Dukaan nau baje nahi, nine baje khulti hai.',
    'There are seven available.',
    'Your order is packed.',
  ]) assert.equal(replyStatesShopFact(r), true, r);
  for (const r of ['Hello from Dost Home Living. How can I help?', 'I can check the price or stock for you.']) {
    assert.equal(replyStatesShopFact(r), false, r);
  }
});

function call(replies) {
  const sent = [];
  const requests = [];
  const client = { messages: { async create(body) {
    requests.push(body.system);
    return { content: replies.shift() };
  } } };
  const handle = attachCall({ send: (raw) => sent.push(JSON.parse(raw)), on() {} }, { client });
  return {
    requests,
    async ask(voicePrompt) {
      await handle(JSON.stringify({ type: 'prompt', voicePrompt, lang: 'hi', last: true }));
      return sent.map((m) => m.token).join('');
    },
  };
}
const text = (t) => [{ type: 'text', text: t }];

test('a guessed Hindi address is retried with store_info', async () => {
  const c = call([
    text('Shop eighty-eight Church Street par hai.'),
    [{ type: 'tool_use', id: 't1', name: 'store_info', input: { topic: 'address' } }],
    text('Shop forty-five Church Street par hai.'),
  ]);
  const said = await c.ask('आपकी दुकान का पता क्या है?');
  assert.match(c.requests[1], /Call store_info now/);
  assert.match(said, /forty-five/);
  assert.doesNotMatch(said, /eighty-eight/);
});

test('a shop fact in the reply is blocked even when the question looked harmless', async () => {
  const guess = text('We are at eighty-eight Church Street.');
  const c = call([guess, guess]);
  const said = await c.ask('Tell me more');
  assert.equal(c.requests.length, 2);
  assert.doesNotMatch(said, /Church Street/);
});

test('the prompt forbids invented store facts and holding items', () => {
  const prompt = buildSystemPrompt({ replyLanguage: 'en-AU' });
  assert.match(prompt, /Never invent the shop address/);
  assert.match(prompt, /cannot hold, reserve/);
  assert.match(prompt, /two separate turns/);
});
