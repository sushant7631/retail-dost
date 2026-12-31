// Zero-spend simulated caller.
//
// Judges can type what a caller would say, in English, Hindi, or Hinglish.
// This file decides which shop tool to run, then calls the same executeTool()
// that a real Twilio Conversation Relay call uses. Prices, stock, and order
// status therefore come from data/store-data.json, not from a made-up answer.
//
// No Twilio number, no phone minutes, and no model call are needed.
// A live Gemini or Anthropic reply is used only when the caller of this
// module asks for it AND a client or API key was explicitly provided.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGLISH, HINDI } from './config.js';
import { chooseReplyLanguage, hasHinglishCues } from './language.js';
import { executeTool, loadStore, defaultStorePath } from './tools.js';
import { TOOLS } from './tools.js';
import { buildSystemPrompt, containsDigit, questionNeedsShopFacts, replyStatesShopFact, shortenForVoice } from './prompt.js';
import { scoreAssistantTurn, traceAssistantTurn, traceGeneration, traceToolCall } from './tracing.js';
import { DEFAULT_GEMINI_MODEL, geminiChosen } from './gemini.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function defaultDemoCallbacksPath() {
  return process.env.DEMO_CALLBACKS_PATH || path.join(ROOT, 'data', 'demo-callbacks.json');
}

const DEVANAGARI_DIGITS = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

function latinDigits(text) {
  return String(text || '').replace(/[०-९]/g, (digit) => DEVANAGARI_DIGITS[digit] || digit);
}

// "hindi" means Devanagari. "hinglish" means Hindi words in Latin letters.
// "english" is everything else. The phone voice still uses hi-IN for both
// Hindi and Hinglish, which is what Conversation Relay does today.
export function detectStyle(text) {
  const value = String(text || '');
  if (/[\u0900-\u097F]/.test(value)) return 'hindi';
  if (hasHinglishCues(value)) return 'hinglish';
  return 'english';
}

function voiceFor(style, text, previous) {
  if (style === 'hindi' || style === 'hinglish') return HINDI;
  return chooseReplyLanguage(text, 'en', previous || ENGLISH);
}

const sessions = new Map();

export function resetSessions() {
  sessions.clear();
}

function getSession(id) {
  const key = String(id || 'default');
  if (!sessions.has(key)) {
    sessions.set(key, { pending: null, draft: null, style: 'english', history: [] });
  }
  return sessions.get(key);
}

function say(style, english, hinglish, hindi) {
  if (style === 'hindi') return hindi;
  if (style === 'hinglish') return hinglish;
  return english;
}

function hasAny(text, words) {
  const lower = text.toLowerCase();
  return words.some((word) => lower.includes(word));
}

const ORDER_WORDS = ['order', 'ऑर्डर', 'आर्डर', 'ऑर्डर'];
const PRICE_WORDS = ['price', 'cost', 'how much', 'kitne', 'kitna', 'kitni', 'keemat', 'daam', 'कीमत', 'कितने', 'कितना', 'दाम', 'price'];
const STOCK_WORDS = ['stock', 'available', 'in stock', 'milega', 'उपलब्ध', 'स्टॉक'];
const CALLBACK_WORDS = ['callback', 'call back', 'call me', 'staff', 'person', 'human', 'वापस कॉल', 'कॉल बैक', 'स्टाफ'];
const PAYMENT_WORDS = ['card', 'payment', 'pay ', 'credit', 'change my order', 'cancel my order', 'कार्ड', 'भुगतान'];
const HOURS_WORDS = ['hour', 'open', 'close', 'timing', 'khul', 'band hoti', 'बंद', 'समय'];
const ADDRESS_WORDS = ['address', 'where are you', 'location', 'पता', 'कहाँ', 'kahan'];
const RETURN_WORDS = ['return', 'refund', 'exchange', 'वापसी', 'रिटर्न'];
const DELIVERY_WORDS = ['deliver', 'shipping', 'डिलीवरी', 'delivery'];

const YES_WORDS = ['yes', 'yeah', 'yep', 'haan', 'han', 'haa', 'save', 'confirm', 'theek', 'thik', 'हाँ', 'हां', 'जी हाँ'];
const NO_WORDS = ['no', 'nope', 'nahi', 'nahin', "don't", 'do not', 'cancel', 'नहीं', 'मत'];

function isYes(text) {
  const trimmed = text.trim().toLowerCase();
  return YES_WORDS.some((word) => trimmed === word || trimmed.startsWith(word + ' ') || trimmed.includes(' ' + word));
}

function isNo(text) {
  const trimmed = text.trim().toLowerCase();
  return NO_WORDS.some((word) => trimmed === word || trimmed.startsWith(word + ' ') || trimmed.includes(word));
}

function digitGroups(text) {
  return latinDigits(text).match(/\d+/g) || [];
}

// Callers sometimes read an order one digit at a time: "1 0 4 2".
function orderDigits(text) {
  const groups = digitGroups(text);
  if (!groups.length) return '';
  if (groups.every((group) => group.length === 1)) return groups.join('');
  if (groups.length === 1) return groups[0];
  // Prefer a 4-digit group if one is present.
  const four = groups.find((group) => group.length === 4);
  return four || groups.join('');
}

function productQuery(text, store) {
  // Drop the Devanagari nukta so "सोफ़ा" matches the alias "सोफा".
  const lower = latinDigits(text).toLowerCase().replace(/\u093C/g, '');
  const aliases = [];
  for (const product of store.products) {
    const names = [product.id, product.name_en, product.name_hi].filter(Boolean);
    for (const name of names) aliases.push({ alias: String(name).toLowerCase(), product });
  }
  // Short shop words customers actually say.
  const extras = [
    ['sofa', 'sofa'], ['सोफा', 'sofa'], ['सोफ़े', 'sofa'],
    ['recliner', 'recliner'], ['रिक्लाइनर', 'recliner'], ['रिलाइनर', 'recliner'], ['कुर्सी', 'recliner'],
    ['सोफे', 'sofa'], ['बेडशीट', 'bedsheet'], ['पलंग', 'bed frame'], ['पंखा', 'ceiling fan'],
    ['dining', 'dining table'], ['dinner table', 'dining table'],
    ['bed frame', 'bed frame'], ['bedsheet', 'bedsheet'], ['bed sheet', 'bedsheet'],
    ['tallboy', 'tallboy'], ['dinner set', 'dinner set'],
    ['pressure cooker', 'pressure cooker'], ['cooker', 'pressure cooker'], ['कुकर', 'pressure cooker'],
    ['ceiling fan', 'ceiling fan'], ['fan', 'ceiling fan'], ['पंखा', 'ceiling fan'],
    ['study desk', 'study desk'], ['desk', 'study desk'],
    ['bed', 'bed'],
  ];
  for (const [alias, query] of extras) aliases.push({ alias, query });

  const hits = [];
  for (const row of aliases) {
    if (row.alias && lower.includes(row.alias)) {
      hits.push({ alias: row.alias, query: row.query || row.product.name_en });
    }
  }
  if (!hits.length) return '';
  hits.sort((a, b) => b.alias.length - a.alias.length);
  // "bed" alone can mean bed frame or bedsheet. Pass "bed" so the tool lists both.
  if (hits[0].alias === 'bed' && !lower.includes('bed frame') && !lower.includes('bedsheet') && !lower.includes('bed sheet')) {
    return 'bed';
  }
  return hits[0].query;
}

function looksLikeShopQuestion(text) {
  return hasAny(text, [...ORDER_WORDS, ...PRICE_WORDS, ...STOCK_WORDS, ...HOURS_WORDS, ...ADDRESS_WORDS, ...RETURN_WORDS, ...DELIVERY_WORDS, 'sofa', 'recliner']);
}

function parseCallbackDetails(text) {
  const digits = latinDigits(text).replace(/[^\d+]/g, ' ').match(/\+?\d[\d\s]{6,}\d/);
  const phone = digits ? digits[0].replace(/\s/g, '') : '';
  let name = '';
  const named = text.match(/(?:name is|i am|i'm|this is|naam|नाम)\s+([A-Za-z\u0900-\u097F]+)/i);
  if (named) name = named[1];
  if (!name) {
    const words = text.replace(/[0-9०-९+]/g, ' ').split(/\s+/).filter(Boolean);
    const skip = new Set(['my', 'name', 'is', 'phone', 'number', 'and', 'the', 'mera', 'naam', 'hai', 'मेरा', 'नाम', 'है', 'please', 'call', 'me', 'back']);
    const candidate = words.find((word) => !skip.has(word.toLowerCase()) && /^[A-Za-z\u0900-\u097F]{2,}$/.test(word));
    if (candidate && phone) name = candidate;
  }
  return { name, phone };
}

function record(session, role, text) {
  session.history.push({ role, text });
  if (session.history.length > 30) session.history.splice(0, session.history.length - 30);
}

function toolCall(name, args, ctx) {
  const result = executeTool(name, args, ctx);
  return { name, args, result };
}

// Judge-facing language code. "style" stays as english/hindi/hinglish for
// older callers; "language" is the short code shown in the Live Tool Trace.
export function languageCode(style) {
  if (style === 'hindi') return 'hi';
  if (style === 'hinglish') return 'hinglish';
  return 'en';
}

function traceNote(tools) {
  if (tools.length) return '';
  return 'No executeTool() call on this turn. The assistant asked for more detail, offered a callback, or refused to guess, so no shop fact was looked up or invented.';
}

function finish(session, style, reply, tools, extra = {}) {
  if (!session.pending && reply.endsWith(callbackOffer(style))) session.pending = 'offer';
  record(session, 'assistant', reply);
  const language = languageCode(style);
  const zeroSpend = extra.mode !== 'live';
  return {
    reply,
    style,
    language,
    // Live Tool Trace for the /demo page. Each entry is one real executeTool()
    // call: its name, the JSON arguments, and the result read from the shop file.
    trace: {
      language,
      style,
      mode: extra.mode || 'simulated',
      zeroSpend,
      source: 'data/store-data.json',
      toolCalls: tools.map((tool, index) => ({
        step: index + 1,
        name: tool.name,
        args: tool.args,
        result: tool.result,
        source: tool.name === 'request_callback' ? 'data/demo-callbacks.json' : 'data/store-data.json',
      })),
      note: traceNote(tools),
    },
    voice: voiceFor(style, reply, style === 'english' ? ENGLISH : HINDI),
    mode: extra.mode || 'simulated',
    zeroSpend: extra.mode !== 'live',
    tools,
    inventedNumbers: false,
    ...extra,
  };
}

function wrapFacts(style, facts) {
  return say(
    style,
    facts,
    facts,
    facts,
  );
}

const HINDI_DIGITS = ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ'];
const HINDI_STATUS = {
  packed: 'पैक हो गया है',
  'out for delivery': 'डिलीवरी के लिए निकल चुका है',
  'in warehouse, being prepared': 'गोदाम में तैयार किया जा रहा है',
  delivered: 'डिलीवर हो चुका है',
  'delayed at supplier': 'सप्लायर के पास देर से है',
};
const HINDI_ITEMS = {
  '3-seater fabric sofa': 'तीन सीटर कपड़े का सोफ़ा',
  'queen bed frame with storage': 'स्टोरेज वाला क्वीन बेड फ़्रेम',
  'oak dining table, 6-seater': 'छह सीटर ओक डाइनिंग टेबल',
  'study desk with bookshelf': 'बुकशेल्फ़ वाली स्टडी डेस्क',
};

// Hindi wording of an order record. Returns null if a field has no Hindi form.
function hindiOrderReply(order) {
  const status = HINDI_STATUS[order.status];
  const item = HINDI_ITEMS[order.item];
  if (!status || !item) return null;
  const digits = String(order.order_no).split('').map((d) => HINDI_DIGITS[Number(d)]).join(' ');
  return `ऑर्डर नंबर, एक-एक अंक करके: ${digits}। आपका ऑर्डर ${status}। सामान: ${item}।`;
}

function callbackOffer(style) {
  return say(
    style,
    ' Would you like a staff callback? Say yes if you want that.',
    ' Kya aap staff callback chahte hain? Haan boliye agar chahiye.',
    ' क्या आप स्टाफ कॉलबैक चाहते हैं? अगर चाहिए तो हाँ कहिए।',
  );
}

async function runLiveModel({ client, text, style, session, toolContext }) {
  const language = voiceFor(style, text);
  const model = geminiChosen()
    ? (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL)
    : (process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5');
  // Trace this live simulator turn when Langfuse keys are set. The zero-spend
  // deterministic path does not call a model, so it is not traced.
  return traceAssistantTurn({
    callSid: toolContext.callSid || 'simulated-demo',
    userText: text,
    language,
    model,
  }, async () => {
    const system = buildSystemPrompt({ replyLanguage: language });
    const convo = session.history
      .filter((turn) => turn.role === 'user' || turn.role === 'assistant')
      .slice(-16)
      .map((turn) => ({ role: turn.role, content: turn.text }));
    // The current user turn is already in history.
    const tools = TOOLS.map((tool) => {
      const fn = tool.function || tool;
      return { name: fn.name, description: fn.description, input_schema: fn.input_schema || fn.parameters };
    });
    const used = [];
    for (let round = 0; round < 3; round += 1) {
      const response = await traceGeneration({
        name: 'llm-call',
        model,
        input: { messages: convo },
      }, () => client.messages.create({
        model,
        max_tokens: 1024,
        system,
        messages: convo,
        tools,
      }));
      const content = response?.content;
      const calls = Array.isArray(content) ? content.filter((block) => block && block.type === 'tool_use' && block.name) : [];
      const spoken = Array.isArray(content)
        ? content.filter((block) => block && block.type === 'text' && block.text).map((block) => block.text).join('')
        : (typeof content === 'string' ? content : '');
      if (calls.length) {
        convo.push({ role: 'assistant', content });
        const results = [];
        for (const call of calls) {
          const args = call.input && typeof call.input === 'object' ? call.input : {};
          const result = traceToolCall(call.name, args, () => executeTool(call.name, args, toolContext));
          used.push({ name: call.name, args, result });
          results.push({ type: 'tool_result', tool_use_id: call.id || `toolu_${call.name}`, content: result });
        }
        convo.push({ role: 'user', content: results });
        continue;
      }
      let reply = shortenForVoice(spoken.trim());
      if ((questionNeedsShopFacts(text) || replyStatesShopFact(reply)) && used.length === 0) {
        reply = 'I need to check the shop records before I say a number. Please tell me the product name, or the full order number.';
      }
      if (containsDigit(reply)) {
        reply = used.length ? used.map((item) => item.result).join(' ') : 'Please tell me the product name, or the full order number, digit by digit.';
      }
      scoreAssistantTurn({
        userText: text,
        reply,
        language,
        toolResults: used.map((item) => item.result),
      });
      return { reply, tools: used };
    }
    const reply = used.map((item) => item.result).join(' ') || 'Sorry, I could not check that. I can arrange a staff callback.';
    scoreAssistantTurn({
      userText: text,
      reply,
      language,
      toolResults: used.map((item) => item.result),
    });
    return { reply, tools: used };
  });
}

export async function simulateTurn(input = {}) {
  const text = String(input.text || '').trim().slice(0, 500);
  const session = getSession(input.sessionId);
  const style = text ? detectStyle(text) : session.style;
  if (text) session.style = style;
  const store = input.store || loadStore(input.storePath || defaultStorePath());
  const toolContext = {
    store,
    callbacksPath: input.callbacksPath || defaultDemoCallbacksPath(),
    callerPhone: input.callerPhone || '',
    callSid: 'simulated-demo',
  };

  if (!text) {
    return finish(session, session.style, say(session.style,
      'Please type what the caller would say.',
      'Caller kya bolega, woh type kijiye.',
      'कॉलर क्या कहेगा, वह लिखिए।'), []);
  }
  record(session, 'user', text);

  const wantsLive = input.useLiveModel === true;
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (wantsLive) {
    if (!apiKey && !input.client) {
      // Do not fall through to a paid call. Stay on the free simulator.
      const simulated = await simulateDeterministic(text, style, session, store, toolContext);
      simulated.liveModel = 'not used: no API key was explicitly provided';
      return simulated;
    }
    const client = input.client || new (await import('@anthropic-ai/sdk')).default({ apiKey });
    try {
      const live = await runLiveModel({ client, text, style, session, toolContext });
      return finish(session, style, live.reply, live.tools, { mode: 'live', zeroSpend: false });
    } catch (error) {
      const simulated = await simulateDeterministic(text, style, session, store, toolContext);
      simulated.liveModel = 'not used: the live model call failed, so the free simulator answered';
      simulated.liveError = String(error.message || error).slice(0, 180);
      return simulated;
    }
  }

  return simulateDeterministic(text, style, session, store, toolContext);
}

async function simulateDeterministic(text, style, session, store, toolContext) {
  const tools = [];

  // The assistant just offered a callback. A plain yes accepts the offer.
  if (session.pending === 'offer') {
    session.pending = null;
    if (isYes(text) && !looksLikeShopQuestion(text)) {
      session.pending = 'details';
      return finish(session, style, say(style,
        'I do not have your name or phone number yet. Please tell me your name.',
        'Mere paas abhi aapka naam ya phone number nahi hai. Apna naam bataiye.',
        'मेरे पास अभी आपका नाम या फ़ोन नंबर नहीं है। अपना नाम बताइए।'), tools);
    }
    if (NO_WORDS.includes(text.trim().toLowerCase().replace(/[.!]$/, ''))) {
      return finish(session, style, say(style,
        'No problem. Is there anything else I can help with?',
        'Koi baat nahi. Aur kuch madad chahiye?',
        'कोई बात नहीं। क्या मैं और किसी चीज़ में मदद कर सकता हूँ?'), tools);
    }
  }

  // Finish a callback that is waiting for details or a yes/no.
  if (session.pending === 'confirm') {
    if (isYes(text) && !looksLikeShopQuestion(text)) {
      const draft = session.draft || {};
      const call = toolCall('request_callback', { name: draft.name, phone: draft.phone, reason: draft.reason || 'staff callback' }, toolContext);
      tools.push(call);
      session.pending = null;
      session.draft = null;
      return finish(session, style, call.result, tools);
    }
    if (isNo(text)) {
      session.pending = null;
      session.draft = null;
      return finish(session, style, say(style,
        'Okay, I did not save a callback.',
        'Theek hai, callback save nahi kiya.',
        'ठीक है, कॉलबैक सेव नहीं किया।'), tools);
    }
    if (!looksLikeShopQuestion(text)) {
      return finish(session, style, say(style,
        'Please say yes to save the callback, or no to cancel it.',
        'Callback save karne ke liye haan boliye, ya cancel ke liye nahi.',
        'कॉलबैक सेव करने के लिए हाँ कहिए, या रद्द करने के लिए नहीं।'), tools);
    }
    // A new shop question cancels the unfinished callback.
    session.pending = null;
    session.draft = null;
  }

  if (session.pending === 'details') {
    if (looksLikeShopQuestion(text) && !digitGroups(text).length && !/name|naam|नाम/i.test(text)) {
      session.pending = null;
    } else {
      const details = parseCallbackDetails(text);
      if (!details.name && session.draft?.name && details.phone) details.name = session.draft.name;
      if (details.name && !details.phone) {
        session.draft = { name: details.name };
        return finish(session, style, say(style,
          `Thank you, ${details.name}. What phone number should we call?`,
          `Shukriya, ${details.name}. Kis phone number par call karein?`,
          `धन्यवाद, ${details.name}। किस फ़ोन नंबर पर कॉल करें?`), tools);
      }
      if (!details.name || !details.phone) {
        return finish(session, style, say(style,
          'Please tell me your name and a phone number for the callback. I will not invent a number.',
          'Callback ke liye apna naam aur phone number bataiye. Main number invent nahi karunga.',
          'कॉलबैक के लिए अपना नाम और फ़ोन नंबर बताइए। मैं नंबर नहीं गढ़ूँगा।'), tools);
      }
      session.draft = { name: details.name, phone: details.phone, reason: 'staff callback' };
      session.pending = 'confirm';
      const spoken = details.phone;
      // Read the number back digit by digit, in words, so the reply has no raw digits.
      const { digitsSpoken } = await import('./speak.js');
      return finish(session, style, say(style,
        `I have the name ${details.name}, and the phone number, one digit at a time: ${digitsSpoken(spoken)}. Should I save this callback? Please say yes or no.`,
        `Naam ${details.name} hai, aur phone number, ek ek digit: ${digitsSpoken(spoken)}. Kya main yeh callback save karun? Haan ya nahi boliye.`,
        `नाम ${details.name} है, और फ़ोन नंबर, एक-एक अंक: ${digitsSpoken(spoken)}। क्या मैं यह कॉलबैक सेव करूँ? हाँ या नहीं कहिए।`), tools);
    }
  }

  if (hasAny(text, PAYMENT_WORDS)) {
    return finish(session, style, say(style,
      'I cannot take a card payment or change an order on this call.',
      'Main is call par card payment nahi le sakta, aur order change nahi kar sakta.',
      'मैं इस कॉल पर कार्ड भुगतान नहीं ले सकता, और ऑर्डर नहीं बदल सकता।') + callbackOffer(style), tools);
  }

  if (hasAny(text, CALLBACK_WORDS)) {
    session.pending = 'details';
    return finish(session, style, say(style,
      'I can arrange a staff callback. Please tell me your name and phone number. I will ask you to confirm before anything is saved.',
      'Main staff callback arrange kar sakta hoon. Apna naam aur phone number bataiye. Save karne se pehle main confirm karunga.',
      'मैं स्टाफ कॉलबैक की व्यवस्था कर सकता हूँ। अपना नाम और फ़ोन नंबर बताइए। सेव करने से पहले मैं पुष्टि करूँगा।'), tools);
  }

  const digits = orderDigits(text);
  const orderTalk = hasAny(text, ORDER_WORDS) || (digits.length > 0 && !productQuery(text, store));
  if (orderTalk && (hasAny(text, ORDER_WORDS) || digits.length > 0)) {
    if (!digits) {
      return finish(session, style, say(style,
        'Please tell me the full order number, digit by digit. I will not guess it.',
        'Poora order number, ek ek digit karke bataiye. Main guess nahi karunga.',
        'पूरा ऑर्डर नंबर, एक-एक अंक करके बताइए। मैं अनुमान नहीं लगाऊँगा।'), tools);
    }
    if (digits.length < 4) {
      return finish(session, style, say(style,
        'That order number is not complete. Please confirm the full order number, digit by digit. I will not guess a nearby order.',
        'Yeh order number poora nahi hai. Poora order number bataiye. Main missing digits guess nahi karunga.',
        'यह ऑर्डर नंबर पूरा नहीं है। पूरा ऑर्डर नंबर, एक-एक अंक करके बताइए। मैं पास वाला ऑर्डर नहीं गढ़ूँगा।'), tools);
    }
    const call = toolCall('order_status', { order_no: digits }, toolContext);
    tools.push(call);
    if (style === 'hindi') {
      const order = store.orders.find((row) => String(row.order_no) === digits);
      const hindi = order ? hindiOrderReply(order) : null;
      if (hindi) {
        // Add the delivery line exactly as the shop tool wrote it (already in words).
        const delivery = (call.result.match(/Delivery: .*$/) || [''])[0];
        return finish(session, style, delivery ? hindi + ' ' + delivery : hindi, tools);
      }
    }
    let reply = call.result;
    if (/No order matched/i.test(call.result)) reply += callbackOffer(style);
    return finish(session, style, wrapFacts(style, reply), tools);
  }

  const query = productQuery(text, store);
  const wantsPrice = hasAny(text, PRICE_WORDS);
  const wantsStock = hasAny(text, STOCK_WORDS);

  // "Can I return a sofa?" asks about the returns policy, not the sofa price.
  const policyQuestion = hasAny(text, RETURN_WORDS)
    || (!wantsPrice && !wantsStock && (hasAny(text, DELIVERY_WORDS) || hasAny(text, HOURS_WORDS)));
  if (policyQuestion && !hasAny(text, ORDER_WORDS)) {
    const topic = hasAny(text, RETURN_WORDS) ? 'returns' : hasAny(text, DELIVERY_WORDS) ? 'delivery' : 'hours';
    const call = toolCall('store_info', { topic }, toolContext);
    tools.push(call);
    return finish(session, style, call.result, tools);
  }

  if (query) {
    if (wantsPrice && !wantsStock) {
      const call = toolCall('get_price', { query }, toolContext);
      tools.push(call);
      let reply = call.result;
      if (/No product matched/i.test(reply)) reply += callbackOffer(style);
      return finish(session, style, reply, tools);
    }
    if (wantsStock && !wantsPrice) {
      const call = toolCall('check_stock', { query }, toolContext);
      tools.push(call);
      let reply = call.result;
      if (/Out of stock/i.test(reply) || /No product matched/i.test(reply)) reply += callbackOffer(style);
      return finish(session, style, reply, tools);
    }
    const price = toolCall('get_price', { query }, toolContext);
    const stock = toolCall('check_stock', { query }, toolContext);
    tools.push(price, stock);
    let reply = `${price.result} ${stock.result}`;
    if (/Out of stock/i.test(stock.result) || /No product matched/i.test(price.result)) reply += callbackOffer(style);
    return finish(session, style, reply, tools);
  }

  if (hasAny(text, HOURS_WORDS) || hasAny(text, ADDRESS_WORDS) || hasAny(text, RETURN_WORDS) || hasAny(text, DELIVERY_WORDS)) {
    let topic = 'all';
    if (hasAny(text, HOURS_WORDS)) topic = 'hours';
    else if (hasAny(text, ADDRESS_WORDS)) topic = 'address';
    else if (hasAny(text, RETURN_WORDS)) topic = 'returns';
    else if (hasAny(text, DELIVERY_WORDS)) topic = 'delivery';
    const call = toolCall('store_info', { topic }, toolContext);
    tools.push(call);
    return finish(session, style, call.result, tools);
  }

  if (hasAny(text, ["sell", "have you", "do you have", "washing", "fridge", "बेच"])) {
    return finish(session, style, say(style,
      "No product matched that name in the shop file. I will not invent a price or stock count.",
      "Shop file mein us naam ka product nahi mila. Main price ya stock invent nahi karunga.",
      "दुकान की फ़ाइल में उस नाम का उत्पाद नहीं मिला। मैं कीमत या स्टॉक नहीं गढ़ूँगा।") + callbackOffer(style), tools);
  }

  if (/^(hi|hello|hey|namaste|नमस्ते)\b/i.test(text.trim())) {
    return finish(session, style, say(style,
      'Hello from Dost Home Living. Ask about stock, price, an order, or the shop.',
      'Namaste! Dost Home Living. Stock, price, order, ya shop ke baare mein poochiye.',
      'नमस्ते! Dost Home Living. स्टॉक, कीमत, ऑर्डर, या दुकान के बारे में पूछिए।'), tools);
  }

  // Unknown request: do not invent a product or a number.
  return finish(session, style, say(style,
    'I am not sure I understood that, and I will not guess a price or an order.',
    'Mujhe yeh samajh nahi aaya, aur main price ya order guess nahi karunga.',
    'मुझे यह समझ नहीं आया, और मैं कीमत या ऑर्डर का अनुमान नहीं लगाऊँगा।') + callbackOffer(style), tools);
}

// One-click judge presets on /demo. Each preset starts a fresh simulated call.
// turns are played in order, so the callback preset shows the confirmation step.
// The shop file has no "Jaipur cotton runner", so the English stock and price
// preset uses a product that is in data/store-data.json.
export const JUDGE_PRESETS = [
  {
    id: 'en-stock-price',
    label: '1 · English · stock & price',
    description: 'English stock and price check. Calls get_price and check_stock.',
    turns: ['Do you have the cotton bedsheet set, queen in stock and how much is it?'],
  },
  {
    id: 'hi-order-1042',
    label: '2 · Hindi · order 1042',
    description: 'Hindi order status. The full order number is read back digit by digit.',
    turns: ['ऑर्डर 1042 का स्टेटस क्या है?'],
  },
  {
    id: 'hinglish-partial-104',
    label: '3 · Hinglish · partial order 104',
    description: 'Hinglish partial order number. Refused, not guessed, and no order tool is called.',
    turns: ['order 104 kahan hai?'],
  },
  {
    id: 'callback-confirm',
    label: '4 · Out of stock → staff callback',
    description: 'Out-of-stock item, then a staff callback that is saved only after an explicit yes.',
    turns: [
      'Is the recliner armchair in stock?',
      'yes',
      'My name is Priya, phone 0400 000 000',
      'yes',
    ],
  },
];

export const DEMO_PROMPTS = [
  { id: 'en-recliner', style: 'english', text: 'Is the recliner armchair in stock, and what does it cost?' },
  { id: 'hinglish-sofa', style: 'hinglish', text: 'sofa kitne ka hai?' },
  { id: 'hi-order', style: 'hindi', text: 'ऑर्डर 1042 का स्टेटस क्या है?' },
  { id: 'en-hours', style: 'english', text: 'What are your opening hours?' },
  { id: 'partial-order', style: 'english', text: 'Where is order 104?' },
  { id: 'unknown', style: 'english', text: 'Do you sell a washing machine?' },
  { id: 'payment', style: 'english', text: 'Can I pay by card and change my order?' },
];

export function demoCallbacksExist() {
  return fs.existsSync(defaultDemoCallbacksPath());
}
