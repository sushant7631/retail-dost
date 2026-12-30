// Optional Langfuse tracing for phone-call LLM turns and shop tool calls.
//
// This file uses the official Langfuse JS SDK v6:
//   @langfuse/tracing  observations for turns, Gemini/Claude calls, and tools
//   @langfuse/otel     sends those observations to Langfuse
//   @langfuse/client   writes the deterministic scores
//
// Tracing stays off unless both LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY
// are set to real values. Missing, empty, or placeholder keys are a no-op:
// the server starts and answers calls exactly as it did before.
//
// A tracing or score error is logged and ignored. The caller never waits
// for Langfuse. Caller phone numbers, API keys, and Twilio tokens are
// stripped before anything is sent.
//
// Host: LANGFUSE_HOST is preferred. LANGFUSE_BASE_URL is a fallback.
// Default: https://cloud.langfuse.com
//
// Docs checked 30 December 2026:
//   https://langfuse.com/docs/observability/sdk/overview
//   https://langfuse.com/docs/evaluation/evaluation-methods/scores-via-sdk

import { HINDI } from './config.js';
import { hasHinglishCues } from './language.js';
import { containsDigit, questionNeedsShopFacts, replyStatesShopFact } from './prompt.js';

const DEFAULT_HOST = 'https://cloud.langfuse.com';

const PLACEHOLDER = /^(your[-_].*|changeme|placeholder|replace[-_]?me|todo|xxx+|<.*>|pk-lf-\.\.\.|sk-lf-\.\.\.|pk-lf-your-.*|sk-lf-your-.*|your-public-key|your-secret-key)$/i;

let started = false;
let startPromise = null;
let processor = null;
let provider = null;
let tracingApi = null;
let scoreClient = null;

function trim(value) {
  return String(value || '').trim();
}

// True when a value is missing or still the example text from .env.example.
export function isPlaceholder(value) {
  const text = trim(value);
  if (!text) return true;
  if (PLACEHOLDER.test(text)) return true;
  if (/your[-_ ]?(public|secret|langfuse|key|host)/i.test(text)) return true;
  if (text.includes('example.com') || text.includes('your-langfuse')) return true;
  return false;
}

export function tracingConfigured(env = process.env) {
  return !isPlaceholder(env.LANGFUSE_PUBLIC_KEY) && !isPlaceholder(env.LANGFUSE_SECRET_KEY);
}

// LANGFUSE_HOST wins. LANGFUSE_BASE_URL is kept as a fallback for older setups.
export function tracingBaseUrl(env = process.env) {
  const host = trim(env.LANGFUSE_HOST);
  if (host && !isPlaceholder(host)) return host.replace(/\/$/, '');
  const base = trim(env.LANGFUSE_BASE_URL);
  if (base && !isPlaceholder(base)) return base.replace(/\/$/, '');
  return DEFAULT_HOST;
}

export function tracingSummary(env = process.env) {
  return tracingConfigured(env) ? 'on' : 'off';
}

const PHONE_KEYS = new Set([
  'phone', 'from', 'to', 'caller', 'callerphone', 'mobile', 'telephone',
  'callerid', 'fromnumber', 'phonenumber', 'msisdn',
]);

const DIGIT_WORD = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)';
const SPOKEN_PHONE = new RegExp(`\\b(?:${DIGIT_WORD}[\\s,-]+){7,}${DIGIT_WORD}\\b`, 'gi');

function phoneKey(key) {
  return PHONE_KEYS.has(String(key || '').toLowerCase().replace(/[^a-z]/g, ''));
}

function looksLikePhoneNumber(value) {
  const digits = String(value).replace(/\D/g, '');
  return digits.length >= 8;
}

function hideSecrets(text) {
  return String(text)
    .replace(/\b(?:sk-ant-|sk-lf-|pk-lf-|AIza)[A-Za-z0-9_\-]+/g, '[secret hidden]')
    .replace(/\bAC[a-fA-F0-9]{32}\b/g, '[secret hidden]')
    .replace(/\b(?:TWILIO_AUTH_TOKEN|GEMINI_API_KEY|ANTHROPIC_API_KEY|LANGFUSE_SECRET_KEY|LANGFUSE_PUBLIC_KEY)\s*[:=]\s*\S+/gi, '[secret hidden]');
}

function hidePhones(text) {
  return String(text)
    .replace(/The phone number, one digit at a time, is [^.]*\./gi, 'The phone number is saved.')
    .replace(/phone number[^.]*?(?:(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)[\s,]*){4,}[^.]*\.?/gi, 'phone number is saved.')
    .replace(SPOKEN_PHONE, '[phone hidden]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[phone hidden]');
}

export function redactText(text) {
  return hidePhones(hideSecrets(text));
}

// Walk objects so a nested phone field or key cannot slip through.
export function redactForTrace(value, key = '') {
  if (value == null) return value;
  if (phoneKey(key)) return '[phone hidden]';
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'number') return looksLikePhoneNumber(value) ? '[phone hidden]' : value;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => redactForTrace(item));
  if (typeof value === 'object') {
    const out = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      out[childKey] = redactForTrace(childValue, childKey);
    }
    return out;
  }
  return redactText(String(value));
}

function maskTraceData({ data }) {
  try {
    if (typeof data === 'string') {
      try {
        return JSON.stringify(redactForTrace(JSON.parse(data)));
      } catch {
        return redactText(data);
      }
    }
    return redactForTrace(data);
  } catch {
    return '[redacted]';
  }
}

function tracingActive() {
  return Boolean(started && tracingApi);
}

function hindiOrHinglishCaller(userText, language) {
  return language === HINDI
    || /[\u0900-\u097F]/.test(String(userText || ''))
    || hasHinglishCues(userText);
}

function replyLooksHindiOrHinglish(reply, language) {
  return language === HINDI
    || /[\u0900-\u097F]/.test(String(reply || ''))
    || hasHinglishCues(reply);
}

// hindi_reply_match: 1 when a Hindi or Hinglish caller got a Hindi/Hinglish
// reply or the Hindi voice. 0 when that caller got an English-only reply.
// English-only callers are not scored.
export function hindiReplyMatch({ userText, reply, language }) {
  if (!hindiOrHinglishCaller(userText, language)) return null;
  return replyLooksHindiOrHinglish(reply, language) ? 1 : 0;
}

function toolTextOverlap(reply, toolResults) {
  const hay = toolResults.join(' ').toLowerCase();
  const words = String(reply || '').toLowerCase().match(/[a-z]{5,}/g) || [];
  return words.some((word) => hay.includes(word));
}

// reply_grounded: 1 when the spoken reply stays inside the shop rules:
// no raw digits, a fact question used a shop tool, and a fact-stating
// reply shares words with a tool result or is a safe fallback/confirm.
// 0 when a fact was asked or stated with no tool, or the reply has digits.
export function replyGrounded({ userText, reply, toolResults }) {
  const tools = (toolResults || []).map((item) => String(item || '')).filter(Boolean);
  const spoken = String(reply || '');
  if (!spoken.trim()) return 0;
  if (containsDigit(spoken)) return 0;
  if (questionNeedsShopFacts(userText) && tools.length === 0) return 0;
  if (replyStatesShopFact(spoken) && tools.length === 0) return 0;
  if (tools.length && replyStatesShopFact(spoken)) {
    const confirm = /\?/.test(spoken) && /call ?back|save/i.test(spoken);
    const refused = /shop record|repeat|dobara|invent|records are unavailable|nahi khul/i.test(spoken);
    if (!toolTextOverlap(spoken, tools) && !confirm && !refused) return 0;
  }
  return 1;
}

export function scoresForTurn(details) {
  const scores = [];
  const hindi = hindiReplyMatch(details);
  if (hindi !== null) {
    scores.push({
      name: 'hindi_reply_match',
      value: hindi,
      dataType: 'BOOLEAN',
      comment: hindi
        ? 'Hindi or Hinglish caller received a matching reply or the Hindi voice.'
        : 'Hindi or Hinglish caller did not receive a matching reply.',
    });
  }
  const grounded = replyGrounded(details);
  scores.push({
    name: 'reply_grounded',
    value: grounded,
    dataType: 'BOOLEAN',
    comment: grounded
      ? 'Reply stayed within the shop-tool and no-digit rules.'
      : 'Reply was not grounded in a shop tool result, or it contained a digit.',
  });
  return scores;
}

// Start the Langfuse exporter once, and only when both keys look real.
// Safe to call on every turn: later calls reuse the first start.
export async function startTracingIfConfigured(env = process.env) {
  if (!tracingConfigured(env)) return false;
  if (started) return true;
  if (startPromise) return startPromise;

  startPromise = (async () => {
    try {
      const [{ LangfuseSpanProcessor }, { NodeTracerProvider }, tracing, { LangfuseClient }] = await Promise.all([
        import('@langfuse/otel'),
        import('@opentelemetry/sdk-trace-node'),
        import('@langfuse/tracing'),
        import('@langfuse/client'),
      ]);
      const publicKey = trim(env.LANGFUSE_PUBLIC_KEY);
      const secretKey = trim(env.LANGFUSE_SECRET_KEY);
      const baseUrl = tracingBaseUrl(env);
      processor = new LangfuseSpanProcessor({
        publicKey,
        secretKey,
        baseUrl,
        mask: maskTraceData,
      });
      provider = new NodeTracerProvider({ spanProcessors: [processor] });
      provider.register();
      tracingApi = tracing;
      scoreClient = new LangfuseClient({ publicKey, secretKey, baseUrl });
      started = true;
      return true;
    } catch (error) {
      console.error('[Retail Dost] Langfuse tracing stayed off:', error.message);
      started = false;
      processor = null;
      provider = null;
      tracingApi = null;
      scoreClient = null;
      return false;
    } finally {
      startPromise = null;
    }
  })();

  return startPromise;
}

async function withObservation(name, attributes, options, run) {
  if (!tracingActive()) return run();
  let observation;
  try {
    observation = tracingApi.startObservation(name, attributes, options);
  } catch (error) {
    console.error('[Retail Dost] Langfuse trace skipped:', error.message);
    return run();
  }
  try {
    const output = await run(observation);
    try {
      if (output !== undefined) observation.update({ output: redactForTrace(output) });
    } catch (error) {
      console.error('[Retail Dost] Langfuse trace update skipped:', error.message);
    }
    return output;
  } catch (error) {
    try {
      observation.update({
        level: 'ERROR',
        statusMessage: redactText(String(error.message || error)).slice(0, 180),
      });
    } catch {
      // Ignore a failed error note. The original error still belongs to the call.
    }
    throw error;
  } finally {
    try {
      observation.end();
    } catch (error) {
      console.error('[Retail Dost] Langfuse trace end skipped:', error.message);
    }
  }
}

// Write scores for the turn that is still active. Never throws to the caller.
export function scoreAssistantTurn(details) {
  if (!tracingActive() || !scoreClient) return;
  try {
    const traceId = tracingApi.getActiveTraceId();
    if (!traceId) return;
    for (const score of scoresForTurn(details)) {
      scoreClient.score.create({
        traceId,
        name: score.name,
        value: score.value,
        dataType: score.dataType,
        comment: score.comment,
      });
    }
    // Do not await. A slow score upload must not delay the spoken reply.
    Promise.resolve(scoreClient.flush()).catch((error) => {
      console.error('[Retail Dost] Langfuse score flush skipped:', error.message);
    });
  } catch (error) {
    console.error('[Retail Dost] Langfuse score skipped:', error.message);
  }
}

// One caller turn: the question, the model, any shop tools, and the spoken reply.
export async function traceAssistantTurn(meta, run) {
  try {
    await startTracingIfConfigured();
  } catch (error) {
    console.error('[Retail Dost] Langfuse tracing stayed off:', error.message);
  }
  if (!tracingActive()) return run();

  const sessionId = trim(meta.callSid).slice(0, 200) || 'no-call';
  let ran = false;
  const runOnce = async () => {
    ran = true;
    return run();
  };
  try {
    // startActiveObservation keeps this turn as the parent, so the model
    // calls and shop tools land in the same Langfuse trace.
    return await tracingApi.propagateAttributes(
      { sessionId, traceName: 'retail-dost-turn' },
      () => tracingApi.startActiveObservation('assistant-turn', async (span) => {
        try {
          span.update({
            input: redactForTrace(meta.userText),
            metadata: {
              language: meta.language || '',
              model: meta.model || '',
            },
          });
        } catch (error) {
          console.error('[Retail Dost] Langfuse trace update skipped:', error.message);
        }
        let output;
        try {
          output = await runOnce();
        } catch (error) {
          try {
            span.update({
              level: 'ERROR',
              statusMessage: redactText(String(error.message || error)).slice(0, 180),
            });
          } catch {
            // Ignore a failed error note. The original error still belongs to the call.
          }
          throw error;
        }
        try {
          span.update({ output: redactForTrace(output) });
        } catch (error) {
          console.error('[Retail Dost] Langfuse trace update skipped:', error.message);
        }
        return output;
      }),
    );
  } catch (error) {
    // If the turn already ran, keep its result or error. Never ask the model twice.
    if (ran) throw error;
    console.error('[Retail Dost] Langfuse turn trace skipped:', error.message);
    return run();
  }
}

// One request to Gemini or Claude.
export async function traceGeneration(meta, run) {
  if (!tracingActive()) return run();
  return withObservation(
    meta.name || 'llm-call',
    {
      model: meta.model || '',
      input: redactForTrace(meta.input),
    },
    { asType: 'generation' },
    async () => {
      const response = await run();
      return response;
    },
  );
}

// One shop tool lookup. executeTool is synchronous.
export function traceToolCall(name, args, run) {
  if (!tracingActive()) return run();
  let observation;
  try {
    observation = tracingApi.startObservation(
      name || 'shop-tool',
      { input: redactForTrace(args || {}) },
      { asType: 'tool' },
    );
  } catch (error) {
    console.error('[Retail Dost] Langfuse tool trace skipped:', error.message);
    return run();
  }
  try {
    const result = run();
    try {
      observation.update({ output: redactForTrace(result) });
    } catch (error) {
      console.error('[Retail Dost] Langfuse tool trace update skipped:', error.message);
    }
    return result;
  } finally {
    try {
      observation.end();
    } catch (error) {
      console.error('[Retail Dost] Langfuse tool trace end skipped:', error.message);
    }
  }
}

// Used by tests. The live call path never waits for this.
export async function flushTracing() {
  if (processor) {
    try {
      await processor.forceFlush();
    } catch (error) {
      console.error('[Retail Dost] Langfuse flush skipped:', error.message);
    }
  }
  if (scoreClient) {
    try {
      await scoreClient.flush();
    } catch (error) {
      console.error('[Retail Dost] Langfuse score flush skipped:', error.message);
    }
  }
}

export async function stopTracingForTests() {
  await flushTracing();
  try {
    if (provider) await provider.shutdown();
  } catch {
    // Ignore shutdown errors in tests.
  }
  try {
    if (scoreClient) await scoreClient.shutdown();
  } catch {
    // Ignore shutdown errors in tests.
  }
  started = false;
  startPromise = null;
  processor = null;
  provider = null;
  tracingApi = null;
  scoreClient = null;
}
