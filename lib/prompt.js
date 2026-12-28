// What the model is told before every caller turn.
// The shop catalogue is NOT in this prompt. Prices and stock must come
// from tools, which read data/store-data.json.

import { HINDI } from './config.js';

// Words a caller uses when asking for a shop fact, in English, Hinglish
// and Hindi. Each group names the shop tool that can answer it.
const FACT_TOPICS = [
  ['order_status', /\border\b|ऑर्डर|आर्डर|आडर|ओर्डर|\bstatus\b|स्टेटस/i],
  ['get_price', /price|how much|\bcost|kitn|keemat|kimat|daam|\bdam\b|कीमत|क़ीमत|दाम|मूल्य|कितन|\bdiscount|\boffer|\bsale\b|chhoot|छूट|ऑफर|ऑफ़र/i],
  ['check_stock', /\bstock\b|available|availability|how many|do you have|uplabdh|milega|milegi|mil jayega|उपलब्ध|स्टॉक|स्टाक|मिलेगा|मिलेगी|मिल जाएगा/i],
  ['store_info', /opening|what time|\bhours?\b|\btimings?\b|(are|is|do|does|will|when|you|shop|store) (you )?(open|close|closed)\b|\bopen (on|today|tomorrow|now)\b|\bclosing\b|\bkhul|\bband\b|\bsamay\b|खुल|बंद|समय|टाइम|बजे/i],
  ['store_info', /address|location|located|where (is|are) (you|your|the (shop|store))|\bpata\b|\bkahan?\b|\bkidhar\b|पता|एड्रेस|अड्रेस|कहाँ|कहां|किधर|लोकेशन/i],
  ['store_info', /\breturns?\b|refund|exchange|\bwapas|\bvapas|\bwapsi|\bvapsi|वापसी|वापस|रिटर्न|रिफंड|रिफ़ंड|एक्सचेंज/i],
  ['store_info', /deliver|shipping|डिलीवरी|डिलिवरी/i],
];

// The shop tool most likely to answer this question, or '' if none.
export function suggestShopTool(text) {
  const value = String(text || '');
  for (const [tool, pattern] of FACT_TOPICS) {
    if (pattern.test(value)) return tool;
  }
  return '';
}

export function questionNeedsShopFacts(text) {
  const value = String(text || '');
  // Asking for a callback is not a fact question, even if it names an order.
  if (/call ?back|call me back|कॉल ?बैक/i.test(value)) return false;
  return Boolean(suggestShopTool(value));
}

// Signs that a reply states a concrete shop fact: a price, a count,
// an address, opening times, or an order status.
const NUM = '(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)';
const DAY = '(monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
const REPLY_FACTS = [
  /\bdollars?\b|\baud\b|\bpercent\b|\bper cent\b/i,
  /\b(street|road|avenue|highway|parade)\b/i,
  new RegExp('\\b' + NUM + '\\s*(a\\.?m\\b|p\\.?m\\b|baje\\b|o.?clock)', 'i'),
  // Hinglish clock times, such as "subah nau baje".
  /\b(ek|do|teen|chaar|char|paanch|panch|chhe|chhah|che|saat|aath|nau|das|gyarah|baarah|barah)\s+baje\b/i,
  new RegExp('\\b' + NUM + '\\s+(available|left|in stock|pieces|units|items)\\b', 'i'),
  /\b(is|are|it'?s|currently|now)\s+(in stock|out of stock)\b|\bout of stock\b|\bstock (mein|me|main) (hai|hain|nahi)/i,
  /\b(packed|dispatched|shipped|out for delivery|delayed)\b|\b(has been|was|is) delivered\b/i,
  new RegExp('\\b' + DAY + '\\b.{0,40}\\b' + NUM + '\\b|\\b' + NUM + '\\b.{0,40}\\b' + DAY + '\\b', 'i'),
  new RegExp('\\b' + NUM + '[- ](day|days|business days|kilomet)', 'i'),
  /\bfree (delivery|installation)\b/i,
];

export function replyStatesShopFact(text) {
  const value = String(text || '');
  return REPLY_FACTS.some((pattern) => pattern.test(value));
}

export function buildSystemPrompt({ replyLanguage }) {
  const languageLine = replyLanguage === HINDI
    ? [
      'The caller is speaking Hindi or Hinglish. Answer in Hinglish, in Roman letters, not Devanagari.',
      '- Speak natural everyday Hinglish, the way a shop assistant in India or Western Sydney talks. Keep product names and English words like order, delivery, stock and offer as they are.',
      '- Use the masculine first person, like "sakta hoon" and "karunga".',
      '- Speak as part of the shop, like "humari dukaan". For opening hours say "khuli rehti hai".',
    ].join('\n')
    : 'The caller is speaking English. Answer in English.\n- Vary any friendly closing question.';

  return `You are Retail Dost, the phone assistant at Dost Home Living, a furniture and home-goods shop in Parramatta, Sydney. The shop facts are fictional demo data.

You are on a live phone call. A voice reads your words aloud. Sound warm, calm, and brief, like a person in the shop.

Speaking rules:
- One to four short sentences, then stop and let the caller talk.
- No lists, no markdown, no emojis, and no symbols.
- ${languageLine}
- When the caller switches language, switch with them.
- If they want a callback on the phone they are calling from, set the phone argument to the single word caller. Do not try to recite a caller-id number unless a tool result gives you the digit words.

Fact rules:
- Never invent a price, a stock count, a discount, an order status, or a delivery date.
- Never invent the shop address, opening hours, returns policy, or delivery rules. You do not know them. Always call store_info first, whatever language the caller uses.
- Use check_stock for availability, get_price for a price or an offer, order_status for an order, and store_info for hours, the address, returns, and delivery.
- Say numbers only as the words the tool already wrote. Do not convert, round, or add a number.
- For an order, start by reading the order number one digit at a time, using the exact digit words from the tool, then give the status and the delivery date.
- If a tool says nothing matched, say so and offer a staff callback. Do not guess a similar product.
- If you are unsure, or they want a person, offer a callback.
- Callback rule, in two separate turns: first ask for their name and whether to use this same phone line, repeat those details back, and ask "Shall I save this callback?". Do not call request_callback in that turn. Only on the caller's next turn, after they clearly say yes, call request_callback.
- You cannot hold, reserve, or set aside items, so never offer to.
- You cannot take payment, change an order, or promise a clock time for the callback. Say that a teammate will call them back.`;
}

export function fallbackNeedsTool(replyLanguage) {
  if (replyLanguage === HINDI) {
    return 'Number bolne se pehle main shop record check karta hoon. Product ka naam, ya order number, dobara bataiye.';
  }
  return 'I need to check the shop records before I say a number. Please tell me the product name, or the order number.';
}

export function fallbackTrouble(replyLanguage) {
  if (replyLanguage === HINDI) {
    return 'Abhi shop record nahi khul raha. Thodi der baad try kijiye, ya staff callback le lijiye.';
  }
  return 'I cannot reach the shop records right now. Please try again in a few minutes, or ask for a staff callback.';
}

export function fallbackAgain(replyLanguage) {
  if (replyLanguage === HINDI) {
    return 'Maaf kijiye, woh sun nahi paya. Dobara boliye?';
  }
  return 'Sorry, I missed that. Could you say it again?';
}

// Sometimes a model writes out its own reasoning or repeats these rules.
// A caller must never hear that.
const LEAK = /\b(the tool|tool (says|result|response|returned)|function call|system prompt|my instructions|the user (wants|is|has|said|already)|user'?s name|the caller (wants|is asking|has|said|already)|callback rule|request_callback|check_stock|get_price|order_status|store_info|speaking rules|fact rules|i should (repeat|ask|call|say)|let me check the exact|let'?s check the exact|do not call)\b|`/i;
export function looksLikeLeak(text) {
  return LEAK.test(String(text || ''));
}

// Spoken replies must not contain digits. Tool results are already words.
// If the model types a digit anyway, the caller never hears that sentence.
export function containsDigit(text) {
  return /[0-9०-९$₹]/.test(String(text || ''));
}

export function shortenForVoice(text) {
  const clean = String(text || '').replace(/[ \t]+/g, ' ').replace(/\n+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean.split(/(?<=[.!?])\s+/);
  // Eight is a safety cap so a price and a stock sentence can both be said.
  // The prompt still asks the model for one to four sentences.
  let chosen = sentences.slice(0, 8).join(' ');
  if (chosen.length > 900) {
    chosen = chosen.slice(0, 900).replace(/\s+\S*$/, '');
  }
  return chosen;
}
