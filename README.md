# Dost Home Living

A public shop page for **Dost Home Living**, a fictional furniture and home-goods store in Parramatta, Sydney. It is an entry for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

The idea comes from [Retail Dost](https://github.com/sushant7631/retail-dost), a phone assistant for the same shop. This project is a website. It does not change that repository.

Every price, stock count, order status and store fact is in [`data/store-data.json`](data/store-data.json). The page, the assistant and the no-key demo all read that file. Nothing in it is a real customer, a real price or a real address.

## One command

You need Node.js 22 or newer.

```bash
./start.sh
```

Then open [http://127.0.0.1:8080/](http://127.0.0.1:8080/).

The server is the challenge skill's `scripts/serve_site.mjs`. It sends `Access-Control-Allow-Origin: *` on the public agent files, so another agent site can read them. `python3 -m http.server` can show the page, but it does not send that header.

On Windows, from this folder:

```powershell
node scripts/serve_site.mjs . --port 8080
```

## What the page does

- Shows the products, with English and Hindi names, price, stock, offer and a shop illustration.
- Shows the address, hours, delivery and returns from the shop file.
- Looks up one order when you type the full order number.
- Saves a staff callback in this browser. The shop file has no staff phone number, so the page does not invent one.
- Opens with the chat on the first screen. Instant demo mode answers at once from the shop file, in English, Hindi or Hinglish. No API key is needed.
- Offers a two-minute judge path: recliner stock, Hinglish sofa price, Hindi order 1042, opening hours, partial order 104, card-payment refusal, and staff callback.
- Shows which website actions ran, highlights the matching product card, and asks you to confirm a callback in the chat.
- Keeps **Open Agentic Web** collapsed, with the public files, the actions other agent sites may call, and the actions that stay on this page.
- Keeps **Advanced: Connect your own AI key** optional. Paste a key, select **Save and start**, and the same chat switches to the live AI model through the browser runtime. The default provider is hosted [Otari](https://otari.ai) with `alibaba/qwen3.8-flash`. You can pick another provider in that panel. **Use instant demo mode** clears the key.

The assistant replies in the visitor's language: English, Hindi in Devanagari, or Hinglish in Roman letters. Instant demo mode looks up facts in the shop file and runs the same page operations the live assistant uses: find a product, show it on the page, look up an order, read store facts, and save a callback after you confirm. With a key, the live assistant looks up facts with site actions. For an order, it asks for the full number and does not guess a nearby one. This page cannot take a card payment or change an order. When it is unsure, it offers a staff callback. Demo mode asks you to confirm a callback in the chat. With a key, the browser asks you to confirm before a callback is saved.

With a key, your messages and the shop facts the assistant reads go to the provider you chose. The key stays in this browser. On `127.0.0.1` the runtime also keeps the key in a cookie that other local pages can read, so use a key with a low spending limit. Afterwards, select **Use instant demo mode** and close the tab.

## Agent network

The published network is `dost_home_living`. Its URL is the folder that holds `agent-manifest.json`, then that name, for example `https://your-site.example/dost_home_living`.

Two agents:

- `dost_assistant` talks to the visitor.
- `shop_desk` looks up stock, price, orders and store facts.

Site actions:

| Action | Effect | What it does |
| --- | --- | --- |
| `get_shop_state` | read | Products and store facts. It does not list every order. |
| `find_product` | read | Price, stock and offer for a product name or id. |
| `look_up_order` | write | One order, only when the full number matches. |
| `get_store_info` | read | Hours, address, delivery or returns. |
| `show_product` | write | Highlights a product card on the page. |
| `request_callback` | irreversible | Saves a callback after the visitor confirms. |

Other agent sites can call this network. They get the public catalogue and store reads from `bridge/bridge-actions.js`. Order lookup and callbacks stay on this page. Those public reads are shared with any site, because they show only what this page already shows.

This site does not call other agent sites.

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

## Tests

```bash
node --test "tests/*.test.mjs"
node scripts/build_network.mjs dost_home_living.hocon --manifest agent-manifest.json --check
```

To run the official conformance check, clone [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) and, with this site already running:

```bash
node conformance/check_site.mjs http://127.0.0.1:8080/ --local-site
```

## Hosting

Upload this folder to any static HTTPS host. Set the CORS header on the public files listed above. Then open the site URL. The owner deploys it; this repository does not publish itself.

There are no API keys in this repository.
