# Retail Dost

Retail Dost answers the phone for **Dost Home Living**, a fictional furniture and home-goods shop in Parramatta, Sydney. A caller can speak **Hindi, English, or Hinglish** (Hindi and English mixed in one sentence). The assistant checks a shop file for stock, prices, and orders, and it can save a request for a staff member to call back.

Nothing in the shop file is a real customer, a real price, or a real address. Do not replace it with real customer data for a demo.

This project starts from Twilio's Node.js Conversation Relay sample, [ai-phone-agent-conversation-relay-javascript](https://github.com/twilio-samples/ai-phone-agent-conversation-relay-javascript) (commit `0ecf9a8`). There is no `twilio-samples` repository named exactly `conversation-relay`. A copy of the sample is in `vendor/twilio-conversation-relay-starter/`. See `NOTICE`.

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

The page loads without keys. A real phone call also needs the keys in the next step, and a public address Twilio can reach (ngrok, Fly.io, or Railway).

## What you need

1. **Node.js 18 or newer.** Check with `node -v`. If that fails, install Node from [https://nodejs.org](https://nodejs.org) (the LTS download).
2. **A Twilio account** and a phone number that can receive calls. Sign up at [https://www.twilio.com/try-twilio](https://www.twilio.com/try-twilio).
3. **An Anthropic API key**, from [https://console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys). This is the language service that writes the spoken answers. The shop numbers themselves come from the JSON file, not from the model's memory.

You do not need Docker on your laptop unless you are putting the app on Fly.io or Railway.

## Step 1. Add your keys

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

## Step 2. Start the server

```bash
./start.sh
```

You should see `Retail Dost is listening` and `Anthropic key: set`. Leave that window open. The shop page is [http://localhost:8000](http://localhost:8000). Health check: [http://localhost:8000/health](http://localhost:8000/health).

To stop it, click that window and press Ctrl+C.

## Step 3. Let Twilio reach your computer

Twilio's cloud cannot call `localhost`. Pick one of these.

### A. ngrok, for a practice call on your own computer

1. Install ngrok from [https://ngrok.com/download](https://ngrok.com/download) and sign in (`ngrok config add-authtoken ...`, shown on the ngrok dashboard).
2. In a **second** terminal:

```bash
ngrok http 8000
```

3. Copy the hostname from the Forwarding line. It looks like `1234abcd.ngrok.app`. No `https://`.
4. Put that hostname in `.env` as `DOMAIN=1234abcd.ngrok.app`.
5. Stop Retail Dost (Ctrl+C) and start it again with `./start.sh`, so it reads the new hostname.
6. Each time ngrok restarts, the hostname may change. Update `DOMAIN` and the Twilio webhook (Step 4) when it does.

### B. Fly.io, so the phone works when your laptop is closed

An always-on machine is not free. Fly shows the price before you confirm. Use ngrok if you only want a practice call.

1. Install the Fly command line: [https://fly.io/docs/flyctl/install/](https://fly.io/docs/flyctl/install/).
2. `fly auth login`
3. Open `fly.toml`. If the name `retail-dost` is taken, change `app = "retail-dost"` to something unique, such as `app = "dost-home-sushant"`.
4. From this folder:

```bash
fly deploy
```

5. Save the keys on Fly, not in the git history:

```bash
fly secrets set ANTHROPIC_API_KEY=your-key TWILIO_ACCOUNT_SID=your-sid TWILIO_AUTH_TOKEN=your-token VALIDATE_TWILIO_SIGNATURE=true
```

6. Leave `DOMAIN` unset. The app uses the `fly.dev` hostname on each request.
7. The webhook URL is `https://YOUR-APP-NAME.fly.dev/twiml`. Open `https://YOUR-APP-NAME.fly.dev/health` and you should see `"ok": true`.

`fly.toml` sets `min_machines_running = 1` and turns auto-stop off, so a judge can dial any time.

Callback requests are saved on the machine's disk. A new deploy can wipe them. To keep them, create a one-gigabyte volume and uncomment the mount at the bottom of `fly.toml`, then set `CALLBACKS_PATH=/data/callbacks.json`. Do not mount the volume over `/app/data`, or the shop catalogue will disappear.

```bash
fly volumes create dost_callbacks --region sin --size 1
```

### C. Railway

1. Create a project at [https://railway.com](https://railway.com) and deploy this folder with the Dockerfile (`railway.toml` already points at it).
2. In the service variables, set `ANTHROPIC_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `VALIDATE_TWILIO_SIGNATURE=true`. Leave `DOMAIN` blank.
3. Railway gives you a public URL. The webhook is `https://that-url/twiml`.
4. A free Railway project may sleep. The first call after a sleep can fail. For a judge who can call any time, use Fly with the always-on setting, or a Railway plan that stays awake.

This repository is not deployed anywhere. There are no live keys in it.

## Step 4. Point the Twilio number at the server

1. Open [console.twilio.com](https://console.twilio.com).
2. Go to **Phone Numbers → Manage → Active numbers**.
3. Click your voice number.
4. Under **Voice Configuration**, find **A call comes in**.
5. Choose **Webhook**.
6. Paste the URL:
   - ngrok: `https://1234abcd.ngrok.app/twiml`
   - Fly: `https://YOUR-APP-NAME.fly.dev/twiml`
   - Railway: `https://your-app.up.railway.app/twiml`
7. Set the method to **HTTP POST**.
8. Click **Save configuration**.

You can open that same URL in a browser. You should see XML that mentions `ConversationRelay`, `en-AU`, and `hi-IN`.

## Step 5. Call the number

You should hear a short Hinglish greeting from Retail Dost. Try:

- English: "How much is the pressure cooker?"
- English: "Do you have the recliner?"
- Hinglish: "Sofa ka price kya hai?"
- An order, spoken as digits: "Where is my order, one zero four two?"
- "What time are you open?"
- "What is your returns policy?"
- "Please ask someone to call Anita back about the recliner."

The assistant should read order **1042** as "one zero four two", then say it is out for delivery on Saturday twenty December, nine am to one pm. The other sample orders are 1057, 1063, and 1071.

Watch the terminal. Each tool lookup is printed there. Saved callbacks are in `data/callbacks.json` (that file is created on the first callback, and it is not committed).

## Change the shop catalogue

All shop facts live in **`data/store-data.json`**. Products have a price, a stock count, and an offer. Orders have a status and a delivery date. The store block has hours, the address, delivery rules, and the returns policy.

To change the sofa price:

1. Open `data/store-data.json`.
2. Find `"id": "P001"`.
3. Change `"price_aud": 899` to the new number. Use a number, not words.
4. Save the file. The next phone question reads it. You do not have to restart the local server.

Do not type prices into `lib/prompt.js`. If a price is only in the prompt, the model can drift. The tools read the JSON on every question, then turn the number into words (`899` becomes "eight hundred ninety-nine Australian dollars").

On Fly.io or Railway the shop file is copied into the image, so a catalogue change there needs a new deploy.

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
- Two callbacks saved at the exact same moment can overwrite each other. That is unlikely for a single demo line.
- Callbacks on Fly or Railway disappear on a new deploy unless you attach a disk. See the Fly volume note above.

## How a call moves

```text
Caller → Twilio Voice → Conversation Relay (listens and speaks)
                              ↕ WebSocket
                         this server → Anthropic, and the shop JSON tools
```

1. Twilio requests `POST /twiml`.
2. The XML tells Conversation Relay to open `wss://your-host/ws`.
3. The caller speaks. Conversation Relay sends a `prompt` message with the text and a language tag.
4. The server asks the model. For a price, a stock count, or an order, the model must call a tool. The tool reads `data/store-data.json` and returns words, not raw digits.
5. The server sends `text` tokens back. Conversation Relay speaks them.

The tools are `check_stock`, `get_price`, `order_status`, `store_info`, and `request_callback`.

## Run the checks

No Twilio account and no Anthropic key are required for this:

```bash
npm install
npm test
```

The tests read the shop JSON directly (stock, price, orders, hours, callbacks) and they open a local WebSocket that pretends to be Conversation Relay, with a stand-in model. They do not make a phone call and they do not spend API credit.

A real call still needs your Twilio number, a public `https` webhook, and `ANTHROPIC_API_KEY`.

## If something goes wrong

| What you notice | What to try |
| --- | --- |
| The phone says an application error at once | The webhook URL is wrong, the server is not running, or the signature check rejected Twilio. Open the Twilio Console debugger (Monitor → Logs → Errors). For a first test, leave `TWILIO_AUTH_TOKEN` blank, or set `VALIDATE_TWILIO_SIGNATURE=false`, and try again. |
| The greeting plays, then it says it cannot reach the shop records | `ANTHROPIC_API_KEY` is missing or was rejected. Check the terminal. |
| You hear the greeting and then silence | ngrok or the host is asleep, or `DOMAIN` is still the example placeholder. |
| English answers use the Hindi voice, or the reverse | See the language limits above. Hinglish uses the Hindi voice on purpose. |
| A price sounds wrong | Edit `data/store-data.json`, restart, and ask again. The terminal shows the tool result. |
| Port 8000 is busy | Set `PORT=8001` in `.env`, restart, and point ngrok at 8001. |

## Files

| File | What it is |
| --- | --- |
| `start.sh` | One command to install, if needed, and start. |
| `index.js` | Starts the server. |
| `lib/server.js` | The status page, `/health`, `/twiml`, and `/ws`. |
| `lib/twiml.js` | English and Hindi Conversation Relay settings. |
| `lib/session.js` | One phone call: prompts, Anthropic tool use, and spoken replies. |
| `lib/tools.js` | Stock, price, order, store info, and callbacks. |
| `lib/speak.js` | Turns numbers from the shop file into words. |
| `lib/language.js` | Chooses the English or Hindi voice. |
| `lib/prompt.js` | The spoken style and the "do not invent numbers" rules. |
| `lib/config.js` | Voice ids and the greeting. |
| `data/store-data.json` | The fictional catalogue, orders, and shop rules. |
| `data/callbacks.json` | Created when someone asks for a callback. Not committed. |
| `.env.example` | The list of keys. Copy to `.env`. |
| `Dockerfile` | How Fly.io and Railway run the app. |
| `fly.toml` | Fly.io, Singapore, always on. |
| `railway.toml` | Railway, using the same Dockerfile. |
| `test/` | Checks for the tools and a mocked phone call. |
| `helpers/mock-llm.js` | Stand-in model used only by the tests. |
| `vendor/twilio-conversation-relay-starter/` | The unchanged Twilio sample we started from. That sample still mentions OpenAI. Retail Dost itself uses Anthropic. |

## Licence

Retail Dost is MIT. See `LICENSE`.

The vendored Twilio sample is the ISC licence declared in that sample's `package.json`. See `NOTICE`.
