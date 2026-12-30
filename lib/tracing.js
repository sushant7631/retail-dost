// Optional Langfuse tracing for phone-call LLM turns and shop tool calls.
//
// Tracing stays off unless both LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY
// are set to real values. Missing, empty, or placeholder keys are a no-op:
// the server starts and answers calls exactly as it did before.
//
// A tracing error is logged and ignored. The caller never waits for Langfuse.
// Caller phone numbers, API keys, and Twilio tokens are stripped before
// anything is sent.
//
// Docs checked 30 December 2026:
//   https://langfuse.com/docs/observability/sdk/overview
//   LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY, LANGFUSE_BASE_URL
//   Default host: https://cloud.langfuse.com

const DEFAULT_BASE_URL = 'https://cloud.langfuse.com';

const PLACEHOLDER = /^(your[-_].*|changeme|placeholder|replace[-_]?me|todo|xxx+|<.*>|pk-lf-\.\.\.|sk-lf-\.\.\.|pk-lf-your-.*|sk-lf-your-.*|your-public-key|your-secret-key)$/i;

let started = false;
let startPromise = null;
let processor = null;
let provider = null;
let tracingApi = null;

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

export function tracingBaseUrl(env = process.env) {
  const raw = trim(env.LANGFUSE_BASE_URL || env.LANGFUSE_HOST);
  if (!raw || isPlaceholder(raw)) return DEFAULT_BASE_URL;
  return raw.replace(/\/$/, '');
}

export function tracingSummary(env = process.env) {
  return tracingConfigured(env) ? 'on' : 'off';
}

const PHONE_KEYS = new Set(['phone', 'from', 'to', 'caller', 'callerphone', 'caller_phone', 'callerPhone']);

function hideSecrets(text) {
  return String(text)
    .replace(/\b(?:sk-ant-|sk-lf-|pk-lf-|AIza)[A-Za-z0-9_\-]+/g, '[secret hidden]')
    .replace(/\bAC[a-fA-F0-9]{32}\b/g, '[secret hidden]')
    .replace(/\b(?:TWILIO_AUTH_TOKEN|GEMINI_API_KEY|ANTHROPIC_API_KEY|LANGFUSE_SECRET_KEY)\s*[:=]\s*\S+/gi, '[secret hidden]');
}

function hidePhones(text) {
  return String(text)
    .replace(/The phone number, one digit at a time, is [^.]*\./gi, 'The phone number is saved.')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[phone hidden]');
}

export function redactText(text) {
  return hidePhones(hideSecrets(text));
}

// Walk objects so a nested phone field or key cannot slip through.
export function redactForTrace(value, key = '') {
  if (value == null) return value;
  if (PHONE_KEYS.has(String(key))) return '[phone hidden]';
  if (typeof value === 'string') return redactText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => redactForTrace(item));
  if (typeof value === 'object') {
    const out = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      out[childKey] = redactForTrace(childValue, childKey);
    }
    return out;
  }
  return String(value);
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

// Start the Langfuse exporter once, and only when both keys look real.
// Safe to call on every turn: later calls reuse the first start.
export async function startTracingIfConfigured(env = process.env) {
  if (!tracingConfigured(env)) return false;
  if (started) return true;
  if (startPromise) return startPromise;

  startPromise = (async () => {
    try {
      const [{ LangfuseSpanProcessor }, { NodeTracerProvider }, tracing] = await Promise.all([
        import('@langfuse/otel'),
        import('@opentelemetry/sdk-trace-node'),
        import('@langfuse/tracing'),
      ]);
      processor = new LangfuseSpanProcessor({
        publicKey: trim(env.LANGFUSE_PUBLIC_KEY),
        secretKey: trim(env.LANGFUSE_SECRET_KEY),
        baseUrl: tracingBaseUrl(env),
        mask: maskTraceData,
      });
      provider = new NodeTracerProvider({ spanProcessors: [processor] });
      provider.register();
      tracingApi = tracing;
      started = true;
      return true;
    } catch (error) {
      console.error('[Retail Dost] Langfuse tracing stayed off:', error.message);
      started = false;
      processor = null;
      provider = null;
      tracingApi = null;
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
      observation.update({ level: 'ERROR', statusMessage: String(error.message || error).slice(0, 180) });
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
        const output = await runOnce();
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
  if (!processor) return;
  try {
    await processor.forceFlush();
  } catch (error) {
    console.error('[Retail Dost] Langfuse flush skipped:', error.message);
  }
}

export async function stopTracingForTests() {
  try {
    if (processor) await processor.forceFlush();
  } catch {
    // Tests still restore the process even if flush fails.
  }
  try {
    if (provider) await provider.shutdown();
  } catch {
    // Ignore shutdown errors in tests.
  }
  started = false;
  startPromise = null;
  processor = null;
  provider = null;
  tracingApi = null;
}
