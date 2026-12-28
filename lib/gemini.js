// Optional free model: Google Gemini on the Gemini API free tier.
//
// Claude stays the default. This file is used only when LLM_PROVIDER=gemini.
//
// lib/session.js talks to a model in Anthropic's format. This adapter accepts
// that same format, sends it to Gemini's Interactions API, and turns the
// answer back into Anthropic's format. So the call loop, the five shop tools
// and the "no digits" guard all stay unchanged.
//
// Docs used (checked 28 December 2026):
//   https://ai.google.dev/gemini-api/docs/function-calling  (stateless mode)
//   https://ai.google.dev/gemini-api/docs/pricing
//
// Free tier only: use a key from a project that has no billing set up.
// Google may use free-tier prompts to improve its products, so do not speak
// real personal details on a call that uses this.

export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
// Free-tier limits: gemini-3.5-flash-lite 15 requests a minute and 500 a day;
// gemini-helium only 5 a minute and 20 a day.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

// True only when the owner has chosen Gemini on purpose.
export function geminiChosen(env = process.env) {
  return String(env.LLM_PROVIDER || '').trim().toLowerCase() === 'gemini';
}

function textParts(text) {
  return [{ type: 'text', text: String(text) }];
}

// The callback tool reads the caller's phone number back as words.
// Keep that number out of what we send to Gemini.
function hideCallbackPhone(name, result) {
  const text = String(result || '');
  if (name !== 'request_callback') return text;
  return text.replace(/The phone number, one digit at a time, is [^.]*\./, 'The phone number is saved.');
}

// Turn the conversation from lib/session.js into Gemini "steps".
export function toGeminiSteps(messages) {
  const steps = [];
  const toolNames = {};

  for (const message of messages || []) {
    const content = message.content;

    // Earlier turns of the call are plain text.
    if (typeof content === 'string') {
      if (!content.trim()) continue;
      const type = message.role === 'assistant' ? 'model_output' : 'user_input';
      const text = type === 'model_output' ? hideCallbackPhone('request_callback', content) : content;
      const previous = steps[steps.length - 1];
      // After an interruption two caller lines can sit side by side. Join them.
      if (previous && previous.type === type && type === 'user_input') {
        previous.content[0].text += ' ' + text;
      } else {
        steps.push({ type, content: textParts(text) });
      }
      continue;
    }
    if (!Array.isArray(content)) continue;

    // A tool request from this turn. Gemini needs its own steps back unchanged.
    const calls = content.filter((block) => block && block.type === 'tool_use');
    if (calls.length) {
      for (const call of calls) toolNames[call.id] = call.name;
      const saved = content.find((block) => block && block.geminiSteps);
      if (saved) steps.push(...saved.geminiSteps);
      continue;
    }

    // The shop tool answers.
    for (const block of content) {
      if (!block || block.type !== 'tool_result') continue;
      const name = toolNames[block.tool_use_id];
      steps.push({
        type: 'function_result',
        name,
        call_id: block.tool_use_id,
        result: textParts(hideCallbackPhone(name, block.content)),
      });
    }
  }
  return steps;
}

// Turn Gemini's answer back into the shape lib/session.js expects.
export function fromGemini(interaction) {
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const content = [];

  for (const step of steps) {
    if (step.type === 'model_output') {
      const text = (step.content || [])
        .filter((part) => part && part.type === 'text' && part.text)
        .map((part) => part.text)
        .join('');
      if (text) content.push({ type: 'text', text });
    }
    if (step.type === 'function_call' && step.name) {
      content.push({ type: 'tool_use', id: step.id, name: step.name, input: step.arguments || {} });
    }
  }

  const hasCall = content.some((block) => block.type === 'tool_use');
  // Remember the original steps, including Gemini's hidden reasoning signature.
  if (hasCall) content[0].geminiSteps = steps.filter((step) => step.type !== 'user_input');

  return {
    id: interaction?.id || 'gemini',
    type: 'message',
    role: 'assistant',
    content,
    stop_reason: hasCall ? 'tool_use' : 'end_turn',
  };
}

// Free-tier requests per minute for the models we know.
const FREE_RPM = { 'gemini-3.5-flash-lite': 15, 'gemini-helium': 5 };

// True when a 429 means the allowance for the day is used up, so waiting
// a moment will not help.
export function quotaUsedUp(data) {
  const error = data?.error || {};
  const text = [error.code, error.status, error.message, JSON.stringify(error.details || '')].join(' ');
  if (error.code === 'quota_exceeded') return true;
  const daily = /per[ _]?day|daily/i.test(text);
  const perMinute = /per[ _]?minute/i.test(text);
  return daily && !perMinute;
}

// How long Gemini asked us to wait, in milliseconds, or 0 if it did not say.
function askedWaitMs(response, data) {
  const header = Number(response.headers.get('retry-after'));
  if (header > 0) return header * 1000;
  const match = JSON.stringify(data?.error || '').match(/retry(?:Delay)?["\s:]*(?:in\s*)?([0-9.]+)s/i);
  return match ? Number(match[1]) * 1000 : 0;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createGeminiClient({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  thinkingLevel = 'low',
  endpoint = GEMINI_ENDPOINT,
  timeoutMs = 12000,
  retryDelayMs = 800,
  // Stay just under the free per-minute limit, across all calls on this server.
  maxPerMinute = Math.max(1, (FREE_RPM[model] || 15) - 1),
  // A caller should not wait longer than this for a free slot.
  maxWaitMs = 4000,
  // After the daily allowance runs out, stop asking for a while.
  quotaPauseMs = 10 * 60 * 1000,
} = {}) {
  if (!apiKey) throw new Error('GEMINI_API_KEY is missing.');

  const sentAt = []; // Times of requests in the last minute.
  let pausedUntil = 0;

  // Wait briefly for a free slot, or give up so the caller hears a polite fallback.
  async function takeSlot() {
    if (Date.now() < pausedUntil) throw new Error('Gemini HTTP 429: free allowance used up, paused.');
    const now = Date.now();
    while (sentAt.length && now - sentAt[0] >= 60000) sentAt.shift();
    if (sentAt.length >= maxPerMinute) {
      const delay = 60000 - (now - sentAt[0]) + 50;
      if (delay > maxWaitMs) throw new Error('Gemini HTTP 429: per-minute free limit reached.');
      await wait(delay);
      return takeSlot();
    }
    sentAt.push(Date.now());
  }

  async function send(payload) {
    await takeSlot();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = await response.text();
    let data = {};
    try { data = JSON.parse(raw); } catch { data = {}; }
    return { response, data };
  }

  return {
    provider: 'gemini',
    messages: {
      // body.model and body.max_tokens are Claude settings, so they are ignored.
      // Gemini's docs advise against a small output cap.
      async create(body) {
        const payload = {
          model,
          store: false, // Do not keep the conversation on Google's side.
          system_instruction: body.system,
          input: toGeminiSteps(body.messages),
          tools: (body.tools || []).map((tool) => ({
            type: 'function',
            name: tool.name,
            description: tool.description,
            parameters: tool.input_schema,
          })),
          // Short thinking keeps phone replies quick.
          generation_config: { thinking_level: thinkingLevel },
        };

        let { response, data } = await send(payload);
        // Gemini sometimes answers 503 "high demand" for a moment. Try up to
        // twice more after a short pause.
        for (let attempt = 1; attempt <= 2 && [500, 502, 503, 504].includes(response.status); attempt += 1) {
          await wait(retryDelayMs * attempt);
          ({ response, data } = await send(payload));
        }
        // A per-minute 429 is retried once. A used-up daily quota is not.
        if (response.status === 429 && !quotaUsedUp(data)) {
          const delay = Math.max(retryDelayMs, askedWaitMs(response, data));
          // If Gemini wants a long pause, answer the caller now instead.
          if (delay <= maxWaitMs) {
            await wait(delay);
            ({ response, data } = await send(payload));
          }
        }
        if (response.status === 429 && quotaUsedUp(data)) pausedUntil = Date.now() + quotaPauseMs;
        if (!response.ok) {
          const detail = String(data?.error?.message || 'no details').slice(0, 200);
          throw new Error('Gemini HTTP ' + response.status + ': ' + detail);
        }
        if (data.status === 'failed') throw new Error('Gemini could not finish the reply.');
        return fromGemini(data);
      },
    },
  };
}

// Build the client from the environment, or return null if the key is missing.
export function geminiClientFromEnv(env = process.env) {
  const apiKey = String(env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return createGeminiClient({
    apiKey,
    model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    thinkingLevel: env.GEMINI_THINKING || 'low',
  });
}
