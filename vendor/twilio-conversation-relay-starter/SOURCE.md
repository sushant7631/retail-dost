# Vendored Twilio Conversation Relay starter

These files are an unchanged copy of Twilio's Node.js sample:

https://github.com/twilio-samples/ai-phone-agent-conversation-relay-javascript

- Commit: `0ecf9a8fc8c4ee351ae3bd2ef55a97163b936f55`
- Copied: 17 December 2026

That repository is the current official JavaScript starter for Twilio Conversation Relay. The `twilio-samples` organisation does not publish a repository whose name is exactly `conversation-relay`.

The sample's `package.json` says `"license": "ISC"`. The repository itself has no `LICENSE` file (GitHub's license API returns none for this commit). The ISC notice for this copy is in the project `NOTICE` file at the repository root.

Retail Dost does not run these vendored files. `index.js` and `lib/session.js` follow the sample's call flow: `POST /twiml` returns `<ConversationRelay>`, the `/ws` WebSocket reads `setup` and `prompt` messages, and the model can call a tool before the spoken reply.
