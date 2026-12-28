#!/usr/bin/env node
// Zero-spend simulated caller for Retail Dost.
//
//   npm run demo
//       Plays a short scripted call in English, Hinglish and Hindi.
//   npm run demo -- "sofa kitne ka hai?"
//       Answers one typed caller line.
//   npm run demo -- --interactive
//       Lets you type caller lines until you enter quit.
//
// This never calls Twilio and never calls Anthropic.

import readline from 'node:readline';
import { DEMO_PROMPTS, simulateTurn } from '../lib/simulate.js';

const args = process.argv.slice(2);

function printTurn(caller, result) {
  console.log('');
  console.log('Caller: ' + caller);
  console.log('Retail Dost (' + result.style + ', ' + result.mode + '): ' + result.reply);
  for (const tool of result.tools || []) {
    console.log('  tool ' + tool.name + ' ' + JSON.stringify(tool.args));
    console.log('    ' + tool.result);
  }
}

async function scripted() {
  console.log('Retail Dost zero-spend simulated caller');
  console.log('Fictional shop Dost Home Living. No Twilio number, no paid API.');
  const sessionId = 'cli-scripted';
  for (const prompt of DEMO_PROMPTS) {
    const result = await simulateTurn({ text: prompt.text, sessionId });
    printTurn(prompt.text, result);
  }
  const ask = await simulateTurn({ text: 'Please arrange a staff callback', sessionId });
  printTurn('Please arrange a staff callback', ask);
  const details = await simulateTurn({ text: 'My name is Priya, phone 0400 000 000', sessionId });
  printTurn('My name is Priya, phone 0400 000 000', details);
  const yes = await simulateTurn({ text: 'yes', sessionId });
  printTurn('yes', yes);
  console.log('');
  console.log('Done. Callback records from this demo, if saved, stay in data/demo-callbacks.json.');
}

async function interactive() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const sessionId = 'cli-interactive';
  console.log('Retail Dost zero-spend simulated caller. Type a caller line, or quit.');
  rl.setPrompt('caller> ');
  rl.prompt();
  for await (const line of rl) {
    const text = line.trim();
    if (!text || text === 'quit' || text === 'exit') break;
    const result = await simulateTurn({ text, sessionId });
    printTurn(text, result);
    rl.prompt();
  }
  rl.close();
}

if (args.includes('--interactive')) {
  await interactive();
} else if (args.length) {
  const text = args.filter((arg) => arg !== '--interactive').join(' ');
  const result = await simulateTurn({ text, sessionId: 'cli-once' });
  printTurn(text, result);
} else {
  await scripted();
}
