// Checks the partner connections declared for the Connections map.
// These tests read the site's files and never contact a partner or a model.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PARTNERS, partnerLinks } from "../js/partners.js";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const manifest = JSON.parse(await read("agent-manifest.json"));
const network = JSON.parse(await read("dost_home_living.network.json"));
const front = network.tools.find((tool) => tool.name === "dost_assistant");

test("three partner networks are declared in the front agent's tools", () => {
  assert.equal(PARTNERS.length, 3);
  for (const partner of PARTNERS) {
    assert.ok(front.tools.includes(partner.network), `${partner.label} is missing from tools`);
    assert.equal(network.link_labels[partner.network], partner.label);
  }
});

test("only the partner origins are allowed, and the peer policy stays closed", () => {
  assert.deepEqual([...manifest.allowed_peers].sort(), PARTNERS.map((p) => p.origin).sort());
  assert.equal(manifest.peer_policy.mode, "closed");
  assert.deepEqual(manifest.linking.imports, []);
});

test("the front agent keeps the partner rules and never sends personal details", () => {
  assert.match(front.instructions, /\{partner_rules\}/);
  const rules = network.commondefs.replacement_strings.partner_rules;
  assert.match(rules, /after the visitor agrees on a card/);
  assert.match(rules, /Never put names, emails, phone numbers or booking codes in a request/);
  assert.match(rules, /website_get_shop_state/);
});

test("partner requests are short, fixed, and hold no personal details", () => {
  for (const partner of PARTNERS) {
    assert.ok(partner.request.length < 140, `${partner.label} request is too long for the consent card`);
    assert.doesNotMatch(partner.request, /@|\d{6,}/);
    assert.equal(new URL(partner.network).origin, partner.origin);
  }
});

test("the page lists each partner with a check button and a result box", async () => {
  const html = await read("index.html");
  for (const partner of PARTNERS) {
    assert.ok(html.includes(`data-partner-check="${partner.id}"`), `${partner.label} button missing`);
    assert.ok(html.includes(`id="partner-result-${partner.id}"`), `${partner.label} result missing`);
    assert.ok(html.includes(partner.page), `${partner.label} page link missing`);
  }
  assert.match(html, /https:\/\/sushant7631\.github\.io\/retail-dost\/dost_home_living/);
});

test("the connections panel contacts a partner only after the visitor agrees", async () => {
  const source = await read("js/connections.js");
  const consentAt = source.indexOf("await ConnectionsPanel.showConsentCard(partner)");
  const declineAt = source.indexOf("if (!agreed)");
  const fetchAt = source.indexOf("await fetch(partner.manifest");
  assert.ok(consentAt > 0 && declineAt > consentAt && fetchAt > declineAt);
  assert.match(source, /credentials: "omit"/);
  // No fetch happens when the page loads.
  const startBody = source.slice(source.indexOf("static start()"), source.indexOf("static async checkWithConsent"));
  assert.doesNotMatch(startBody, /fetch\(/);
});

test("partner links are public page links only", () => {
  for (const link of partnerLinks()) {
    assert.deepEqual(Object.keys(link).sort(), ["about", "name", "network", "page", "topic"]);
    assert.match(link.page, /^https:\/\//);
  }
});
