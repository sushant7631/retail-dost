# Dost Home Living

**Live site:** [https://sushant7631.github.io/retail-dost/](https://sushant7631.github.io/retail-dost/)

An Open Agentic Web shop page that people and AI agents can ask about stock, prices, orders and delivery, in English, Hindi or Hinglish. It runs as static files in the browser, with no backend server.

Dost Home Living is a **fictional** furniture and home-goods store in Parramatta, Sydney. Every product, price, order and address is sample data. This is an entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

## Try it

No API key, account or sign-up is needed.

1. Open the [live site](https://sushant7631.github.io/retail-dost/).
2. Under **Ask Dost Home Living**, click the numbered prompts:
   1. Recliner stock and price (English)
   2. `sofa kitne ka hai?` (Hinglish: "How much is the sofa?")
   3. `ऑर्डर 1042 का स्टेटस क्या है?` (Hindi: "What is the status of order 1042?")
   4. Opening hours
   5. Partial order 104, which is refused
   6. Card payment refusal
   7. Demo staff callback, which asks you to confirm before saving
3. Watch the action badges under each reply and the **Live website actions** rail.
4. Open **Open Agentic Web · discovery and capabilities** to see the public agent files and what other agent sites may call.

## Results

| Check | Result |
| --- | --- |
| Official Open Agentic Web conformance checker on the live site | 27/27 PASS with `--scripted-only` (the real-model check was skipped) |
| Site tests (`tests/*.test.mjs`: shop and connections) | 28/28 PASS |
| Hosting | Free GitHub Pages, $0 |

## How it works

```text
Visitor (English, Hindi, Hinglish)
  |
  v
On-page chat
  |-- Instant demo mode (default): scripted reader of the shop file, no key
  '-- Optional own key (BYOK): browser runtime -> dost_assistant -> shop_desk
  |
  v
6 website actions (site-actions.js)
  |
  v
data/store-data.json

Other agent site -> agent-manifest.json -> bridge/action-bridge.html -> 3 public reads only
Live AI assistant -> consent card -> partner sites: Lingo Bridge, RecallDesk, VoiceLoom
```

Every price, stock count, order status and store fact is in [`data/store-data.json`](data/store-data.json). The page, the demo mode and the agent network all read that file.

## Cost and AI keys

- The site is hosted for free on GitHub Pages. There are no API keys in this repository.
- **Instant demo mode** is the default. It is a scripted reader of the shop file that runs the same website actions as the agent network. It is not a language model.
- **The live AI model is optional (BYOK).** Open **Advanced: Connect your own AI key**, paste a key and select **Save and start**. The same chat then runs the live two-agent network through the browser runtime. The default provider is hosted [Otari](https://otari.ai) with `alibaba/qwen3.8-flash`, and you can pick another provider. Some providers may bill you.
- With a key, your messages and the shop facts the assistant reads go to the provider you chose. The key stays in this browser. On `127.0.0.1` the runtime also keeps the key in a cookie that other local pages can read, so use a key with a low spending limit. Afterwards, select **Use instant demo mode** and close the tab.

## Safety rules

- Facts come from the shop file. The assistant is told not to invent a price, stock level or order status.
- Order lookup needs the full order number. A partial number is refused.
- The page cannot take a card payment or change an order. It offers a staff callback instead.
- A callback is saved only after the visitor confirms. In demo mode the confirmation is in the chat; with a key, the browser asks. A saved callback stays in the browser and is not sent to anyone.

## Agent network

The published network is `dost_home_living`. Its URL is the folder that holds `agent-manifest.json`, followed by that name:

```text
https://sushant7631.github.io/retail-dost/dost_home_living
```

Two agents:

- `dost_assistant` talks to the visitor.
- `shop_desk` looks up stock, price, orders and store facts.

Site actions:

| Action | Effect | Other agent sites | What it does |
| --- | --- | --- | --- |
| `get_shop_state` | read | Public | Products and store facts. It does not list every order. |
| `find_product` | read | Public | Price, stock and offer for a product name or id. |
| `get_store_info` | read | Public | Hours, address, delivery or returns. |
| `look_up_order` | write | This page only | One order, only when the full number matches. |
| `show_product` | write | This page only | Highlights a product card on the page. |
| `request_callback` | irreversible | This page only | Saves a callback after the visitor confirms. |

Other agent sites reach the three public reads through [`bridge/bridge-actions.js`](bridge/bridge-actions.js). Those reads are shared with any site because they show only what this page already shows. This site calls three partner agent sites, only after the visitor agrees (see "Linked sites").

## Linked sites

Dost Home Living declares three partner agent sites, all other entries on the challenge's public [Connections map](https://worldwideagenticweb.org/connections-map). They are declared in the official format: each partner's exact network URL is in `dost_assistant`'s `tools`, its origin is in `allowed_peers` in `agent-manifest.json`, `peer_policy.mode` stays `"closed"`, and `link_labels` in the `.hocon` names each partner on the consent card.

| Partner | Network URL | Why it helps a shopper |
| --- | --- | --- |
| Lingo Bridge | https://lingo-bridge-271272218381.us-central1.run.app/lingo_bridge | Translates text across 8 languages (not Hindi). |
| RecallDesk | https://recalldesk-webin.pages.dev/recall_desk | Checks US federal product recalls, including furniture. |
| VoiceLoom | https://linhnguyen-gt.github.io/voiceloom/voiceloom | Accessibility layouts for voice, switch control and high contrast. |

Consent and privacy:

- **Live AI mode (optional own key).** The assistant asks a partner only when the visitor asks for something the shop does not do. Before any contact, the runtime's consent card shows the partner's label, its host and the first 140 characters of the request. The assistant is told to keep requests short and never to put names, emails, phone numbers or booking codes in them. The runtime does not filter the request, so the visitor checks it on the card. If the visitor declines, nothing is fetched.
- **Instant demo mode (default, no key).** The scripted demo never contacts a partner.
- **"Connected agent sites" panel.** Each **Check** button opens a consent card that names the external site and says what will be shared. Only after **Agree and check** does the page read that partner's public `agent-manifest.json`, with no cookies and no referrer. **Don't contact** or Escape sends nothing.
- The partner links are also returned by `get_shop_state`, so the assistant can give a visitor the partner's page.

## Call this network

Other agent sites call `https://sushant7631.github.io/retail-dost/dost_home_living`. The page section **For other agent sites: call this network** gives the URL, the three shared reads and example requests. Check it with the official script:

```bash
node SKILL_DIR/scripts/check_partner.mjs https://sushant7631.github.io/retail-dost/dost_home_living
```

## Run it locally

You need Node.js 22 or newer. From this folder:

```bash
./start.sh
```

Then open [http://127.0.0.1:8080/](http://127.0.0.1:8080/). On Windows, run `node scripts/serve_site.mjs . --port 8080`.

The server is the challenge skill's `scripts/serve_site.mjs`. It sends `Access-Control-Allow-Origin: *` on the public agent files, so another agent site can read them. `python3 -m http.server` can show the page, but it does not send that header.

## Tests and conformance

Run the shop tests and check that the generated agent files are current:

```bash
node --test "tests/*.test.mjs" && node scripts/build_network.mjs dost_home_living.hocon --manifest agent-manifest.json --check
```

To run the official conformance check against the live site, clone [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) and run this from that clone:

```bash
node conformance/check_site.mjs https://sushant7631.github.io/retail-dost/ --scripted-only
```

`--scripted-only` uses the checker's scripted stand-in model. Add `--chrome <path>` if it cannot find Chrome. To check a local copy instead, start the site and run `node conformance/check_site.mjs http://127.0.0.1:8080/ --local-site --scripted-only`. A local run warns about HTTPS.

## Where to read the code

- [`dost_home_living.hocon`](dost_home_living.hocon): the two agents and their rules.
- [`site-actions.js`](site-actions.js): the six website actions.
- [`bridge/bridge-actions.js`](bridge/bridge-actions.js): what other agent sites may call.
- [`agent-manifest.json`](agent-manifest.json): the public description other agents read.
- [`data/store-data.json`](data/store-data.json): the fictional shop data.

## Public files

Serve these with `Access-Control-Allow-Origin: *`:

- `agent-manifest.json`
- `dost_home_living.network.json`
- `links.json`
- `agent-mcp.json`
- `.well-known/nsdeploy.json`
- `.well-known/nsdeploy-agent.json`

Also serve `runtime/sandbox-worker.js` with:

```text
Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'
```

Do not send `X-Frame-Options` or a `frame-ancestors` policy for `bridge/`. Callers load `bridge/action-bridge.html` in a hidden frame.

`_headers` is for Netlify and similar hosts. `.htaccess` is for Apache. Use HTTPS in production.

The network source is `dost_home_living.hocon`. After you edit it or the manifest, rebuild:

```bash
node scripts/build_network.mjs dost_home_living.hocon --manifest agent-manifest.json
```

Do not edit `dost_home_living.network.json`, `agent-mcp.json`, `.well-known/` or the two generated files in `bridge/` by hand.

## Runtime

`runtime/` is the browser runtime from the [agentify-website skill](https://github.com/cognizant-ai-labs/agentic-web/tree/main/skills/agentify-website/runtime), copied unchanged. It is nsdeploy's runtime with the skill's edits. Its licence is Apache 2.0, in `runtime/LICENSE.txt`. The rest of this project is MIT, in `LICENSE`.

## Hosting

The live site is published on GitHub Pages from the [`gh-pages`](https://github.com/sushant7631/retail-dost/tree/gh-pages) branch. The source is in the [`dost-home-living`](https://github.com/sushant7631/retail-dost/tree/dost-home-living-web/dost-home-living) folder of the `dost-home-living-web` branch.

To host a copy elsewhere, upload this folder to any static HTTPS host and set the CORS header on the public files listed above.

## Limitations

- Demo mode is scripted and covers the shop's common questions, not open-ended conversation.
- The conformance result above does not include a real-model request.
- The data is a fixed sample file, not a live inventory or order feed.
- Hindi replies still show some product names and order status words in English.
- Callbacks are for demonstration and are not sent anywhere.

## Origin

The idea comes from Retail Dost, a phone assistant for the same fictional shop, which lives on the default branch of this repository. Dost Home Living is a separate website project on its own branch.
