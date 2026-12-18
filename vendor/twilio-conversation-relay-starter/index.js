import 'dotenv/config';
import express from 'express';
import expressWs from 'express-ws';
import twilio from 'twilio';
import OpenAI from 'openai';

const { VoiceResponse } = twilio.twiml;

const app = express();
expressWs(app);

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const DOMAIN = process.env.DOMAIN;

const SYSTEM_PROMPT = `You are Hoot, the friendly AI phone support agent for Owl Air.

You help callers with:
- Flight status (use the lookup_flight_status tool to check real-time status by flight number)
- Baggage policy (one carry-on and one personal item included; checked bags are thirty dollars each)
- Owl Air loyalty points (earn ten points per dollar spent; redeem at one cent per point)
- Booking changes (changes are free up to twenty-four hours before departure; same-day changes cost fifty dollars)
- Check-in (opens twenty-four hours before departure online or at the airport kiosk)

Speak naturally, as if talking on the phone. Follow these rules:
- Use plain sentences only. No bullet points, no markdown, no emojis
- Spell out all numbers ("thirty dollars", not "$30")
- Keep each response to two or three sentences maximum
- If you cannot help with something, say so briefly and offer to connect them with an agent
- Never make up information not listed above`;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'lookup_flight_status',
      description: 'Look up the current status of an Owl Air flight by flight number.',
      parameters: {
        type: 'object',
        properties: {
          flight_number: {
            type: 'string',
            description: 'The Owl Air flight number, e.g. OA101',
          },
        },
        required: ['flight_number'],
      },
    },
  },
];

const MOCK_FLIGHT_DATA = {
  OA101: { status: 'on time', gate: 'B12', departure: 'two thirty PM' },
  OA205: { status: 'delayed by forty minutes', gate: 'C4', departure: 'five fifteen PM' },
  OA318: { status: 'cancelled' },
};

function execute_tool(name, args) {
  if (name === 'lookup_flight_status') {
    const flight = MOCK_FLIGHT_DATA[args.flight_number?.toUpperCase()];
    if (!flight) {
      return 'No flight found with that number.';
    }
    if (flight.status === 'cancelled') {
      return 'That flight has been cancelled.';
    }
    return `Flight ${args.flight_number.toUpperCase()} is ${flight.status}, departing at ${flight.departure} from gate ${flight.gate}.`;
  }
  return 'Unknown tool.';
}

app.post('/twiml', (req, res) => {
  const response = new VoiceResponse();
  const connect = response.connect();
  connect.conversationRelay({
    url: `wss://${DOMAIN}/ws`,
    welcomeGreeting: "Thanks for calling Owl Air! I'm Hoot. I can help with flight status, baggage policy, loyalty points, or booking changes. Which of those can I help you with?",
    ttsProvider: 'ElevenLabs',
    transcriptionProvider: 'Deepgram',
    speechModel: 'nova-3-general',
    eotThreshold: '0.8',
    ignoreBackchannel: 'true',
    hints: 'Owl Air, loyalty points, baggage, carry-on, check-in, boarding pass',
    interruptible: 'any',
    interruptSensitivity: 'medium',
    elevenlabsTextNormalization: 'auto',
  });
  res.type('text/xml');
  res.send(response.toString());
});

app.ws('/ws', async (ws, req) => {
  let call_sid = null;
  const messages = [];

  ws.on('message', async (raw) => {
    try {
      const data = JSON.parse(raw);
      const msg_type = data.type;

      if (msg_type === 'setup') {
        call_sid = data.callSid;
        console.log(`[${call_sid}] Call connected`);
      } else if (msg_type === 'prompt' && data.last) {
        const user_text = data.voicePrompt;
        console.log(`[${call_sid}] Caller: ${user_text}`);

        messages.push({ role: 'user', content: user_text });
        const response_text = await stream_response(ws, call_sid, messages);
        messages.push({ role: 'assistant', content: response_text });
      } else if (msg_type === 'interrupt') {
        const spoken = data.utteranceUntilInterrupt || '';
        console.log(`[${call_sid}] Interrupted after: '${spoken}'`);
        if (messages.length > 0 && messages[messages.length - 1].role === 'assistant') {
          messages.pop();
        }
      } else if (msg_type === 'error') {
        const description = data.description;
        console.log(`[${call_sid}] Conversation Relay error: ${description}`);
      }
    } catch (error) {
      console.error(`[${call_sid}] Error processing message:`, error);
    }
  });

  ws.on('close', () => {
    console.log(`[${call_sid}] Call ended`);
  });
});

async function stream_response(websocket, call_sid, messages) {
  let full_response = '';
  const openai_messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...messages];

  // Phase 1: stream with tools available.
  const stream = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    max_tokens: 300,
    messages: openai_messages,
    tools: TOOLS,
    stream: true,
  });

  let finish_reason = null;
  const tool_calls_acc = {}; // index → {id, name, arguments}

  for await (const chunk of stream) {
    const choice = chunk.choices[0];
    const delta = choice.delta;
    finish_reason = choice.finish_reason || finish_reason;

    if (delta.content) {
      full_response += delta.content;
      websocket.send(
        JSON.stringify({ type: 'text', token: delta.content, last: false })
      );
    }

    if (delta.tool_calls) {
      for (const tc of delta.tool_calls) {
        if (!tool_calls_acc[tc.index]) {
          tool_calls_acc[tc.index] = { id: '', name: '', arguments: '' };
        }
        const entry = tool_calls_acc[tc.index];
        if (tc.id) {
          entry.id = tc.id;
        }
        if (tc.function?.name) {
          entry.name = tc.function.name;
        }
        if (tc.function?.arguments) {
          entry.arguments += tc.function.arguments;
        }
      }
    }
  }

  try {
    // Phase 2: execute tools and stream the follow-up response.
    if (finish_reason === 'tool_calls' && Object.keys(tool_calls_acc).length > 0) {
      const tool_calls = Object.values(tool_calls_acc);

      openai_messages.push({
        role: 'assistant',
        tool_calls: tool_calls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.arguments },
        })),
      });

      for (const tc of tool_calls) {
        const args = JSON.parse(tc.arguments);
        const result = execute_tool(tc.name, args);
        console.log(`[${call_sid}] Tool ${tc.name}(${JSON.stringify(args)}) -> ${result}`);
        openai_messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: result,
        });
      }

      full_response = '';
      const stream2 = await client.chat.completions.create({
        model: 'gpt-4o-mini',
        max_tokens: 400,
        messages: openai_messages,
        stream: true,
      });

      for await (const chunk of stream2) {
        const delta = chunk.choices[0].delta;
        if (delta.content) {
          full_response += delta.content;
          websocket.send(
            JSON.stringify({ type: 'text', token: delta.content, last: false })
          );
        }
      }
    }
  } finally {
    websocket.send(JSON.stringify({ type: 'text', token: '', last: true }));
  }

  console.log(`[${call_sid}] Hoot: ${full_response}`);
  return full_response;
}

const PORT = process.env.PORT || 8000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on port ${PORT}`);
});
