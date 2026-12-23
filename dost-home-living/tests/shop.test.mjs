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

test("language choice", () => {
  assert.equal(Language.replyLanguage("What is the price?"), "en");
  assert.equal(Language.replyLanguage("sofa kitne ka hai?"), "hinglish");
  assert.equal(Language.replyLanguage("कीमत क्या है?"), "hi");
});
