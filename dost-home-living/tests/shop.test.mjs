// Shop lookups. These tests read data/store-data.json and never call a model.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Shop } from "../js/shop.js";
import { DemoChat } from "../js/demo-chat.js";
import { Language } from "../js/language.js";

const data = JSON.parse(await readFile(new URL("../data/store-data.json", import.meta.url), "utf8"));

test("store facts match the shop file", () => {
  const shop = new Shop(data);
  assert.equal(shop.store().name, data.store.name);
  assert.equal(shop.store().address, data.store.address);
  assert.equal(shop.store().hours, data.store.hours);
  assert.equal(shop.products().length, data.products.length);
});

test("recliner price and stock come from the shop file", () => {
  const shop = new Shop(data);
  const found = shop.findProducts("recliner armchair");
  assert.equal(found.ok, true);
  assert.equal(found.matches.length, 1);
  const product = data.products.find((item) => item.id === "P004");
  assert.equal(found.matches[0].price_aud, product.price_aud);
  assert.equal(found.matches[0].stock, product.stock);
  assert.equal(found.matches[0].offer, product.offer);
});

test("a short order number is refused", () => {
  const shop = new Shop(data);
  const result = shop.lookUpOrder("104");
  assert.equal(result.ok, false);
  assert.equal(result.needsConfirmation, true);
  assert.equal(result.order, null);
});

test("order 1042 returns the shop file status", () => {
  const shop = new Shop(data);
  const result = shop.lookUpOrder("1042");
  const order = data.orders.find((item) => item.order_no === "1042");
  assert.equal(result.ok, true);
  assert.equal(result.order.status, order.status);
  assert.equal(result.order.delivery_date, order.delivery_date);
  assert.equal(result.order.delivery_date, "Friday 26 February 2027");
  assert.equal(result.order.item, order.item);
});

test("an unknown full order number is not replaced", () => {
  const shop = new Shop(data);
  const result = shop.lookUpOrder("1099");
  assert.equal(result.ok, false);
  assert.equal(result.order, null);
});

test("demo answers in English, Hindi and Hinglish from the shop file", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const product = data.products.find((item) => item.id === "P001");
  const english = demo.answer("How much is the sofa?");
  assert.match(english, new RegExp(`\\$${product.price_aud}`));
  const hinglish = demo.answer("sofa kitne ka hai?");
  assert.match(hinglish, /keemat/);
  assert.match(hinglish, new RegExp(`\\$${product.price_aud}`));
  const hindi = demo.answer("ऑर्डर 1042 का स्टेटस क्या है?");
  const order = data.orders.find((item) => item.order_no === "1042");
  assert.match(hindi, /1042/);
  assert.match(hindi, new RegExp(order.status));
});

test("default no-key chat answers recliner stock and price in English", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const product = data.products.find((item) => item.id === "P004");
  const reply = demo.answer("Is the recliner armchair in stock, and what does it cost?");
  assert.match(reply, /recliner armchair/i);
  assert.match(reply, new RegExp(`\\$${product.price_aud}`));
  assert.match(reply, /out of stock/i);
  assert.doesNotMatch(reply, /API key/i);
});

test("Hinglish sofa price comes from the shop file", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const product = data.products.find((item) => item.id === "P001");
  const reply = demo.answer("sofa kitne ka hai?");
  assert.match(reply, /keemat/);
  assert.match(reply, new RegExp(`\\$${product.price_aud}`));
});

test("Hindi full order lookup returns the shop file status", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const order = data.orders.find((item) => item.order_no === "1042");
  const reply = demo.answer("ऑर्डर 1042 का स्टेटस क्या है?");
  assert.match(reply, /1042/);
  assert.match(reply, new RegExp(order.status));
});

test("a partial order number is refused and never guessed", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const reply = demo.answer("order 104");
  assert.match(reply, /full order number/i);
  assert.match(reply, /will not guess/i);
  assert.doesNotMatch(reply, /out for delivery/i);
});

test("card payment and order edits are refused and offer a staff callback", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const reply = demo.answer("Can you change my order and take a card payment?");
  assert.match(reply, /cannot take a card payment/i);
  assert.match(reply, /change an order/i);
  assert.match(reply, /staff callback/i);
  assert.doesNotMatch(reply, /full order number, digit/i);
  assert.doesNotMatch(reply, /Please give the full order number/i);
});

test("opening hours come from the shop file", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const reply = demo.answer("When is the shop open?");
  assert.match(reply, new RegExp(data.store.hours.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("staff callback asks for confirmation before saving", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  assert.match(demo.answer("Please ask a staff member to call me back."), /name/i);
  assert.match(demo.answer("Priya"), /phone/i);
  const confirm = demo.answer("0412 000 000");
  assert.match(confirm, /yes/i);
  assert.equal(shop.latestCallback(), null);
  const saved = demo.answer("yes");
  assert.match(saved, /Priya/);
  assert.equal(shop.latestCallback().name, "Priya");
});

test("demo turns record the website actions that ran", () => {
  const shop = new Shop(data);
  const demo = new DemoChat(shop);
  const recliner = demo.respond("Is the recliner armchair in stock, and what does it cost?");
  assert.equal(recliner.highlightId, "P004");
  assert.deepEqual(recliner.actions.map((action) => action.name), ["get_shop_state", "find_product", "show_product"]);
  const order = demo.respond("ऑर्डर 1042 का स्टेटस क्या है?");
  assert.equal(order.actions[0].name, "look_up_order");
  const hours = demo.respond("When is the shop open?");
  assert.equal(hours.actions[0].name, "get_store_info");
  const partial = demo.respond("order 104");
  assert.equal(partial.actions[0].name, "look_up_order");
  const payment = demo.respond("Can you change my order and take a card payment?");
  assert.equal(payment.actions.some((action) => action.name === "look_up_order"), false);
  demo.respond("Please ask a staff member to call me back.");
  demo.respond("Priya");
  const waiting = demo.respond("0412 000 000");
  assert.equal(waiting.confirm, true);
  const saved = demo.respond("yes");
  assert.equal(saved.actions[0].name, "request_callback");
});

test("language choice", () => {
  assert.equal(Language.replyLanguage("What is the price?"), "en");
  assert.equal(Language.replyLanguage("sofa kitne ka hai?"), "hinglish");
  assert.equal(Language.replyLanguage("कीमत क्या है?"), "hi");
});

const QUICK_PROMPTS = [
  "Is the recliner armchair in stock, and what does it cost?",
  "sofa kitne ka hai?",
  "ऑर्डर 1042 का स्टेटस क्या है?",
  "When is the shop open?",
  "order 104",
  "Can you change my order and take a card payment?",
  "Please ask a staff member to call me back.",
];

const HOURS_REPLY = `Dost Home Living is open ${data.store.hours}.`;

function expectedQuickReply(prompt) {
  if (prompt === QUICK_PROMPTS[0]) {
    return /recliner armchair \(P004\) costs \$499[\s\S]*out of stock/i;
  }
  if (prompt === QUICK_PROMPTS[1]) {
    return /3-seater fabric sofa \(P001\) ki keemat \$899/i;
  }
  if (prompt === QUICK_PROMPTS[2]) {
    return /ऑर्डर 1042[\s\S]*out for delivery/;
  }
  if (prompt === QUICK_PROMPTS[3]) {
    return new RegExp(HOURS_REPLY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  }
  if (prompt === QUICK_PROMPTS[4]) {
    return /full order number[\s\S]*will not guess/i;
  }
  if (prompt === QUICK_PROMPTS[5]) {
    return /cannot take a card payment[\s\S]*staff callback/i;
  }
  return /staff callback[\s\S]*name/i;
}

function assertDistinctPromptReply(prompt, reply) {
  assert.match(reply, expectedQuickReply(prompt));
  if (prompt !== QUICK_PROMPTS[3]) {
    assert.notEqual(reply, HOURS_REPLY);
    assert.doesNotMatch(reply, /is open Monday to Saturday/i);
  }
}

test("all 7 quick-test prompts return distinct answers in order", () => {
  const demo = new DemoChat(new Shop(data));
  const replies = QUICK_PROMPTS.map((prompt) => demo.answer(prompt));
  assert.equal(new Set(replies).size, QUICK_PROMPTS.length);
  QUICK_PROMPTS.forEach((prompt, index) => assertDistinctPromptReply(prompt, replies[index]));
});

test("quick-test prompts stay distinct when asked hours first and in reverse", () => {
  const hoursFirst = [QUICK_PROMPTS[3], QUICK_PROMPTS[0], QUICK_PROMPTS[1], QUICK_PROMPTS[2], QUICK_PROMPTS[4], QUICK_PROMPTS[5], QUICK_PROMPTS[6]];
  const reverse = [...QUICK_PROMPTS].reverse();
  for (const order of [hoursFirst, reverse]) {
    const demo = new DemoChat(new Shop(data));
    const replies = order.map((prompt) => demo.answer(prompt));
    order.forEach((prompt, index) => assertDistinctPromptReply(prompt, replies[index]));
  }
});

test("a callback in progress does not trap later shop questions", () => {
  const demo = new DemoChat(new Shop(data));
  assert.match(demo.answer(QUICK_PROMPTS[6]), /name/i);
  assertDistinctPromptReply(QUICK_PROMPTS[1], demo.answer(QUICK_PROMPTS[1]));
  assertDistinctPromptReply(QUICK_PROMPTS[3], demo.answer(QUICK_PROMPTS[3]));
  assertDistinctPromptReply(QUICK_PROMPTS[0], demo.answer(QUICK_PROMPTS[0]));
});

test("free-text English, Hinglish and Hindi questions do not fall back to hours", () => {
  const demo = new DemoChat(new Shop(data));
  const english = demo.answer("How much is the sofa?");
  assert.match(english, /\$899/);
  assert.doesNotMatch(english, /is open Monday/i);
  const hinglish = demo.answer("recliner kitne ka hai?");
  assert.match(hinglish, /\$499/);
  assert.doesNotMatch(hinglish, /is open Monday/i);
  const hindi = demo.answer("सोफा की कीमत क्या है?");
  assert.match(hindi, /\$899/);
  assert.doesNotMatch(hindi, /is open Monday/i);
});

test("product-card ask strings return that product, not opening hours", () => {
  const demo = new DemoChat(new Shop(data));
  for (const product of data.products) {
    const reply = demo.answer(`Is the ${product.name_en} in stock, and what does it cost?`);
    assert.match(reply, new RegExp(product.name_en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(reply, new RegExp(`\\$${product.price_aud}`));
    assert.doesNotMatch(reply, /is open Monday/i);
  }
});

test("order 1042 chat answers show the updated delivery date", () => {
  const demo = new DemoChat(new Shop(data));
  for (const question of ["when will order 1042 arrive?", "order 1042 kab aayega?", "ऑर्डर 1042 का स्टेटस क्या है?"]) {
    const reply = demo.answer(question);
    assert.match(reply, /Friday 26 February 2027/);
    assert.doesNotMatch(reply, /20 December/);
  }
});
