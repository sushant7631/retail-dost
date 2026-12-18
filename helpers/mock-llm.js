// A stand-in for the Anthropic Messages API.
// It returns the same message shape the real client returns, so the call
// loop in lib/session.js can be exercised without an API key.

function textMessage(text) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
  };
}

function toolMessage(calls) {
  const list = Array.isArray(calls) ? calls : [calls];
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    content: list.map((call, index) => ({
      type: 'tool_use',
      id: call.id || `toolu_${call.name}_${index}`,
      name: call.name,
      input: call.arguments || {},
    })),
    stop_reason: 'tool_use',
  };
}

function callerText(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === 'user' && typeof message.content === 'string') return message.content;
  }
  return '';
}

function toolResultText(messages) {
  const facts = [];
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block && block.type === 'tool_result' && block.content) facts.push(block.content);
    }
  }
  return facts.join(' ');
}

// Routes a caller sentence to a tool. The follow-up turn speaks the tool
// result itself, so a test can see the shop file's words on the WebSocket.
export function createScriptedClient() {
  const requests = [];
  return {
    requests,
    messages: {
      async create(body) {
        requests.push(body);
        const messages = body.messages || [];
        const last = messages[messages.length - 1];
        const lastBlocks = Array.isArray(last?.content) ? last.content : [];
        if (last?.role === 'user' && lastBlocks.some((block) => block && block.type === 'tool_result')) {
          return textMessage(toolResultText(messages));
        }
        const text = callerText(messages);
        if (/hallucinate/i.test(text)) return textMessage('The sofa is 5 dollars.');
        if (/both price and stock/i.test(text)) {
          return toolMessage([
            { name: 'get_price', arguments: { query: 'sofa' } },
            { name: 'check_stock', arguments: { query: 'sofa' } },
          ]);
        }
        if (/pressure cooker/i.test(text)) return toolMessage({ name: 'get_price', arguments: { query: 'pressure cooker' } });
        if (/sofa/i.test(text) || /सोफ/.test(text)) return toolMessage({ name: 'check_stock', arguments: { query: 'sofa' } });
        if (/1042/.test(text) || /one zero four two/i.test(text)) {
          return toolMessage({ name: 'order_status', arguments: { order_no: '1042' } });
        }
        if (/open|hours/i.test(text)) return toolMessage({ name: 'store_info', arguments: { topic: 'hours' } });
        if (/call me back|callback|anita/i.test(text)) {
          return toolMessage({ name: 'request_callback', arguments: { name: 'Anita', phone: 'caller', reason: 'recliner restock' } });
        }
        return textMessage('Hello from Dost Home Living. How can I help?');
      },
    },
  };
}
