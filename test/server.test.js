import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/auth.js';
import { openDb } from '../server/db.js';

const db = openDb(':memory:');
const uploads = mkdtempSync(join(tmpdir(), 'store-'));
const server = createApp({ db, uploads });
let base;

before(async () => {
  db.prepare("INSERT INTO users (email, name, password, role, created_at) VALUES ('admin@test.dev', 'Admin', ?, 'admin', '')").run(await hashPassword('admin-pass-1'));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });

function client() {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(base + path, {
      method, redirect: 'manual', body: raw || body === undefined ? body : JSON.stringify(body),
      headers: { ...(cookie && { cookie }), ...(body !== undefined && !raw && { 'content-type': 'application/json' }), ...headers },
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const content = await res.text();
    return { status: res.status, headers: res.headers, content, data: res.headers.get('content-type')?.includes('json') ? JSON.parse(content) : null };
  };
}

async function admin() {
  const call = client();
  assert.equal((await call('POST', '/api/login', { email: 'admin@test.dev', password: 'admin-pass-1' })).status, 200);
  return call;
}

const contact = { name: 'Asha K', email: 'asha@test.dev', phone: '0712345678', address: '1 Main St', city: 'Nairobi', payment: 'cash' };
const stock = (id) => db.prepare('SELECT stock FROM products WHERE id = ?').get(id).stock;

test('admin routes are closed to guests and customers', async () => {
  const guest = client();
  const customer = client();
  await customer('POST', '/api/register', { name: 'Eve', email: 'eve@test.dev', password: 'password1', role: 'admin' });
  for (const path of ['dashboard', 'products', 'orders', 'orders.csv', 'customers', 'coupons', 'reviews', 'subscribers.csv']) {
    assert.equal((await guest('GET', `/api/admin/${path}`)).status, 401, path);
    assert.equal((await customer('GET', `/api/admin/${path}`)).status, 403, path);
  }
  assert.equal((await customer('PUT', '/api/admin/settings', {})).status, 403);
  assert.equal((await customer('DELETE', '/api/admin/products/1')).status, 403);
});

test('sign up, log in and log out', async () => {
  const call = client();
  const account = { name: 'Sam', email: 'Sam@test.dev', password: 'password1' };
  const created = await call('POST', '/api/register', account);
  assert.equal(created.data.role, 'customer');
  assert.equal(created.data.password, undefined);
  assert.match(created.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await client()('POST', '/api/register', account)).status, 409);
  assert.equal((await client()('POST', '/api/login', { email: 'sam@test.dev', password: 'wrong-pass' })).status, 401);
  await call('POST', '/api/logout');
  assert.equal((await call('GET', '/api/orders')).status, 401);
});

test('changing a password ends other sessions', async () => {
  const one = client();
  const two = client();
  await one('POST', '/api/register', { name: 'Pat', email: 'pat@test.dev', password: 'password1' });
  await two('POST', '/api/login', { email: 'pat@test.dev', password: 'password1' });
  assert.equal((await one('POST', '/api/me/password', { current: 'nope', password: 'password2' })).status, 400);
  assert.equal((await one('POST', '/api/me/password', { current: 'password1', password: 'password2' })).status, 200);
  assert.equal((await one('GET', '/api/orders')).status, 200);
  assert.equal((await two('GET', '/api/orders')).status, 401);
});

test('orders use server prices, take stock and return it when cancelled', async () => {
  const call = client();
  await call('POST', '/api/register', { name: 'Asha', email: 'asha@test.dev', password: 'password1' });
  const before = stock(16);
  const { status, data } = await call('POST', '/api/orders', { ...contact, items: [{ id: 16, qty: 2, price: 0.01 }], total: 0 });
  assert.equal(status, 200);
  assert.equal(data.total, 22.99);
  assert.equal(stock(16), before - 2);

  const other = client();
  await other('POST', '/api/register', { name: 'Bo', email: 'bo@test.dev', password: 'password1' });
  assert.equal((await other('POST', `/api/orders/${data.id}/cancel`)).status, 404);
  assert.equal((await other('POST', '/api/track', { number: data.number, email: 'bo@test.dev' })).status, 404);
  const tracked = await other('POST', '/api/track', { number: data.number, email: contact.email });
  assert.equal(tracked.data.status, 'pending');
  assert.equal(tracked.data.address, undefined);

  assert.equal((await call('POST', `/api/orders/${data.id}/cancel`)).status, 200);
  assert.equal((await call('POST', `/api/orders/${data.id}/cancel`)).status, 409);
  assert.equal(stock(16), before);
});

test('orders cannot exceed stock or use bad quantities', async () => {
  const call = client();
  const before = stock(1);
  for (const items of [[{ id: 1, qty: before + 1 }], [{ id: 1, qty: before }, { id: 1, qty: 1 }], [{ id: 9999, qty: 1 }]]) {
    assert.equal((await call('POST', '/api/orders', { ...contact, items })).status, 409);
  }
  for (const qty of [-1, 0, 1.5, '1']) assert.equal((await call('POST', '/api/orders', { ...contact, items: [{ id: 1, qty }] })).status, 400);
  assert.equal(stock(1), before);
});

test('coupons apply limits', async () => {
  const boss = await admin();
  const coupon = { code: 'save10', type: 'percent', value: 10, min_total: 30, max_uses: 1, active: true };
  assert.equal((await boss('POST', '/api/admin/coupons', coupon)).status, 200);
  assert.equal((await boss('POST', '/api/admin/coupons', coupon)).status, 409);
  await boss('POST', '/api/admin/coupons', { code: 'OLD', type: 'fixed', value: 5, expires_on: '2020-01-01', active: true });
  const call = client();
  const items = [{ id: 7, qty: 2 }];
  assert.equal((await call('POST', '/api/quote', { items: [{ id: 16, qty: 1 }], coupon: 'SAVE10' })).status, 400);
  assert.equal((await call('POST', '/api/quote', { items, coupon: 'OLD' })).status, 400);
  assert.deepEqual((await call('POST', '/api/quote', { items, coupon: 'SAVE10' })).data, { subtotal: 58, discount: 5.8, delivery: 0, total: 52.2, coupon: 'SAVE10' });
  assert.equal((await call('POST', '/api/orders', { ...contact, items, coupon: 'save10' })).data.total, 52.2);
  assert.equal((await call('POST', '/api/orders', { ...contact, items, coupon: 'save10' })).status, 400);
});

test('only delivered buyers can review, and reviews need approval', async () => {
  const call = client();
  await call('POST', '/api/register', { name: 'Rae Smith', email: 'rae@test.dev', password: 'password1' });
  const review = { rating: 5, body: '<b>Great</b>' };
  assert.equal((await call('POST', '/api/products/3/reviews', review)).status, 403);
  const { data: order } = await call('POST', '/api/orders', { ...contact, items: [{ id: 3, qty: 1 }] });
  const boss = await admin();
  await boss('PATCH', `/api/admin/orders/${order.id}`, { status: 'delivered' });
  assert.equal((await call('POST', '/api/products/3/reviews', review)).status, 200);
  assert.deepEqual((await call('GET', '/api/products/3/reviews')).data, []);
  const [pending] = (await boss('GET', '/api/admin/reviews')).data;
  await boss('PATCH', `/api/admin/reviews/${pending.id}`, { status: 'approved' });
  assert.equal((await call('GET', '/api/products/3/reviews')).data[0].name, 'Rae');
  assert.equal((await call('GET', '/api/store')).data.products.find((p) => p.id === 3).rating, 5);
});

test('admin manages products, photos and settings', async () => {
  const boss = await admin();
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(20)]);
  const { data: { image } } = await boss('POST', '/api/admin/upload', png);
  assert.equal((await boss('GET', `/${image}`)).headers.get('content-type'), 'image/png');
  assert.equal((await boss('POST', '/api/admin/upload', Buffer.from('<svg onload=alert(1)>'))).status, 400);
  const product = { name: 'Mug', category: 'Home', price: 7.5, was: null, stock: 3, image, about: '', deal: false, active: true };
  const { data: { id } } = await boss('POST', '/api/admin/products', product);
  assert.equal((await boss('PUT', `/api/admin/products/${id}`, { ...product, active: false })).status, 200);
  assert.ok(!(await boss('GET', '/api/store')).data.products.some((p) => p.id === id));
  assert.equal((await boss('POST', '/api/admin/products', { ...product, price: -1 })).status, 400);
  assert.equal((await boss('DELETE', `/api/admin/products/${id}`)).status, 200);

  const { data: { settings } } = await boss('GET', '/api/store');
  assert.equal((await boss('PUT', '/api/admin/settings', { ...settings, currency: 'ZZZ' })).status, 400);
  const saved = await boss('PUT', '/api/admin/settings', { ...settings, storeName: '<i>$& Shop', currency: 'kes', whatsapp: '+254 712 345678' });
  assert.equal(saved.data.currency, 'KES');
  assert.equal(saved.data.whatsapp, '254712345678');
  const page = (await boss('GET', '/')).content;
  assert.ok(page.includes('data-live') && page.includes('&#60;i&#62;$&#38; Shop') && !page.includes('<i>$'));
  await boss('PUT', '/api/admin/settings', settings);
});

test('dashboard and exports', async () => {
  const boss = await admin();
  await client()('POST', '/api/orders', { ...contact, name: '=1+1', items: [{ id: 2, qty: 1 }] });
  const { data } = await boss('GET', '/api/admin/dashboard');
  assert.ok(data.allTime.orders >= 1 && data.allTime.revenue > 0);
  assert.equal(data.days.length, 14);
  assert.ok(data.days.at(-1).total > 0);
  assert.match((await boss('GET', '/api/admin/orders.csv')).content, /"'=1\+1"/);
});

test('cross-site requests, path tricks and brute force are blocked', async () => {
  const call = client();
  assert.equal((await call('POST', '/api/newsletter', { email: 'a@b.co' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('POST', '/api/newsletter', { email: 'a@b.co' }, { 'content-type': 'text/plain' })).status, 415);
  const rawStatus = (path) => new Promise((done) => request(base, { path }, (res) => { res.resume(); done(res.statusCode); }).end());
  for (const path of ['/../package.json', '/%2e%2e/server/app.js', '/uploads/..%2f..%2fetc/passwd', '/admin/../server/db.js', '/%00']) {
    assert.ok([400, 404].includes(await rawStatus(path)), path);
  }
  let status;
  for (let i = 0; i < 11; i++) ({ status } = await call('POST', '/api/login', { email: 'x@test.dev', password: 'guess' }));
  assert.equal(status, 429);
});
