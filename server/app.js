import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPassword, createLimiter, endSession, hashPassword, randomPassword, sessionUser, startSession } from './auth.js';
import { defaultSettings, getSettings, transaction } from './db.js';
import { addReview, dashboard, listProducts, orderViews, placeOrder, quote, setOrderStatus, userView } from './shop.js';
import { HttpError, date, email, fail, integer, money, oneOf, password, text } from './validate.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
};
const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};
const HOUR = 3_600_000;
const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function imageType(data) {
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return '.png';
  if (data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return '.jpg';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return '.webp';
  return fail(400, 'Use a PNG, JPEG or WebP image');
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413, 'That upload is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function csv(rows, columns) {
  const cell = (value) => {
    let s = String(value ?? '');
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  return [columns.join(','), ...rows.map((row) => columns.map((c) => cell(row[c])).join(','))].join('\r\n');
}

export function createApp({ db, uploads, secure = false, trustProxy = false }) {
  const allow = createLimiter();
  const cookie = (token, maxAge) => `session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  const limit = (c, name, max, windowMs = HOUR) => allow(`${name}:${c.ip}`, max, windowMs) || fail(429, 'Too many attempts. Please try again later');
  const signIn = (c, user) => {
    const { token, maxAge } = startSession(db, user);
    c.res.setHeader('Set-Cookie', cookie(token, maxAge));
    return userView(user);
  };
  const download = (c, name, body) => {
    c.res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    c.res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    c.res.end(body);
  };
  const changed = (result, what) => (result.changes ? { ok: true } : fail(404, `${what} not found`));

  const productFields = (b) => {
    const price = money(b.price, 'Price', { min: 0.01 });
    const was = b.was ? money(b.was, 'Old price') : null;
    if (was !== null && was <= price) fail(400, 'Old price must be higher than the price');
    const image = text(b.image, 'Image', { required: false });
    if (image && !/^uploads\/[\w-]+\.(png|jpg|webp)$/.test(image)) fail(400, 'Image is not valid');
    return [text(b.name, 'Name'), text(b.category, 'Category', { max: 40 }), price, was, integer(b.stock, 'Stock'), image,
      text(b.about, 'Description', { max: 2000, required: false }), b.deal ? 1 : 0, b.active ? 1 : 0];
  };
  const couponFields = (b) => {
    const code = text(b.code, 'Code', { max: 40 }).toUpperCase();
    if (!/^[A-Z0-9_-]+$/.test(code)) fail(400, 'Codes can use letters, numbers, - and _');
    const type = oneOf(b.type, 'Type', ['percent', 'fixed']);
    return [code, type, type === 'percent' ? integer(b.value, 'Percentage', { min: 1, max: 100 }) : money(b.value, 'Discount', { min: 0.01 }),
      money(b.min_total ?? 0, 'Minimum spend'), b.max_uses ? integer(b.max_uses, 'Maximum uses', { min: 1 }) : null,
      date(b.expires_on, 'Expiry date'), b.active ? 1 : 0];
  };
  const unique = (work, message) => {
    try { return work(); } catch (error) {
      if (/UNIQUE constraint/.test(error.message)) fail(409, message);
      throw error;
    }
  };

  // [method, path, access, handler]. Access is 'public', 'user' or 'admin'.
  const routes = [
    ['GET', '/api/health', 'public', () => { db.prepare('SELECT 1').get(); return { ok: true }; }],
    ['GET', '/api/store', 'public', (c) => ({ settings: getSettings(db), products: listProducts(db), user: userView(c.user) })],

    ['POST', '/api/register', 'public', async (c) => {
      limit(c, 'register', 10);
      const b = c.body;
      const fields = [email(b.email), text(b.name, 'Name'), await hashPassword(password(b.password)), new Date().toISOString()];
      const { lastInsertRowid } = unique(() => db.prepare('INSERT INTO users (email, name, password, created_at) VALUES (?,?,?,?)').run(...fields),
        'An account with this email already exists');
      return signIn(c, db.prepare('SELECT * FROM users WHERE id = ?').get(lastInsertRowid));
    }],
    ['POST', '/api/login', 'public', async (c) => {
      const address = email(c.body.email);
      limit(c, 'login', 50);
      limit(c, `login:${address}`, 10, HOUR / 4);
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(address);
      const attempt = typeof c.body.password === 'string' ? c.body.password.slice(0, 200) : '';
      if (!await checkPassword(attempt, user?.password) || !user) fail(401, 'Email or password is incorrect');
      return signIn(c, user);
    }],
    ['POST', '/api/logout', 'public', (c) => {
      endSession(db, c.token);
      c.res.setHeader('Set-Cookie', cookie('', 0));
      return { ok: true };
    }],
    ['PATCH', '/api/me', 'user', (c) => {
      const b = c.body;
      db.prepare('UPDATE users SET name = ?, phone = ?, address = ?, city = ? WHERE id = ?').run(text(b.name, 'Name'),
        text(b.phone, 'Phone', { max: 40, required: false }), text(b.address, 'Address', { max: 400, required: false }), text(b.city, 'City', { required: false }), c.user.id);
      return userView(db.prepare('SELECT * FROM users WHERE id = ?').get(c.user.id));
    }],
    ['POST', '/api/me/password', 'user', async (c) => {
      limit(c, 'password', 10);
      if (!await checkPassword(String(c.body.current ?? '').slice(0, 200), c.user.password)) fail(400, 'Current password is incorrect');
      db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await hashPassword(password(c.body.password)), c.user.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(c.user.id);
      return signIn(c, c.user);
    }],

    ['POST', '/api/quote', 'public', (c) => { limit(c, 'quote', 300); return quote(db, c.body); }],
    ['GET', '/api/orders', 'user', (c) => orderViews(db, 'user_id = ?', c.user.id)],
    ['POST', '/api/orders', 'public', (c) => { limit(c, 'order', 20); return placeOrder(db, c.body, c.user); }],
    ['POST', '/api/orders/:id/cancel', 'user', (c) => {
      const order = db.prepare('SELECT status FROM orders WHERE id = ? AND user_id = ?').get(c.id, c.user.id) ?? fail(404, 'Order not found');
      if (!['pending', 'confirmed'].includes(order.status)) fail(409, 'This order can no longer be cancelled');
      setOrderStatus(db, c.id, 'cancelled');
      return { ok: true };
    }],
    ['POST', '/api/track', 'public', (c) => {
      limit(c, 'track', 30);
      const [order] = orderViews(db, 'number = ? AND email = ?', text(c.body.number, 'Order number').toUpperCase(), email(c.body.email));
      if (!order) fail(404, 'No order matches that number and email');
      const { number, status, created_at, currency, subtotal, discount, delivery, total, items } = order;
      return { number, status, created_at, currency, subtotal, discount, delivery, total, items };
    }],
    ['GET', '/api/products/:id/reviews', 'public', (c) => db.prepare(`SELECT r.rating, r.body, r.created_at, u.name FROM reviews r
      JOIN users u ON u.id = r.user_id WHERE r.product_id = ? AND r.status = 'approved' ORDER BY r.id DESC LIMIT 50`).all(c.id)
      .map((r) => ({ ...r, name: r.name.split(' ')[0] }))],
    ['POST', '/api/products/:id/reviews', 'user', (c) => { addReview(db, c.id, c.user, c.body); return { ok: true }; }],
    ['POST', '/api/newsletter', 'public', (c) => {
      limit(c, 'newsletter', 10);
      db.prepare('INSERT OR IGNORE INTO subscribers VALUES (?,?)').run(email(c.body.email), new Date().toISOString());
      return { ok: true };
    }],

    ['GET', '/api/admin/dashboard', 'admin', () => dashboard(db)],
    ['GET', '/api/admin/products', 'admin', () => listProducts(db, { all: true })],
    ['POST', '/api/admin/products', 'admin', (c) => ({
      id: db.prepare('INSERT INTO products (name, category, price, was, stock, image, about, deal, active) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(...productFields(c.body)).lastInsertRowid,
    })],
    ['PUT', '/api/admin/products/:id', 'admin', (c) => changed(db.prepare(`UPDATE products SET name = ?, category = ?, price = ?, was = ?,
      stock = ?, image = ?, about = ?, deal = ?, active = ? WHERE id = ?`).run(...productFields(c.body), c.id), 'Product')],
    ['DELETE', '/api/admin/products/:id', 'admin', (c) => changed(db.prepare('DELETE FROM products WHERE id = ?').run(c.id), 'Product')],
    ['POST', '/api/admin/upload', 'admin', async (c) => {
      const name = `${randomUUID()}${imageType(c.raw)}`;
      await writeFile(join(uploads, name), c.raw);
      return { image: `uploads/${name}` };
    }],

    ['GET', '/api/admin/orders', 'admin', () => orderViews(db)],
    ['PATCH', '/api/admin/orders/:id', 'admin', (c) => { setOrderStatus(db, c.id, c.body.status); return { ok: true }; }],
    ['GET', '/api/admin/orders.csv', 'admin', (c) => download(c, 'orders.csv', csv(
      orderViews(db).map((o) => ({ ...o, items: o.items.map((i) => `${i.qty} x ${i.name}`).join('; ') })),
      ['number', 'created_at', 'status', 'name', 'email', 'phone', 'address', 'city', 'items', 'payment', 'coupon', 'currency', 'subtotal', 'discount', 'delivery', 'total', 'note']))],

    ['GET', '/api/admin/customers', 'admin', () => db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.city, u.role, u.created_at,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status != 'cancelled') AS orders FROM users u ORDER BY u.id DESC`).all()],
    ['PATCH', '/api/admin/customers/:id', 'admin', (c) => {
      if (c.id === c.user.id) fail(400, 'You cannot change your own role');
      const result = db.prepare('UPDATE users SET role = ? WHERE id = ?').run(oneOf(c.body.role, 'Role', ['customer', 'admin']), c.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(c.id);
      return changed(result, 'Customer');
    }],
    ['POST', '/api/admin/customers/:id/password', 'admin', async (c) => {
      if (c.id === c.user.id) fail(400, 'Change your own password in Settings');
      const temporary = randomPassword();
      changed(db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await hashPassword(temporary), c.id), 'Customer');
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(c.id);
      return { password: temporary };
    }],

    ['GET', '/api/admin/coupons', 'admin', () => db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM orders o WHERE o.coupon = c.code AND o.status != 'cancelled') AS used
      FROM coupons c ORDER BY c.id DESC`).all().map((x) => ({ ...x, active: !!x.active, value: x.type === 'fixed' ? x.value / 100 : x.value, min_total: x.min_total / 100 }))],
    ['POST', '/api/admin/coupons', 'admin', (c) => {
      const fields = couponFields(c.body);
      return { id: unique(() => db.prepare('INSERT INTO coupons (code, type, value, min_total, max_uses, expires_on, active) VALUES (?,?,?,?,?,?,?)').run(...fields), 'That code already exists').lastInsertRowid };
    }],
    ['PUT', '/api/admin/coupons/:id', 'admin', (c) => {
      const fields = couponFields(c.body);
      return changed(unique(() => db.prepare('UPDATE coupons SET code = ?, type = ?, value = ?, min_total = ?, max_uses = ?, expires_on = ?, active = ? WHERE id = ?').run(...fields, c.id), 'That code already exists'), 'Coupon');
    }],
    ['DELETE', '/api/admin/coupons/:id', 'admin', (c) => changed(db.prepare('DELETE FROM coupons WHERE id = ?').run(c.id), 'Coupon')],

    ['GET', '/api/admin/reviews', 'admin', () => db.prepare(`SELECT r.*, p.name AS product, u.name AS customer FROM reviews r
      JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id ORDER BY r.status = 'pending' DESC, r.id DESC`).all()],
    ['PATCH', '/api/admin/reviews/:id', 'admin', (c) => changed(db.prepare('UPDATE reviews SET status = ? WHERE id = ?')
      .run(oneOf(c.body.status, 'Status', ['approved', 'pending']), c.id), 'Review')],
    ['DELETE', '/api/admin/reviews/:id', 'admin', (c) => changed(db.prepare('DELETE FROM reviews WHERE id = ?').run(c.id), 'Review')],
    ['GET', '/api/admin/subscribers.csv', 'admin', (c) => download(c, 'subscribers.csv',
      csv(db.prepare('SELECT * FROM subscribers ORDER BY created_at').all(), ['email', 'created_at']))],

    ['PUT', '/api/admin/settings', 'admin', (c) => {
      const b = c.body;
      const currency = text(b.currency, 'Currency').toUpperCase();
      if (!Intl.supportedValuesOf('currency').includes(currency)) fail(400, 'Use a 3-letter currency code such as KES, NGN or USD');
      const whatsapp = text(b.whatsapp, 'WhatsApp number', { max: 30, required: false }).replace(/[\s()+-]/g, '');
      if (whatsapp && !/^[1-9]\d{7,14}$/.test(whatsapp)) fail(400, 'Enter the WhatsApp number with its country code, for example 254712345678');
      const next = {
        storeName: text(b.storeName, 'Store name', { max: 60 }), currency,
        deliveryFee: money(b.deliveryFee, 'Delivery fee') / 100, freeOver: money(b.freeOver, 'Free delivery limit') / 100, whatsapp,
        supportEmail: b.supportEmail ? email(b.supportEmail) : '', heroTitle: text(b.heroTitle, 'Banner title', { max: 80 }),
        heroText: text(b.heroText, 'Banner text'), dealsEnd: date(b.dealsEnd, 'Deals end date') ?? '',
      };
      transaction(db, () => {
        const save = db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
        for (const key of Object.keys(defaultSettings)) save.run(key, JSON.stringify(next[key]));
      });
      return next;
    }],
  ].map(([method, path, access, handler]) => ({
    method, access, handler, pattern: new RegExp(`^${path.replaceAll('.', '\\.').replace(':id', '(\\d{1,15})')}$`),
  }));

  async function handleApi(req, res, path) {
    res.setHeader('Cache-Control', 'no-store');
    const found = routes.map((route) => ({ route, match: route.pattern.exec(path) })).filter((r) => r.match);
    if (!found.length) fail(404, 'Not found');
    const { route, match } = found.find((r) => r.route.method === req.method) ?? fail(405, 'Method not allowed');
    if (req.method !== 'GET' && req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) fail(403, 'Request blocked');

    const token = /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    const c = { req, res, token, user: sessionUser(db, token), id: match[1] ? Number(match[1]) : undefined, body: {} };
    // A proxy appends the address it saw, so only the last entry can be trusted.
    c.ip = (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
    if (route.access !== 'public' && !c.user) fail(401, 'Please log in');
    if (route.access === 'admin' && c.user.role !== 'admin') fail(403, 'Admins only');

    if (path === '/api/admin/upload') {
      c.raw = await readBody(req, 5 * 1024 * 1024);
    } else if (req.method !== 'GET') {
      const raw = await readBody(req, 100 * 1024);
      if (raw.length) {
        if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'Send JSON');
        try { c.body = JSON.parse(raw); } catch { fail(400, 'Invalid JSON'); }
        if (!c.body || typeof c.body !== 'object' || Array.isArray(c.body)) fail(400, 'Invalid JSON');
      }
    }
    const result = await route.handler(c);
    if (res.writableEnded) return;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(result));
  }

  async function handleFile(req, res, path) {
    if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Method not allowed');
    if (path === '/admin') {
      res.writeHead(302, { Location: '/admin/' });
      return res.end();
    }
    const [base, rest] = path.startsWith('/uploads/') ? [uploads, path.slice(9)]
      : path.startsWith('/admin/') ? [join(root, 'admin'), path.slice(7)] : [join(root, 'site'), path.slice(1)];
    const file = resolve(base, rest || 'index.html');
    if (!file.startsWith(resolve(base) + sep) || !types[extname(file)]) fail(404, 'Not found');
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) fail(404, 'Not found');
    res.setHeader('Content-Type', types[extname(file)]);
    res.setHeader('Cache-Control', base === uploads ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (file === join(root, 'site', 'index.html')) {
      const name = escapeHtml(getSettings(db).storeName);
      const html = (await readFile(file, 'utf8')).replace('<html lang="en">', '<html lang="en" data-live>').replaceAll('Dukano', () => name);
      return res.end(req.method === 'HEAD' ? undefined : html);
    }
    res.setHeader('Content-Length', info.size);
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  return createServer(async (req, res) => {
    for (const [key, value] of Object.entries(securityHeaders)) res.setHeader(key, value);
    try {
      let path;
      try { path = decodeURIComponent(req.url.split('?')[0]); } catch { fail(400, 'Bad request'); }
      if (path.includes('\0')) fail(400, 'Bad request');
      await (path.startsWith('/api/') ? handleApi(req, res, path) : handleFile(req, res, path));
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      if (res.headersSent) return res.destroy();
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 413) res.setHeader('Connection', 'close');
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong. Please try again' : error.message }));
    }
  });
}
