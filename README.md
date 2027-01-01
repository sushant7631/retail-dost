# Retail Dost

<img src="docs/open-agentic-web-participant-badge.svg" width="160" alt="Open Agentic Web Challenge participant">

**Open Agentic Web Challenge participant** - https://cognizant-agenticweb.devpost.com/

Retail Dost answers the phone for **Dost Home Living**, a fictional furniture and home-goods shop in Parramatta, Sydney. A caller can speak **Hindi, English, or Hinglish** (Hindi and English mixed in one sentence). The assistant checks a shop file for stock, prices, and orders, and it can save a request for a staff member to call back.

Nothing in the shop file is a real customer, a real price, or a real address. Do not replace it with real customer data for a demo.

This project starts from Twilio's Node.js Conversation Relay sample, [ai-phone-agent-conversation-relay-javascript](https://github.com/twilio-samples/ai-phone-agent-conversation-relay-javascript) (commit `0ecf9a8`). There is no `twilio-samples` repository named exactly `conversation-relay`. A copy of the sample is in `vendor/twilio-conversation-relay-starter/`. See `NOTICE`.


## Zero-spend /demo judge mode

Judges can try Retail Dost without a Twilio phone number, without paid telephony minutes, and without an AI model key. Open the public judge demo at [https://retail-dost-production.up.railway.app/demo](https://retail-dost-production.up.railway.app/demo), or run it locally.


```bash
npm run demo
```

That plays a scripted call in English, Hinglish and Hindi. One line:

```bash
npm run demo -- "sofa kitne ka hai?"
```

Or start the server and open [http://localhost:8000/demo](http://localhost:8000/demo). The page posts to `/api/simulate`.

### Judge walkthrough of /demo

The page shows a green **Zero-Spend Mode ($0 API / $0 Twilio)** badge and four one-click judge presets. Each preset starts a fresh simulated call:

1. **English · stock & price.** "Do you have the cotton bedsheet set, queen in stock and how much is it?" Calls `get_price` and `check_stock`. The bedsheet set costs 129 Australian dollars and 84 are in stock.
2. **Hindi · order 1042.** "ऑर्डर 1042 का स्टेटस क्या है?" ("What is the status of order 1042?") Calls `order_status` and replies in Hindi, reading the order number back digit by digit and saying the order is packed.
3. **Hinglish · partial order 104.** "order 104 kahan hai?" ("Where is order 104?") The partial number is refused and not guessed. No `order_status` call is made.
4. **Out of stock → staff callback.** Four turns: the recliner is out of stock and the assistant offers a staff callback, the caller says yes, the assistant asks for a name, the caller gives a synthetic name and phone number, and then confirms with a second yes. `request_callback` runs only after that second yes.

Beside the transcript, the **Live Tool Trace** shows one card per caller turn: the language detected (`en`, `hi`, or `hinglish`), and every real `executeTool()` call with its JSON arguments and the result read from the shop file. A turn that makes no tool call says so, which is how the partial-order refusal is visible.

**Reset conversations** clears the transcript and the trace. Buttons and the input show a visible keyboard focus ring, and the layout stacks into one column on a 375px-wide phone screen.

The presets are also available as read-only JSON at `GET /api/demo-presets`.

Screenshots (full page, captured with headless Chrome):

- Desktop, 1280px wide, preset 4: [docs/demo-desktop.png](docs/demo-desktop.png)
- Mobile, 375px wide, preset 2: [docs/demo-mobile.png](docs/demo-mobile.png)

Checks:

```bash
node --test
node scripts/check_demo_browser.mjs --screenshots
```

`node --test` runs the project tests, including the optional Langfuse checks. The browser check needs Chrome.

The simulator is deterministic. It calls the same `executeTool()` handlers as a phone call, against `data/store-data.json`: `check_stock`, `get_price`, `order_status`, `store_info` and `request_callback`. It reads a full order number back digit by digit, refuses a partial order number, and offers a staff callback when the product is unknown or out of stock. A callback is saved only after the caller says yes. Demo callbacks go to `data/demo-callbacks.json`, which is not committed.

This mode is a text simulation. It is not a live phone call. The shop file is fictional.

Live phone calls still use `POST /twiml`, `wss /ws`, and `X-Twilio-Signature` checks. See "Optional: live Twilio phone calls" below.

A live model reply inside the simulator is off by default, even if a Gemini or Anthropic key is set on the server. It runs only when the operator sets `DEMO_ALLOW_LIVE_MODEL=true` and the request sets `useLiveModel` to true. Leave `DEMO_ALLOW_LIVE_MODEL` unset on a public server so visitors cannot spend your key. The demo page never asks for the live model. On the hosted Gemini copy, that same guarded request is how the owner can produce one Langfuse trace without a Twilio phone number. See "Langfuse tracing" below.

## One command

On a Mac or Linux computer, from this folder:

```bash
./start.sh
```

The first run installs the pieces. Later runs just start the server. Then open [http://localhost:8000](http://localhost:8000).

If the computer says "permission denied":

```bash
chmod +x start.sh
./start.sh
```

On Windows PowerShell, from this folder:

```powershell
npm install; npm start
```

The page and `/demo` load without keys. A real phone call also needs the keys and hosting below.

## Hosting: Railway Free ($0/mo)

Retail Dost is hosted on Railway's Free plan at $0 a month.

| What | Address |
| --- | --- |
| Judge demo | https://retail-dost-production.up.railway.app/demo |
| Health check | https://retail-dost-production.up.railway.app/health |
| Twilio voice webhook (HTTP POST) | https://retail-dost-production.up.railway.app/twiml |
| Conversation Relay WebSocket | wss://retail-dost-production.up.railway.app/ws |

The Railway service is connected to the `main` branch of this repository, so a push to `main` redeploys it. `railway.toml` sets the build and the `/health` check.

The hosted copy uses Google Gemini on the free tier for live phone calls. Its settings live only in the Railway service variables: `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, and the Twilio settings `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `VALIDATE_TWILIO_SIGNATURE=true`. There are no keys in this repository.

Railway Free can put an idle service to sleep. The first request after a sleep can be slow, so open `/health` before a demo. Callback requests are kept on the service's disk and can be lost on a redeploy.

To host your own copy:

1. Create a Railway project from your fork of this repository.
2. Add the service variables above if you want live phone calls. `/demo` works without them.
3. Generate a public domain and open `https://your-domain/health`. You should see `"ok": true`.

## Optional: live Twilio phone calls

The phone path is built and deployed. Using it needs a Twilio phone number and Conversation Relay, which is not available on a Twilio trial account. For the Twilio Voice AI Hackathon, the free route is the US$25 promo code that registered entrants can request. Do not pay for a number or minutes for this demo.

If that free credit arrives:

### What you need

1. **Node.js 18 or newer.** Check with `node -v`. If that fails, install Node from [https://nodejs.org](https://nodejs.org) (the LTS download).
2. **A Twilio account** and a phone number that can receive calls. Sign up at [https://www.twilio.com/try-twilio](https://www.twilio.com/try-twilio).
3. **An Anthropic API key**, from [https://console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys). This is the language service that writes the spoken answers. The shop numbers themselves come from the JSON file, not from the model's memory. To use Google's free tier instead, follow "Use the free Gemini tier instead of Claude" below and leave `ANTHROPIC_API_KEY` blank.

You do not need Docker on your laptop. Railway builds the app for you.

### Step 1. Add your keys (local testing only)

In this folder, copy the example env file:

```bash
cp .env.example .env
```

On Windows: `copy .env.example .env`

Open `.env` in a text editor. Fill in three blanks. Leave the others until you need them.

| Name | Where to get it |
| --- | --- |
| `ANTHROPIC_API_KEY` | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys). Create a key and paste it here. It usually starts with `sk-ant-`. |
| `TWILIO_ACCOUNT_SID` | [console.twilio.com](https://console.twilio.com), on the account home page. It starts with `AC`. |
| `TWILIO_AUTH_TOKEN` | Same Twilio home page. Click to reveal the token, then paste it. |

`ANTHROPIC_MODEL` can stay as `claude-haiku-5-5`. That is Claude Haiku 5.5. It is fast enough for a phone call, and it can call the shop tools. Leave it as it is unless you have a reason to change it.

Do not commit `.env`, and do not paste the keys into chat or into `data/store-data.json`.

### Step 2. Start the server (local testing only)

```bash
./start.sh
```

You should see `Retail Dost is listening` and `Anthropic key: set`. Leave that window open. The shop page is [http://localhost:8000](http://localhost:8000). Health check: [http://localhost:8000/health](http://localhost:8000/health).

To stop it, click that window and press Ctrl+C.

### Step 3. Choose where Twilio reaches the server

Use the Railway address above, or ngrok for a practice call on your own computer.

#### ngrok, for a practice call on your own computer

1. Install ngrok from [https://ngrok.com/download](https://ngrok.com/download) and sign in (`ngrok config add-authtoken ...`, shown on the ngrok dashboard).
2. In a **second** terminal:

```bash
ngrok http 8000
```

3. Copy the hostname from the Forwarding line. It looks like `1234abcd.ngrok.app`. No `https://`.
4. Put that hostname in `.env` as `DOMAIN=1234abcd.ngrok.app`.
5. Stop Retail Dost (Ctrl+C) and start it again with `./start.sh`, so it reads the new hostname.
6. Each time ngrok restarts, the hostname may change. Update `DOMAIN` and the Twilio webhook (Step 4) when it does.

### Step 4. Point the Twilio number at the server

1. Open [console.twilio.com](https://console.twilio.com).
2. Go to **Phone Numbers → Manage → Active numbers**.
3. Click your voice number.
4. Under **Voice Configuration**, find **A call comes in**.
5. Choose **Webhook**.
6. Paste the URL:
   - ngrok: `https://1234abcd.ngrok.app/twiml`
   - Railway: `https://retail-dost-production.up.railway.app/twiml`
7. Set the method to **HTTP POST**.
8. Click **Save configuration**.

You can open that same URL in a browser. You should see XML that mentions `ConversationRelay`, `en-AU`, and `hi-IN`.

### Step 5. Call the number

You should hear a short Hinglish greeting from Retail Dost. Try:

- English: "How much is the pressure cooker?"
- English: "Do you have the recliner?"
- Hinglish: "Sofa ka price kya hai?"
- An order, spoken as digits: "Where is my order, one zero four two?"
- "What time are you open?"
- "What is your returns policy?"
- "Please ask someone to call Anita back about the recliner."

The assistant should read order **1042** as "one zero four two", then say it is packed, with delivery on Friday twenty-six February two thousand twenty-seven, nine am to one pm. The other sample orders are 1057, 1063, and 1071.

Watch the terminal. Each tool lookup is printed there. Saved callbacks are in `data/callbacks.json` (that file is created on the first callback, and it is not committed).

## Use the free Gemini tier instead of Claude

The hosted copy runs on Gemini. The code still uses Claude unless you choose Gemini. To use Google's Gemini API free tier in your own copy:

1. Open [Google AI Studio](https://aistudio.google.com/apikey) and create an API key in a project that shows **Free tier**. Do not set up billing. If Google asks for project verification, scan the QR code with your phone.
2. Add these two settings to `.env`, or to the Railway variables:

```bash
LLM_PROVIDER=gemini
GEMINI_API_KEY=your-key
```

3. Restart the server. The status page should say "The Gemini key is set".

`lib/gemini.js` translates between the call loop and Gemini, so the five shop tools and the guard against invented numbers work the same way. The default model is `gemini-3.5-flash-lite` with low thinking. On the free tier it allows 15 requests a minute and 500 a day. `gemini-helium` allows only 5 a minute and 20 a day, which a single call can use up, because each caller turn usually takes two requests. Change models with `GEMINI_MODEL`.

To stay inside the free limits, the server counts its own Gemini requests and keeps just under the per-minute limit. If Gemini is briefly overloaded it tries up to twice more. If the daily allowance is used up, it stops asking for ten minutes. If Gemini fails after a shop tool has already answered, the caller still hears that answer. Otherwise the caller hears a short, polite message that the records are unavailable.

On the free tier Google may use what is sent to improve its products, and reviewers may read it. Use made-up names and numbers on these calls. The callback phone number from the shop tool is hidden before it is sent to Gemini. Check your own limits in Google AI Studio. To go back to Claude, remove `LLM_PROVIDER`.

## Langfuse tracing

Retail Dost uses the official Langfuse JavaScript SDK (`@langfuse/tracing`, `@langfuse/otel`, and `@langfuse/client`) to record Gemini or Claude turns, shop tool calls, and two deterministic scores.

On the hosted Railway service, tracing is **enabled once** these variables are set on a free Langfuse Cloud project named **Retail Dost**. Anyone else running this repository can leave tracing off. Missing keys, empty keys, and the placeholders in `.env.example` keep tracing off. A tracing or score failure never hangs up a call and never changes the spoken answer.

Langfuse Hobby is free and does not need a credit card. This repository does not contain real Langfuse keys.

1. Create a free Hobby project named **Retail Dost** at [https://cloud.langfuse.com](https://cloud.langfuse.com). Do not add a card or a paid plan.
2. Copy the project's public key and secret key.
3. On Railway, open the Retail Dost service → **Variables** and add:

| Name | What to put |
| --- | --- |
| `LANGFUSE_PUBLIC_KEY` | The public key from Langfuse. Placeholder: `pk-lf-your-public-key` (tracing stays off). |
| `LANGFUSE_SECRET_KEY` | The secret key from Langfuse. Placeholder: `sk-lf-your-secret-key` (tracing stays off). |
| `LANGFUSE_HOST` | Primary host. Use `https://cloud.langfuse.com` for the EU cloud, or `https://us.cloud.langfuse.com` for the US region. |
| `LANGFUSE_BASE_URL` | Optional fallback, used only when `LANGFUSE_HOST` is unset. |

4. Redeploy or restart so the service reads the new variables. The start log then says `Langfuse tracing: on`.

Locally, the same names go in `.env`. Do not commit `.env`.

Traces use the call id as the session. Caller phone numbers, spoken phone digits, callback numbers, and API keys are stripped before anything is sent.

### Scores

These scores are computed from the turn itself. They do not call another model.

| Score | What it measures |
| --- | --- |
| `hindi_reply_match` | Recorded only when the caller spoke Hindi or Hinglish. `1` means the reply used the Hindi voice, Devanagari, or Hinglish cues. `0` means that caller got an English-only reply. |
| `reply_grounded` | `1` means the reply had no raw digits, a shop-fact question used a shop tool, and a fact-stating reply shared words with a tool result or was a safe fallback. `0` means a fact was asked or stated with no tool, or the reply contained a digit. |

### Trigger one live trace without a phone number

No Twilio number is active yet. The public `/demo` page stays on the zero-spend simulator. To produce one real Gemini trace and the two scores on the hosted service:

1. Confirm Railway already has `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, and the three Langfuse variables above.
2. Temporarily add `DEMO_ALLOW_LIVE_MODEL=true` on the Railway service and wait for the restart.
3. Send one guarded request:

```bash
curl -sS https://retail-dost-production.up.railway.app/api/simulate \
  -H 'content-type: application/json' \
  -d '{"text":"sofa ka stock kya hai?","sessionId":"langfuse-live-check","useLiveModel":true}'
```

4. Open the Langfuse project **Retail Dost**. You should see a `retail-dost-turn` trace with a Gemini `llm-call`, a `check_stock` tool, and the scores `hindi_reply_match` and `reply_grounded`.
5. Remove `DEMO_ALLOW_LIVE_MODEL` afterwards so public visitors cannot spend the Gemini free-tier quota.

This uses the free Gemini allowance. It does not place a phone call.

### Langfuse dashboard screenshot

![Langfuse trace for a live Hinglish stock question, with both scores marked True](docs/langfuse-trace.png)

*A live test on 30 December 2026 at 14:27 AEDT, recorded in Langfuse Cloud (EU) on the free Hobby plan. The Hinglish question "sofa ka stock kya hai?" produced the `retail-dost-turn` trace in 2.19 seconds. Under `assistant-turn`, the first `llm-call` (Gemini flash-lite) was followed by the `check_stock` tool and then a second `llm-call`. **`reply_grounded` = True** means the reply stayed within the shop tool and contained no digits. **`hindi_reply_match` = True** means the Hindi or Hinglish caller received a matching reply or the Hindi voice. The public demo continues to use the free simulator.*

## Change the shop catalogue

All shop facts live in **`data/store-data.json`**. Products have a price, a stock count, and an offer. Orders have a status and a delivery date. The store block has hours, the address, delivery rules, and the returns policy.

To change the sofa price:

1. Open `data/store-data.json`.
2. Find `"id": "P001"`.
3. Change `"price_aud": 899` to the new number. Use a number, not words.
4. Save the file. The next phone question reads it. You do not have to restart the local server.

Do not type prices into `lib/prompt.js`. If a price is only in the prompt, the model can drift. The tools read the JSON on every question, then turn the number into words (`899` becomes "eight hundred ninety-nine Australian dollars").

On Railway the shop file is part of the deployed build, so a catalogue change there needs a new deploy.

## Languages, voices, and limits

Checked against Twilio's Conversation Relay docs on **17 December 2026**:

- [ConversationRelay TwiML](https://www.twilio.com/docs/voice/twiml/connect/conversationrelay)
- [Picking a voice](https://www.twilio.com/docs/voice/conversationrelay/voice-configuration)
- [WebSocket messages](https://www.twilio.com/docs/voice/conversationrelay/websocket-messages)

Twilio does not use a bare `en` or `hi` code. This app configures:

| Caller | Code we speak with | Voice | Provider |
| --- | --- | --- | --- |
| English | `en-AU` (Sydney) | `9Ft9sm9dzvprPILZmLJl-v4` | ElevenLabs v4 |
| Hindi or Hinglish | `hi-IN` | `IvLWq57RKibBrqZGpQrC-v4` | ElevenLabs v4 |

Those voice ids are Twilio's published defaults for `en-AU` and `hi-IN`, with `-v4` added because Twilio recommends the ElevenLabs v4 model. Listening uses Deepgram `nova-3-general`, which is the speech model Twilio pairs with both languages.

The listener stays on `transcriptionLanguage="multi"` for the whole call. Twilio then sends `lang` on each finished sentence. In multi mode that tag is only `en` or `hi`, not `en-AU` or `hi-IN`. We map `en` to the Australian voice and `hi` to the Hindi voice.

Mid-call switching works like this:

- Each spoken reply sets `lang` on its **first** text token (`en-AU` or `hi-IN`). Both languages are declared in the TwiML `<Language>` elements, which is what Twilio requires before it will speak that code.
- The listener is **not** switched away from `multi`. If we switched the listener to only Hindi, the next English sentence would no longer be detected as English.
- One reply uses one voice. Twilio applies `lang` to the whole reply, not to individual words. A Hinglish sentence is spoken entirely by the Hindi voice. There is no Hinglish language code.
- Hinglish is often labelled `en` by the listener. We also look for Hindi words (such as "kya" or "hai") and for Devanagari script, and then use the Hindi voice anyway.

Other limits:

- ElevenLabs v4 does not support SSML breaks or a speed setting. Pauses come from commas and full stops.
- French, or any language other than English and Hindi, is spoken with the English voice. Only those two voices are configured.
- If you would rather use an Indian English accent, change the `en-AU` voice in `lib/config.js` to Twilio's `en-IN` default, `mCQMfsqGDT6IDkEKR20a-v4`. The shop is in Sydney, so the default is Australian English.
- Twilio can change default voice ids. If a call fails as soon as it connects, check the voice table in the docs above and update `lib/config.js`.
- The model is instructed to answer in Roman Hindi (Hinglish), not Devanagari, because that is easier for the voice to say.
- We wait until the full answer is ready before we speak. The Twilio sample streams word by word, which is faster, but a wrong number could already have been said. Short answers keep the wait small.
- If the model types a digit anyway, that sentence is not spoken. The caller hears a request to repeat the product or the order number.
- A fact question (price, stock, order, hours) is not answered from the model's memory. If it does not call a tool, the caller is asked to say the product or order number again.
- Each live phone call ends after 180 seconds. Fifteen seconds before that, Retail Dost says a short goodbye in the caller's language, English or Hinglish (also used for Hindi callers). Then it sends Twilio Conversation Relay's end message, and Twilio hangs up. Set `MAX_CALL_SECONDS` to a whole number from 1 to 14400 to change the limit; missing or invalid values use 180. `<Connect>` has no `timeLimit` attribute, so the server keeps this timer.
- One caller can place ten calls in ten minutes. Further calls hear a short message asking them to try again later. The browser preview of `/twiml` and the `/demo` page are not counted.
- Two callbacks saved at the exact same moment can overwrite each other. That is unlikely for a single demo line.
- Callbacks on Railway disappear on a new deploy unless you attach a disk.

## How a call moves

```mermaid
flowchart LR
  Caller["Caller (Phone / Judge /demo)"] -->|Voice / DTMF| Twilio["Twilio Voice + ConversationRelay<br/>Deepgram Nova-3 multi STT<br/>ElevenLabs v4 TTS (en-AU / hi-IN)"]
  Twilio <-->|"WSS /ws<br/>X-Twilio-Signature"| Server["Retail Dost Server (Railway Free)<br/>Node.js + Express + express-ws"]
  Server -->|Grounded tool loop| LLM["Gemini 3.5 Flash Lite<br/>(Free Tier, $0)"]
  Server <-->|5 JSON tools| Data["data/store-data.json<br/>+ callbacks.json"]
  Server -.->|Redacted traces & scores| Langfuse["Langfuse Cloud<br/>(Optional, Free Tier)"]
```

1. Twilio requests `POST /twiml`, which returns `<ConversationRelay>` configured with `en-AU` and `hi-IN` ElevenLabs v4 voices, Deepgram `nova-3-general` in `multi` language-detection mode, `interruptible="any"`, and `dtmfDetection="true"`.
2. Twilio opens `wss://your-host/ws` and signs the upgrade with `X-Twilio-Signature` (unsigned upgrades are rejected with HTTP 403).
3. The caller speaks. Conversation Relay sends a `prompt` message with the transcript and detected language tag. If the caller barges in, Conversation Relay sends an `interrupt` message with `utteranceUntilInterrupt`, and Retail Dost truncates the assistant turn to only what the caller actually heard.
4. Keypad shortcuts (`dtmf` messages) work at any time with zero LLM cost: press `0` for an instant staff callback offer, `1` to switch to Hindi/Hinglish, or `2` to switch to English.
5. For any price, stock, order, or store-policy question, the server enforces tool calling against `data/store-data.json` (returning spoken words, never raw digits) and streams the reply back one sentence at a time as `text` messages with `last` flags.

The tools are `check_stock`, `get_price`, `order_status`, `store_info`, and `request_callback`.

### Why Conversation Relay + Gemini Free Tier (and not Agent Connect or OpenAI)?

- **Conversation Relay vs. Twilio Agent Connect (TAC):** TAC is designed for pre-existing agents hosted on AWS Bedrock, Google Cloud Vertex, Azure, or OpenAI, which require cloud billing accounts or paid API tiers. Conversation Relay gives Retail Dost full control over zero-digit grounding, two-turn callback confirmation, barge-in truncation, and Hindi/Hinglish voice switching on Railway's free tier at **$0 total spend**.
- **Gemini 3.5 Flash Lite (Free Tier) vs. OpenAI / Anthropic paid APIs:** OpenAI Realtime/GPT and Anthropic Claude require paid API credits or a card. Gemini 3.5 Flash Lite runs on Google AI Studio's free tier with built-in per-minute rate limiting, 12-second timeout protection, and graceful spoken fallback to a staff callback if rate-limited.

## Run the checks

No Twilio account and no AI model key are required for this:

```bash
npm install
npm test
npm run eval
```

`npm run eval` runs 25 zero-spend scenarios: 10 end-to-end Conversation Relay scenarios (English, Hindi, Hinglish, mid-call language switching, two-turn callback confirmation, barge-in truncation, DTMF `0`/`1`/`2`, 429/timeout fallback, and the digit-leak guard) and prints a Langfuse-compatible scorecard (`reply_grounded`, `hindi_reply_match`, `no_digit_leak`, and latency). GitHub Actions runs `npm test`, `npm run eval`, and a secret-pattern check on every push and pull request.

Scenarios 11 to 25 cover the `/demo` judge simulator and the shop tools for Hindi and Hinglish: Devanagari product words (including the nukta spelling "सोफ़ा"), Devanagari order digits ("१०४२"), Roman Hindi such as "kab aayega", a returns question, and order 1042 with its delivery date.

### Measure reply latency

```bash
npm run latency -- --mock          # no key, checks the script with the stand-in model
npm run latency                    # needs GEMINI_API_KEY in .env; uses free-tier requests
npm run latency -- --repeat 2 --pace-ms 13000
```

`npm run latency` starts this server locally, plays eight fictional caller lines in English, Hinglish and Hindi over a local WebSocket that speaks the Conversation Relay protocol, and prints the time from the end of the caller's sentence to the first spoken text and to the end of the reply, with p50 and p95. It waits between turns to stay under the free limit of 15 Gemini requests a minute. Twilio's own speech recognition and playback add time on a real phone call.

The tests read the shop JSON directly (stock, price, orders, hours, callbacks), open a local WebSocket that pretends to be Conversation Relay with a stand-in model, and check the simulated caller, the `/api/simulate` live-model spend guard, the `/demo` page, and the optional Langfuse no-op path. They do not make a phone call, they do not spend API credit, and they do not call the real Langfuse service.

The optional Gemini adapter has its own checks, which use a local stand-in server:

```bash
npm run test:gemini
```

A real call still needs your Twilio number, a public `https` webhook, and `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY` with `LLM_PROVIDER=gemini`.

## If something goes wrong

| What you notice | What to try |
| --- | --- |
| The phone says an application error at once | The webhook URL is wrong, the server is not running, or the signature check rejected Twilio. Open the Twilio Console debugger (Monitor → Logs → Errors). For a first test, leave `TWILIO_AUTH_TOKEN` blank, or set `VALIDATE_TWILIO_SIGNATURE=false`, and try again. |
| The greeting plays, then it says it cannot reach the shop records | The model key (`GEMINI_API_KEY` or `ANTHROPIC_API_KEY`) is missing or was rejected, or the free Gemini limit was reached. Check the terminal. |
| You hear the greeting and then silence | ngrok or the host is asleep, or `DOMAIN` is still the example placeholder. |
| English answers use the Hindi voice, or the reverse | See the language limits above. Hinglish uses the Hindi voice on purpose. |
| A price sounds wrong | Edit `data/store-data.json`, restart, and ask again. The terminal shows the tool result. |
| Port 8000 is busy | Set `PORT=8001` in `.env`, restart, and point ngrok at 8001. |

## Files

| File | What it is |
| --- | --- |
| `start.sh` | One command to install, if needed, and start. |
| `index.js` | Starts the server. |
| `lib/server.js` | The status page, `/health`, `/demo`, `/api/simulate`, `/twiml`, and `/ws`. |
| `lib/twiml.js` | English and Hindi Conversation Relay settings. |
| `lib/session.js` | One phone call: prompts, tool use, and spoken replies. |
| `lib/gemini.js` | Optional Gemini free-tier model, used only with `LLM_PROVIDER=gemini`. |
| `lib/tracing.js` | Langfuse tracing and deterministic scores. Off unless real Langfuse keys are set. |
| `lib/tools.js` | Stock, price, order, store info, and callbacks. |
| `lib/speak.js` | Turns numbers from the shop file into words. |
| `lib/language.js` | Chooses the English or Hindi voice. |
| `lib/hinglish.js` | Says Hinglish clock times the Hindi way and keeps the assistant's voice consistent. |
| `lib/prompt.js` | The spoken style and the "do not invent numbers" rules. |
| `lib/config.js` | Voice ids and the greeting. |
| `data/store-data.json` | The fictional catalogue, orders, and shop rules. |
| `data/callbacks.json` | Created when someone asks for a callback. Not committed. |
| `.env.example` | The list of keys. Copy to `.env`. Langfuse lines are placeholders and keep tracing off. `LANGFUSE_HOST` is the primary host. |
| `Dockerfile` | Container build for the app. |
| `fly.toml` | Earlier Fly.io setup, kept for reference. Fly.io is not used now. |
| `railway.toml` | Railway build and health-check settings. |
| `lib/simulate.js` | Zero-spend simulated caller. Same shop tools, no Twilio and no paid model by default. |
| `public/demo.html` | Browser page for the simulated caller. |
| `scripts/demo.mjs` | `npm run demo`. |
| `scripts/eval.mjs` | `npm run eval`, the 25-scenario zero-spend eval suite. |
| `scripts/latency.mjs` | `npm run latency`, reply latency with p50 and p95. |
| `scripts/check_demo_browser.mjs` | Headless Chrome check of `/demo`, and the desktop and mobile screenshots. |
| `docs/demo-desktop.png`, `docs/demo-mobile.png` | Screenshots of the `/demo` page. |
| `checks/gemini.check.mjs` | Checks for the optional Gemini adapter against a local stand-in server. |
| `test/` | Checks for the tools, a mocked phone call, and the simulated caller. |
| `helpers/mock-llm.js` | Stand-in model used only by the tests. |
| `helpers/tracing-enabled-child.mjs` | Local mock used only by the Langfuse enabled-path test. |
| `vendor/twilio-conversation-relay-starter/` | The unchanged Twilio sample we started from. That sample still mentions OpenAI. Retail Dost itself uses Gemini or Claude. |

## Licence

Retail Dost is MIT. See `LICENSE`.

The vendored Twilio sample is the ISC licence declared in that sample's `package.json`. See `NOTICE`.
