import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { aud, digitsSpoken, numberToWords, speakAddress, speakProse } from '../lib/speak.js';
import { executeTool, loadStore } from '../lib/tools.js';

const store = loadStore();

function noDigits(text) {
  assert.equal(/\d/.test(text), false, `digits leaked into: ${text}`);
}

test('number words match the shop prices', () => {
  assert.equal(numberToWords(0), 'zero');
  assert.equal(numberToWords(7), 'seven');
  assert.equal(numberToWords(84), 'eighty-four');
  assert.equal(numberToWords(899), 'eight hundred ninety-nine');
  assert.equal(numberToWords(1299), 'one thousand two hundred ninety-nine');
  assert.equal(numberToWords(499), 'four hundred ninety-nine');
  assert.equal(digitsSpoken('1042'), 'one zero four two');
  assert.equal(digitsSpoken('+61412000111'), 'six one four one two zero zero zero one one one');
  assert.equal(speakProse('$499'), 'four hundred ninety-nine Australian dollars');
  assert.equal(speakProse('31%'), 'thirty-one percent');
  assert.equal(speakProse('9am to 1pm'), 'nine am to one pm');
  assert.equal(speakProse('20km'), 'twenty kilometres');
  assert.equal(speakProse('30-day'), 'thirty-day');
  assert.match(speakAddress('Shop 12, 45 Church Street, Parramatta NSW 2150'), /two one five zero/);
  assert.equal(/\d/.test(speakAddress(store.store.address)), false);
});

test('every product price and stock comes from the JSON file', () => {
  assert.equal(store.products.length, 10);
  assert.equal(store.store.name, 'Dost Home Living');
  for (const product of store.products) {
    const price = executeTool('get_price', { query: product.name_en });
    const stock = executeTool('check_stock', { query: product.id });
    noDigits(price);
    noDigits(stock);
    assert.match(price, new RegExp(aud(product.price_aud)));
    if (Number(product.was_aud) !== Number(product.price_aud)) {
      assert.match(price, new RegExp(aud(product.was_aud)));
    } else {
      assert.equal(price.includes('earlier price'), false);
    }
    assert.match(price, /Australian dollars/);
    if (Number(product.stock) <= 0) {
      assert.match(stock, /Out of stock/);
      assert.match(stock, /Zero available/);
    } else {
      const words = numberToWords(product.stock);
      const labelled = words.charAt(0).toUpperCase() + words.slice(1);
      assert.match(stock, new RegExp(`${labelled} available`));
    }
    if (product.offer) assert.match(stock, new RegExp(speakProse(product.offer).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

test('sofa stock and pressure cooker price are the file values', () => {
  const stock = executeTool('check_stock', { query: 'sofa' });
  assert.match(stock, /three-seater fabric sofa/i);
  assert.match(stock, /Seven available/);
  assert.match(stock, /thirty-one percent/);
  noDigits(stock);

  const price = executeTool('get_price', { query: 'pressure cooker' });
  assert.match(price, /eighty-nine Australian dollars/);
  assert.match(price, /one hundred nineteen Australian dollars/);
  assert.match(price, /twenty-five percent/);
  noDigits(price);
});

test('recliner is out of stock and an unknown product has no price', () => {
  const recliner = executeTool('check_stock', { query: 'recliner kursi' });
  assert.match(recliner, /Out of stock/);
  assert.match(recliner, /twenty January/);
  noDigits(recliner);

  const missing = executeTool('get_price', { query: 'diamond throne' });
  assert.match(missing, /No product matched/);
  assert.equal(missing.includes('Australian dollars'), false);
  noDigits(missing);
});

test('bed matches two products and does not pick one price', () => {
  const stock = executeTool('check_stock', { query: 'bed' });
  assert.match(stock, /queen bed frame/i);
  assert.match(stock, /bedsheet/i);
  assert.match(stock, /Which one do they mean/);
  noDigits(stock);
});

test('order status reads the number digit by digit', () => {
  assert.equal(store.orders.length, 4);
  const spoken = {
    1042: /one zero four two/,
    1057: /one zero five seven/,
    1063: /one zero six three/,
    1071: /one zero seven one/,
  };
  for (const order of store.orders) {
    const result = executeTool('order_status', { order_no: ` ${order.order_no} ` });
    noDigits(result);
    assert.match(result, spoken[order.order_no]);
    assert.match(result, new RegExp(order.status.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(result, new RegExp(speakProse(order.delivery_date)));
  }

  const delivery = executeTool('order_status', { order_no: '1042' });
  assert.match(delivery, /Status: packed/);
  assert.match(delivery, /Friday twenty-six February two thousand twenty-seven/);
  assert.match(delivery, /nine am to one pm/);

  const delayed = executeTool('order_status', { order_no: '1 0 7 1' });
  assert.match(delayed, /delayed at supplier/);
  assert.match(delayed, /text to confirm/);

  const missing = executeTool('order_status', { order_no: '9999' });
  assert.match(missing, /No order matched/);
  assert.equal(missing.includes('one zero four two'), false);
});

test('store info speaks hours, address, returns, and delivery from the file', () => {
  const hours = executeTool('store_info', { topic: 'hours' });
  assert.match(hours, /Dost Home Living/);
  assert.match(hours, /nine am/);
  assert.match(hours, /six pm/);
  assert.match(hours, /Sunday/);
  assert.match(hours, /ten am/);
  assert.match(hours, /four pm/);
  noDigits(hours);

  const address = executeTool('store_info', { topic: 'address' });
  assert.match(address, /Parramatta/);
  assert.match(address, /Church Street/);
  assert.match(address, /two one five zero/);
  noDigits(address);

  const returns = executeTool('store_info', { topic: 'returns' });
  assert.match(returns, /thirty-day/);
  assert.match(returns, /forty-nine Australian dollars/);
  noDigits(returns);

  const delivery = executeTool('store_info', { topic: 'delivery' });
  assert.match(delivery, /twenty kilometres/);
  assert.match(delivery, /four hundred ninety-nine Australian dollars/);
  assert.match(delivery, /three to five/);
  noDigits(delivery);
});

test('request_callback saves the name and phone, and reads the phone as digits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retail-dost-'));
  const callbacksPath = path.join(dir, 'callbacks.json');
  const ctx = { callbacksPath, callSid: 'CA123', callerPhone: '+61412000111' };

  const missingPhone = executeTool('request_callback', { name: 'Ravi', phone: '123' }, ctx);
  assert.match(missingPhone, /phone number is needed/);
  assert.equal(fs.existsSync(callbacksPath), false);

  const missingName = executeTool('request_callback', { name: 'A', phone: '0412000111' }, ctx);
  assert.match(missingName, /name is needed/);
  assert.equal(fs.existsSync(callbacksPath), false);

  const saved = executeTool(
    'request_callback',
    { name: 'Anita', phone: '0412000111', reason: 'recliner restock' },
    ctx,
  );
  noDigits(saved);
  assert.match(saved, /Anita/);
  assert.match(saved, /zero four one two zero zero zero one one one/);

  const fromCaller = executeTool(
    'request_callback',
    { name: 'Ravi', phone: 'caller', reason: 'bed delivery' },
    ctx,
  );
  noDigits(fromCaller);
  assert.match(fromCaller, /six one four one two zero zero zero one one one/);

  const list = JSON.parse(fs.readFileSync(callbacksPath, 'utf8'));
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'Anita');
  assert.equal(list[0].phone, '0412000111');
  assert.equal(list[0].reason, 'recliner restock');
  assert.equal(list[0].callSid, 'CA123');
  assert.equal(list[1].name, 'Ravi');
  assert.equal(list[1].phone, '+61412000111');
});
