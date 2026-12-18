// What the model is told before every caller turn.
// The shop catalogue is NOT in this prompt. Prices and stock must come
// from tools, which read data/store-data.json.

import { HINDI } from './config.js';

export function questionNeedsShopFacts(text) {
  return /(price|how much|cost|kitn|keemat|daam|kimat|\bstock\b|available|\border\b|delivery|deliver|opening|what time|\bhours\b|address|\breturn\b|refund|exchange|कीमत|दाम|स्टॉक|ऑर्डर|डिलीवरी|कितने|कितना)/i
    .test(String(text || ''));
}

export function buildSystemPrompt({ replyLanguage }) {
  const languageLine = replyLanguage === HINDI
    ? 'The caller is speaking Hindi or Hinglish. Answer in Hinglish, in Roman letters, not Devanagari.'
    : 'The caller is speaking English. Answer in English.';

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
- Use check_stock for availability, get_price for a price or an offer, order_status for an order, and store_info for hours, the address, returns, and delivery.
- Say numbers only as the words the tool already wrote. Do not convert, round, or add a number.
- For an order, start by reading the order number one digit at a time, using the exact digit words from the tool, then give the status and the delivery date.
- If a tool says nothing matched, say so and offer a staff callback. Do not guess a similar product.
- If you are unsure, or they want a person, offer a callback. Ask for their name and phone number, repeat both, and call request_callback only after they agree.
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
