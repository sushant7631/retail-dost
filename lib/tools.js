// Shop tools. Every number the caller hears starts here, in the JSON file.
// The model chooses which tool to call. This file does the lookup.
// lib/session.js sends these to Anthropic as name, description, and input_schema.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aud, digitsSpoken, dot, numberToWords, speakAddress, speakName, speakProse } from './speak.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'check_stock',
      description: 'Check how many of a Dost Home Living product are in stock. Pass the product name, not the whole sentence the caller said.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Product name, for example sofa or pressure cooker.',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_price',
      description: 'Get the current price and any offer for a Dost Home Living product. Pass the product name, not the whole sentence.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Product name, for example sofa or pressure cooker.',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'order_status',
      description: 'Look up one order. Pass the digits of the order number the caller gave.',
      parameters: {
        type: 'object',
        properties: {
          order_no: {
            type: 'string',
            description: 'Order number, digits only.',
          },
        },
        required: ['order_no'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'store_info',
      description: 'Hours, address, returns policy, or delivery rules for Dost Home Living.',
      parameters: {
        type: 'object',
        properties: {
          topic: {
            type: 'string',
            description: 'One of hours, address, returns, delivery, or all.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'request_callback',
      description: 'Save a staff callback after the caller has agreed. Do not invent a phone number.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'The caller\'s name.' },
          phone: {
            type: 'string',
            description: 'Digits of the callback number, or the word caller if they want this same phone line.',
          },
          reason: { type: 'string', description: 'Short reason, such as recliner restock.' },
        },
        required: ['name'],
      },
    },
  },
];

export function defaultStorePath() {
  return process.env.STORE_DATA_PATH || path.join(ROOT, 'data', 'store-data.json');
}

export function defaultCallbacksPath() {
  return process.env.CALLBACKS_PATH || path.join(ROOT, 'data', 'callbacks.json');
}

export function loadStore(storePath = defaultStorePath()) {
  const raw = fs.readFileSync(storePath, 'utf8');
  const data = JSON.parse(raw);
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.orders) || !data.store) {
    throw new Error('Shop file is missing products, orders, or store.');
  }
  return data;
}

// Hindi product words a caller may say, mapped to the English catalogue name.
// Speech recognition often writes Hindi in Devanagari, so the shop tools
// accept these as well as the English names.
const HINDI_PRODUCT_WORDS = [
  [/सोफ|कोच/, 'sofa'],
  [/रिक्लाइनर|रिलाइनर|रीक्लाइनर|रिक्लाईनर|आरामकुर्सी/, 'recliner armchair'],
  [/डाइनिंग|खाने की मेज/, 'dining table'],
  [/बेड ?शीट|चादर/, 'bedsheet'],
  [/बेड ?फ्रेम|पलंग/, 'bed frame'],
  [/टॉलबॉय|दराज़|दराज/, 'tallboy'],
  [/डिनर ?सेट|बर्तन/, 'dinner set'],
  [/प्रेशर ?कुकर|कुकर/, 'pressure cooker'],
  [/सीलिंग ?फैन|पंखा|पंखे/, 'ceiling fan'],
  [/स्टडी ?डेस्क|डेस्क/, 'study desk'],
];

function normalise(value) {
  return String(value || '')
    .toLowerCase()
    // Drop the Devanagari nukta so "सोफ़ा" and "सोफा" are the same word.
    .replace(/\u093C/g, '')
    .replace(/[^a-z0-9\u0900-\u097F]+/g, ' ')
    .trim();
}

// Turn Devanagari digits into 0-9, so order "१०४२" is read as 1042.
function latinDigits(value) {
  return String(value || '').replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - 0x0966));
}

// If the query is in Devanagari, add the English product name it refers to.
function withEnglishAlias(query) {
  if (!/[\u0900-\u097F]/.test(query)) return query;
  for (const [pattern, english] of HINDI_PRODUCT_WORDS) {
    if (pattern.test(query)) return english;
  }
  return query;
}

function scoreProduct(product, query) {
  const id = normalise(product.id).replace(/\s/g, '');
  const compactQuery = query.replace(/\s/g, '');
  if (id && id === compactQuery) return 100;

  const names = [product.name_en, product.name_hi].map(normalise).filter(Boolean);
  for (const name of names) {
    if (name === query) return 95;
  }
  for (const name of names) {
    if (name.includes(query) || (name.length >= 4 && query.includes(name))) return 80;
  }

  const tokens = query.split(' ').filter((word) => word.length >= 4);
  if (!tokens.length) return 0;
  const blob = names.join(' ');
  const hits = tokens.filter((word) => blob.includes(word)).length;
  if (hits / tokens.length >= 0.6) return 60;
  return 0;
}

export function findProducts(products, query) {
  const cleaned = withEnglishAlias(normalise(query)).slice(0, 200);
  if (!cleaned) return [];
  const ranked = products
    .map((product) => ({ product, score: scoreProduct(product, cleaned) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!ranked.length) return [];
  if (ranked[0].score >= 90) {
    return ranked.filter((row) => row.score === ranked[0].score).map((row) => row.product);
  }
  const best = ranked[0].score;
  return ranked.filter((row) => best - row.score <= 10).map((row) => row.product);
}

function productTitle(product) {
  const english = speakName(product.name_en);
  const hindi = speakName(product.name_hi || '');
  if (hindi && normalise(hindi) !== normalise(english)) {
    return `${english}, also called ${hindi}`;
  }
  return english;
}

function speakInteger(value) {
  return numberToWords(Math.trunc(Number(value)));
}

function stockSentence(stock) {
  const count = Number(stock);
  if (!Number.isFinite(count) || count <= 0) return 'Out of stock. Zero available.';
  return `${cap(speakInteger(count))} available.`;
}

function offerSentence(offer) {
  if (!offer) return '';
  return dot(`Offer: ${speakProse(offer)}`);
}

function noProduct(query) {
  const label = normalise(query) ? 'that name' : 'a blank name';
  return `No product matched ${label}.`;
}

function manyProducts(matches, mode) {
  const lines = matches.map((product) => {
    const name = speakName(product.name_en);
    if (mode === 'price') {
      return `${name}, the price is ${aud(product.price_aud)}.`;
    }
    return `${name}, ${stockSentence(product.stock).replace(/\.$/, '').toLowerCase()}.`;
  });
  const countWord = speakInteger(matches.length);
  return dot(`${cap(countWord)} products matched. ${lines.join(' ')} Which one do you mean?`);
}

function cap(text) {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function checkStock(store, args) {
  const matches = findProducts(store.products, args.query);
  if (matches.length === 0) return noProduct(args.query);
  if (matches.length > 1) return manyProducts(matches, 'stock');
  const product = matches[0];
  return [dot(`Product: ${productTitle(product)}`), stockSentence(product.stock), offerSentence(product.offer)]
    .filter(Boolean)
    .join(' ');
}

function getPrice(store, args) {
  const matches = findProducts(store.products, args.query);
  if (matches.length === 0) return noProduct(args.query);
  if (matches.length > 1) return manyProducts(matches, 'price');
  const product = matches[0];
  const lines = [
    dot(`Product: ${productTitle(product)}`),
    dot(`The price is ${aud(product.price_aud)}`),
  ];
  if (Number(product.was_aud) && Number(product.was_aud) !== Number(product.price_aud)) {
    lines.push(dot(`The earlier price was ${aud(product.was_aud)}`));
  }
  const offer = offerSentence(product.offer);
  if (offer) lines.push(offer);
  return lines.join(' ');
}

function orderStatus(store, args) {
  const digits = latinDigits(args.order_no).replace(/\D/g, '');
  if (!digits) return 'No order number was provided.';
  const order = store.orders.find((row) => String(row.order_no) === digits);
  if (!order) return 'No order matched that number.';
  const lines = [
    `Order number, one digit at a time: ${digitsSpoken(order.order_no)}.`,
    dot(`Status: ${order.status}`),
    dot(`Item: ${speakName(order.item)}`),
  ];
  const when = speakProse(order.delivery_date || '');
  const window = String(order.window || '').replace(/\bSMS\b/g, 'text');
    if (when && window) {
      const windowSpeech = speakProse(window);
      if (/am|pm/i.test(order.window)) {
        // The shop file already says "9am to 1pm". Do not add "between"
        // in front of that, or the caller hears "between nine am to one pm".
        lines.push(`Delivery: ${when}, ${windowSpeech}.`);
      } else {
        lines.push(`Delivery: ${when}. Note: ${dot(windowSpeech)}`);
      }
  } else if (when) {
    lines.push(dot(`Delivery: ${when}`));
  }
  return lines.join(' ');
}

function topicOf(value) {
  const topic = normalise(value);
  if (!topic || topic === 'all' || topic === 'about') return 'all';
  if (/(hour|open|close|time)/.test(topic)) return 'hours';
  if (/(address|where|location)/.test(topic)) return 'address';
  if (/(return|refund|exchange)/.test(topic)) return 'returns';
  if (/(deliver|shipping)/.test(topic)) return 'delivery';
  return 'all';
}

function storeInfo(store, args) {
  const shop = store.store;
  const name = dot(`${shop.name} is in ${shop.city}`);
  const hours = dot(`Hours: ${speakProse(shop.hours)}`);
  const address = dot(`Address: ${speakAddress(shop.address)}`);
  const returns = dot(`Returns: ${speakProse(shop.returns_policy)}`);
  const delivery = dot(`Delivery: ${speakProse(shop.delivery_info)}`);
  const topic = topicOf(args.topic);
  if (topic === 'hours') return `${name} ${hours}`;
  if (topic === 'address') return `${name} ${address}`;
  if (topic === 'returns') return returns;
  if (topic === 'delivery') return delivery;
  return `${name} ${hours} ${address} ${returns} ${delivery}`;
}

function cleanPhone(value) {
  const raw = String(value || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return '';
  return raw.startsWith('+') ? `+${digits}` : digits;
}

function wantsCallerPhone(value) {
  return /^(caller|this|same|current|this number|same number)$/i.test(String(value || '').trim());
}

function requestCallback(args, ctx) {
  const name = String(args.name || '').trim().slice(0, 80);
  if (name.length < 2) return 'A name is needed before a callback can be saved.';

  let phone = cleanPhone(args.phone);
  if (!phone && (wantsCallerPhone(args.phone) || !String(args.phone || '').trim())) {
    phone = cleanPhone(ctx.callerPhone);
  }
  if (!phone) return 'A phone number is needed before a callback can be saved.';

  const entry = {
    at: new Date().toISOString(),
    name,
    phone,
    reason: String(args.reason || '').trim().slice(0, 300),
    callSid: ctx.callSid || '',
    callerPhone: cleanPhone(ctx.callerPhone) || '',
  };

  const file = ctx.callbacksPath || defaultCallbacksPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let list = [];
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  list.push(entry);
  fs.writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`);

  const spokenPhone = digitsSpoken(phone);
  // The file keeps the real name, phone, and reason for shop staff.
  // The sentence we hand back has no digits, so the voice guard can say it.
  const spokenName = /[0-9]/.test(name) ? 'the caller' : name;
  const reason = entry.reason && !/[0-9]/.test(entry.reason) ? ` Reason: ${entry.reason}.` : '';
  return `Callback saved for ${spokenName}. The phone number, one digit at a time, is ${spokenPhone}.${reason} A teammate at the shop will call them back.`;
}

export function executeTool(name, args = {}, ctx = {}) {
  try {
    const store = ctx.store || loadStore(ctx.storePath || defaultStorePath());
    if (name === 'check_stock') return checkStock(store, args);
    if (name === 'get_price') return getPrice(store, args);
    if (name === 'order_status') return orderStatus(store, args);
    if (name === 'store_info') return storeInfo(store, args);
    if (name === 'request_callback') return requestCallback(args, ctx);
    return 'That action is not available.';
  } catch (error) {
    console.error(`[Retail Dost] Tool ${name} failed:`, error.message);
    return 'The shop file could not be read. Offer a staff callback.';
  }
}
