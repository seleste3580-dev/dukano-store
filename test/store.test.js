import assert from 'node:assert/strict';
import test from 'node:test';
import { categories, hasDrawing, products } from '../site/products.js';
import { cartTotals, findProducts } from '../site/store.js';

test('catalogue entries are valid', () => {
  assert.equal(new Set(products.map((p) => p.id)).size, products.length);
  for (const p of products) {
    assert.ok(hasDrawing(p.art), `${p.name} has no drawing`);
    assert.ok(categories.some((c) => c.name === p.category), `${p.name} has an unknown category`);
    assert.ok(p.price < p.was, `${p.name} is not discounted`);
  }
});

test('search, filter and sort', () => {
  assert.deepEqual(findProducts(products, { query: 'KETTLE' }).map((p) => p.id), [12]);
  assert.ok(findProducts(products, { category: 'Beauty' }).every((p) => p.category === 'Beauty'));
  assert.equal(findProducts(products, { sort: 'low' })[0].id, 16);
  assert.deepEqual(findProducts(products, { only: [] }), []);
});

test('cart totals and delivery', () => {
  assert.equal(cartTotals(products, {}).total, 0);
  assert.equal(cartTotals(products, { 16: 1 }).total, 13.99);
  assert.equal(cartTotals(products, { 1: 1 }).delivery, 0);
});
