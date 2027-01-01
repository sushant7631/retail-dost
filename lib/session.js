// One phone call.
//
// The shape of this file follows Twilio's sample function stream_response
// (vendor/twilio-conversation-relay-starter/index.js):
//   setup  -> remember the call
//   prompt -> ask the model, run tools, send text tokens
//   interrupt -> forget the unspoken reply
//
// Difference from the sample: the sample streams model tokens straight to
// the caller. Retail Dost waits for the full reply first. That way a tool
// can fill in the real price, and a reply that still contains a digit is
// thrown away before anyone hears it.
//
// The model is Anthropic's Messages API (client.messages.create) with the
// five shop tools. Claude Haiku 5.5 rejects temperature, so it is omitted.
// Thinking tokens count toward max_tokens, so the cap is larger than the
// short sentence we actually speak. shortenForVoice still trims the reply.

import { ENGLISH, HINDI } from './config.js';
import { polishHinglish } from './hinglish.js';
import { chooseReplyLanguage, hasHinglishCues } from './language.js';
import {
  buildSystemPrompt,
  containsDigit,
  fallbackAgain,
  fallbackNeedsTool,
  fallbackTrouble,
  looksLikeLeak,
  questionNeedsShopFacts,
  replyStatesShopFact,
  suggestShopTool,
  shortenForVoice,
} from './prompt.js';
import { TOOLS, executeTool } from './tools.js';
import { scoreAssistantTurn, traceAssistantTurn, traceGeneration, traceToolCall } from './tracing.js';

const MODEL = 'claude-haiku-5-5';
const MAX_TOOL_ROUNDS = 3;
const MAX_TOKENS = 1024;
const DEFAULT_MAX_CALL_SECONDS = 180;

// Twilio's <Dial> supports timeLimit, but <Connect>, which Conversation Relay
// uses, only supports action and method. Enforce the limit on each session.
export function maxCallSeconds(value = process.env.MAX_CALL_SECONDS) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return DEFAULT_MAX_CALL_SECONDS;
  }
  const text = String(value).trim();
  const seconds = Number(text);
  // Accept whole seconds up to Twilio's four-hour maximum call duration.
  // Zero, negative, malformed or excessive values must not disable the cap.
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 14400) {
    return DEFAULT_MAX_CALL_SECONDS;
  }
  return seconds;
}

function asText(raw) {
  if (typeof raw === 'string') return raw;
  if (raw == null) return '';
  return raw.toString();
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return 'unknown number';
  return `a number ending ${digits.slice(-3)}`;
}

function anthropicTools(tools) {
  return tools.map((tool) => {
    const fn = tool.function || tool;
    return {
      name: fn.name,
      description: fn.description,
      input_schema: fn.input_schema || fn.parameters,
    };
  });
}

function toolInput(input) {
  if (input && typeof input === 'object' && !Array.isArray(input)) return input;
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

function textFromBlocks(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block && block.type === 'text' && block.text)
    .map((block) => block.text)
    .join('');
}

function toolUses(content) {
  if (!Array.isArray(content)) return [];
  return content.filter((block) => block && block.type === 'tool_use' && block.name);
}

function priorMessages(messages) {
  const convo = messages.slice(-20).map((message) => ({
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: message.content,
  }));
  while (convo.length && convo[0].role !== 'user') convo.shift();
  return convo;
}

// Split a finished reply into sentences, keeping the spaces so the pieces
// join back into exactly the same text.
export function splitSentences(text) {
  const parts = String(text).match(/[^.!?।]*[.!?।]+\s*|[^.!?।]+$/g);
  return parts && parts.join('') === String(text) ? parts : [String(text)];
}

function sendTokens(ws, text, language, cancelled) {
  // One Conversation Relay text message per sentence.
  const parts = splitSentences(text);
  let langSent = false;
  const send = (token, last) => {
    if (cancelled()) return;
    const message = { type: 'text', token, last };
    if (!langSent && language) {
      message.lang = language;
      langSent = true;
    }
    ws.send(JSON.stringify(message));
  };
  for (const part of parts) send(part, false);
  send('', true);
}

async function produceReply({
  ws,
  client,
  model,
  messages,
  userText,
  language,
  toolContext,
  cancelled,
  callSid,
}) {
  // Tracing is optional. If Langfuse is off or fails, this still runs the turn.
  return traceAssistantTurn({ callSid, userText, language, model }, async () => {
    let full = '';
    const toolResults = [];
    try {
      if (!client) {
        console.error(process.env.LLM_PROVIDER === 'gemini'
          ? `[${callSid}] No Gemini client. Set GEMINI_API_KEY.`
          : `[${callSid}] No Anthropic client. Set ANTHROPIC_API_KEY.`);
        full = fallbackTrouble(language);
      } else {
        full = await runModel({
          client,
          model,
          messages,
          userText,
          language,
          toolContext,
          cancelled,
          callSid,
          collectedTools: toolResults,
        });
      }
    } catch (error) {
      console.error(`[${callSid}] Model error:`, error.message);
      full = fallbackTrouble(language);
    }

    if (cancelled()) return '';
    full = shortenForVoice(full);
    if (!full) full = fallbackAgain(language);
    if (containsDigit(full)) {
      console.error(`[${callSid}] Blocked a reply that contained a digit.`);
      full = fallbackNeedsTool(language);
    }
    // Make Hinglish clock times and the assistant's own verbs consistent.
    if (language === HINDI) full = polishHinglish(full);
    // Scores are optional. A score failure must not change the spoken reply.
    scoreAssistantTurn({ userText, reply: full, language, toolResults });
    sendTokens(ws, full, language, cancelled);
    return full;
  });
}

async function runModel({ client, model, messages, userText, language, toolContext, cancelled, callSid, collectedTools }) {
  // Say plainly which language this reply needs, so a switch mid-call is followed.
  const baseSystem = buildSystemPrompt({ replyLanguage: language })
    + '\n- This reply must be in ' + (language === HINDI ? 'Hinglish' : 'English') + ', even if earlier replies were in another language.';
  let system = baseSystem;
  let retried = false;
  let usedFactTool = false;
  const convo = priorMessages(messages);
  const toolResults = [];
  const tools = anthropicTools(TOOLS);

  // If the model fails after a shop tool already answered, still tell the
  // caller that real answer instead of saying the records are unavailable.
  const askModel = async (request) => {
    try {
      return await traceGeneration({
        name: 'llm-call',
        model: request.model,
        input: { messages: request.messages },
      }, () => client.messages.create(request));
    } catch (error) {
      const usable = toolResults.filter((r) => !r.startsWith('Not saved yet'));
      if (!usable.length) throw error;
      console.error(`[${callSid}] Model error after a shop lookup: ${error.message}`);
      const facts = usable.join(' ').replace(/The phone number, one digit at a time, is [^.]*\./, '');
      const lead = language === HINDI ? 'Shop record mein yeh hai: ' : '';
      return { content: [{ type: 'text', text: lead + facts }] };
    }
  };

  // A retry gets one extra round, so the tool answer can still be spoken.
  for (let round = 0; round < MAX_TOOL_ROUNDS + (retried ? 1 : 0); round += 1) {
    if (cancelled()) return '';
    const response = await askModel({
      model,
      max_tokens: MAX_TOKENS,
      system,
      messages: convo,
      tools,
    });
    if (cancelled()) return '';

    const content = response?.content;
    const text = textFromBlocks(content);
    const calls = toolUses(content);

    if (calls.length) {
      // Pass the assistant turn back unchanged, including any thinking blocks.
      convo.push({
        role: 'assistant',
        content: Array.isArray(content) ? content : [{ type: 'text', text }],
      });
      const results = [];
      for (const call of calls) {
        const args = toolInput(call.input);
        let result;
        if (call.name === 'request_callback' && !toolContext.callbackConfirmed) {
          // Hold the save until the caller confirms on their next turn.
          result = traceToolCall(call.name, args, () => {
            toolContext.holdCallback(args);
            return language === HINDI
              ? 'Not saved yet. Say the name back and ask: Kya main yeh callback save kar doon?'
              : 'Not saved yet. Say the name back and ask: Shall I save this callback?';
          });
        } else {
          result = traceToolCall(call.name, args, () => executeTool(call.name, args, toolContext));
          if (call.name === 'request_callback') toolContext.holdCallback(null);
          else usedFactTool = true;
        }
        toolResults.push(result);
        if (collectedTools) collectedTools.push(result);
        console.log(`[${callSid}] Tool ${call.name} -> ${result}`);
        results.push({
          type: 'tool_result',
          tool_use_id: call.id || `toolu_${call.name}_${results.length}`,
          content: result,
        });
      }
      convo.push({ role: 'user', content: results });
      continue;
    }

    let spoken = text.trim();
    // Throw away leaked reasoning. Use the shop tool's answer if there is one.
    if (looksLikeLeak(spoken)) {
      console.error(`[${callSid}] Blocked a reply that leaked the model's reasoning.`);
      // Keep the clean sentences that follow a leaked opening sentence.
      const sentences = splitSentences(spoken);
      const lastLeak = sentences.findLastIndex((s) => looksLikeLeak(s));
      const rest = sentences.slice(lastLeak + 1).join('').trim();
      const restOk = rest && rest.length < 300 && lastLeak === 0 && !/\b(user|caller|rule|tool)\b|["*:]/i.test(rest);
      if (restOk) spoken = rest;
      else spoken = '';
    }
    if (!spoken && looksLikeLeak(text)) {
      const usable = toolResults.filter((r) => !r.startsWith('Not saved yet'));
      if (usable.length) {
        spoken = usable.join(' ').replace(/The phone number, one digit at a time, is [^.]*\./, '');
      } else if (toolContext.isHolding() || /call ?back|call me back|कॉल ?बैक/i.test(userText)) {
        const held = String(toolContext.isHolding()?.name || '').replace(/[0-9]/g, '');
        spoken = language === HINDI
          ? `Kya main ${held || 'aapke'} ${held ? 'ke ' : ''}liye callback save kar doon? Haan boliye.`
          : `Shall I save a callback for ${held || 'you'}? Please say yes.`;
      } else {
        spoken = fallbackAgain(language);
      }
    }
    // The caller said yes to a held callback, but the model did not save it.
    if (toolContext.heldCallback && !toolResults.some((r) => r.startsWith('Callback saved'))) {
      const result = traceToolCall('request_callback', toolContext.heldCallback, () => (
        executeTool('request_callback', toolContext.heldCallback, toolContext)
      ));
      if (collectedTools) collectedTools.push(result);
      console.log(`[${callSid}] Tool request_callback -> ${result}`);
      toolContext.heldCallback = null;
      return result;
    }
    toolContext.heldCallback = null;
    // While a callback waits for a yes, make sure the caller is actually asked.
    if (toolContext.isHolding() && !/\?/.test(spoken)) {
      const name = String(toolContext.isHolding().name || 'you').replace(/[0-9]/g, '');
      spoken = language === 'hi-IN'
        ? `Kya main ${name} ke liye callback save kar doon? Haan boliye.`
        : `Shall I save a callback for ${name}? Please say yes.`;
      return spoken;
    }
    if (!spoken && toolResults.length) return toolResults.join(' ');
    // The caller switched to English but the model kept speaking Hinglish.
    if (language === ENGLISH && spoken && hasHinglishCues(spoken) && !retried) {
      retried = true;
      console.log(`[${callSid}] Reply was in the wrong language. Retrying in English.`);
      system = `${baseSystem}\n\nImportant: answer only in English.`;
      continue;
    }
    // No shop lookup happened, but the caller asked for a fact or the reply states one.
    const askedForFact = questionNeedsShopFacts(userText) && toolResults.length === 0;
    const statedFact = !usedFactTool && replyStatesShopFact(spoken);
    if (askedForFact || statedFact) {
      if (!retried && toolResults.length === 0) {
        // Ask once more, naming the tool that should answer.
        retried = true;
        const tool = suggestShopTool(userText) || suggestShopTool(spoken) || 'the matching shop tool';
        console.log(`[${callSid}] No tool call for a shop fact. Retrying with ${tool}.`);
        system = `${baseSystem}\n\nImportant: the caller's latest message needs a shop fact. Call ${tool} now before you answer. Do not answer from memory.`;
        continue;
      }
      console.log(`[${callSid}] Fact question had no tool call. Not speaking the guess.`);
      return toolResults.length ? toolResults.join(' ') : fallbackNeedsTool(language);
    }
    return spoken;
  }

  if (toolResults.length) return toolResults.join(' ');
  return fallbackTrouble(language);
}

export function attachCall(ws, options = {}) {
  const model = options.model || process.env.ANTHROPIC_MODEL || MODEL;
  const state = {
    callSid: 'no-call',
    callerPhone: '',
    messages: [],
    generation: 0,
    replyLanguage: ENGLISH,
    pendingCallback: null,
  };

  const limitSeconds = maxCallSeconds(options.maxCallSeconds ?? process.env.MAX_CALL_SECONDS);
  // By default, say goodbye at two minutes forty-five seconds and end at three
  // minutes. Short custom limits use a shorter warning period.
  const warningMs = Math.min(15000, limitSeconds * 1000 / 2);
  let closing = false;
  let ended = false;

  function clearCallTimers() {
    clearTimeout(warningTimer);
    clearTimeout(endTimer);
  }

  // Start as soon as the WebSocket opens, even if no setup message arrives.
  const warningTimer = setTimeout(() => {
    closing = true;
    // Stop any pending model reply from talking over the goodbye.
    state.generation += 1;
    const hindi = state.replyLanguage === HINDI;
    const goodbye = hindi
      ? 'Maaf kijiye, is call ka time poora hone wala hai. Dhanyavaad, aap dobara call kar sakte hain.'
      : 'Sorry, this call is about to reach its time limit. Thank you for calling, and you are welcome to call again.';
    try {
      ws.send(JSON.stringify({
        type: 'text', token: goodbye, last: true,
        lang: state.replyLanguage, interruptible: false,
      }));
    } catch (error) {
      console.error('[Retail Dost] Could not send the time-limit goodbye:', error.message);
    }
  }, limitSeconds * 1000 - warningMs);

  const endTimer = setTimeout(() => {
    closing = true;
    ended = true;
    state.generation += 1;
    clearCallTimers();
    try {
      // With no Connect action URL and no following TwiML, Twilio hangs up.
      ws.send(JSON.stringify({ type: 'end' }));
    } catch (error) {
      console.error('[Retail Dost] Could not end the call at its time limit:', error.message);
    }
  }, limitSeconds * 1000);

  // An open phone connection keeps the server alive. These timers alone
  // should not keep tests or a shutting-down process alive.
  warningTimer.unref?.();
  endTimer.unref?.();
  const toolContext = {
    callbacksPath: options.callbacksPath,
    storePath: options.storePath,
    get callerPhone() {
      return state.callerPhone;
    },
    get callSid() {
      return state.callSid;
    },
    callbackConfirmed: false,
    holdCallback(args) {
      state.pendingCallback = args;
    },
    isHolding() {
      return state.pendingCallback;
    },
  };

  async function handle(raw) {
    let data;
    try {
      data = JSON.parse(asText(raw));
    } catch {
      console.error('[Retail Dost] Ignored a WebSocket message that was not JSON.');
      return;
    }

    // The goodbye is the final reply. Ignore further input until the call ends.
    if (closing || ended) return;

    if (data.type === 'setup') {
      state.callSid = data.callSid || state.callSid;
      state.callerPhone = data.from || '';
      console.log(`[${state.callSid}] Call connected from ${maskPhone(state.callerPhone)}`);
      return;
    }

    if (data.type === 'interrupt') {
      state.generation += 1;
      const heard = String(data.utteranceUntilInterrupt || '').trim();
      console.log(`[${state.callSid}] Caller interrupted${heard ? `: ${heard}` : ''}`);
      // Keep only what the caller actually heard before barging in, so the
      // model does not repeat itself or forget spoken facts on the next turn.
      if (state.messages.at(-1)?.role === 'assistant') {
        if (heard) state.messages.at(-1).content = heard;
        else state.messages.pop();
      }
      return;
    }

    if (data.type === 'dtmf') {
      const digit = String(data.digit || '').trim();
      console.log(`[${state.callSid}] Caller pressed keypad ${digit || 'unknown'}`);
      if (digit === '0' || digit === '1' || digit === '2') {
        const generation = state.generation + 1;
        state.generation = generation;
        let reply = '';
        if (digit === '0') {
          reply = state.replyLanguage === HINDI
            ? 'Bilkul, main staff callback arrange kar sakta hoon. Aap apna naam bataiye, aur kya isi number par call back karein?'
            : 'Of course, I can arrange a staff callback. Please tell me your name, and whether we should call you back on this same number?';
        } else if (digit === '1') {
          state.replyLanguage = HINDI;
          reply = 'Theek hai, ab hum Hindi ya Hinglish mein baat karenge. Boliye, main aapki kya madad kar sakta hoon?';
        } else if (digit === '2') {
          state.replyLanguage = ENGLISH;
          reply = 'Sure, we will continue in English. How can I help you today?';
        }
        state.messages.push({ role: 'user', content: `[keypad ${digit}]` });
        state.messages.push({ role: 'assistant', content: reply });
        sendTokens(ws, reply, state.replyLanguage, () => state.generation !== generation);
      }
      return;
    }

    if (data.type === 'error') {
      console.error(`[${state.callSid}] Conversation Relay error: ${data.description || 'unknown'}`);
      return;
    }

    // Partial transcripts (last: false) are ignored, same as the sample.
    if (data.type !== 'prompt' || !data.last) return;

    const generation = state.generation + 1;
    state.generation = generation;
    const userText = data.voicePrompt || '';
    state.replyLanguage = chooseReplyLanguage(userText, data.lang, state.replyLanguage);
    console.log(`[${state.callSid}] Caller (${data.lang || 'no-lang'} -> ${state.replyLanguage}): ${userText}`);
    // A callback may be saved only when the previous reply asked the caller
    // to confirm it and this turn is a clear yes.
    const previous = state.messages.at(-1);
    const before = state.messages.at(-2);
    const callbackWords = /call ?back|call (me|you)|कॉल ?बैक/i;
    const askedToConfirm = previous?.role === 'assistant'
      && /\?/.test(previous.content)
      && (callbackWords.test(previous.content) || (before?.role === 'user' && callbackWords.test(before.content)));
    const agreed = /\b(yes|yeah|yep|sure|ok|okay|correct|confirm|agree|please do|go ahead|haan|haa|han|ji|theek|thik|sahi|kar do|kar dijiye)\b|हाँ|हां|जी|ठीक|सही/i.test(userText)
      && !/\b(no|nope|nahi|nahin|don'?t)\b|नहीं/i.test(userText);
    toolContext.callbackConfirmed = Boolean((state.pendingCallback || askedToConfirm) && agreed);
    toolContext.heldCallback = toolContext.callbackConfirmed ? state.pendingCallback : null;
    state.pendingCallback = null;
    state.messages.push({ role: 'user', content: userText });

    const reply = await produceReply({
      ws,
      client: options.client,
      model,
      messages: state.messages.slice(0, -1).concat([{ role: 'user', content: userText }]),
      userText,
      language: state.replyLanguage,
      toolContext,
      cancelled: () => state.generation !== generation,
      callSid: state.callSid,
    });

    if (state.generation !== generation) return;
    state.messages.push({ role: 'assistant', content: reply });
    console.log(`[${state.callSid}] Retail Dost (${state.replyLanguage}): ${reply}`);
  }

  ws.on('message', (raw) => {
    handle(raw).catch((error) => {
      console.error(`[${state.callSid}] Call error:`, error);
    });
  });

  ws.on('close', () => {
    // Clear both timers when the caller hangs up normally.
    clearCallTimers();
    closing = true;
    ended = true;
    state.generation += 1;
    console.log(`[${state.callSid}] Call ended`);
  });

  return handle;
}
