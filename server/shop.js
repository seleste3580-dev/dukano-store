import { randomInt } from 'node:crypto';
import { getSettings, transaction } from './db.js';
import { email, fail, integer, oneOf, text } from './validate.js';

const now = () => new Date().toISOString();
const units = (cents) => (cents === null ? null : cents / 100);

const productQuery = `
  SELECT p.*,
    (SELECT ROUND(AVG(rating), 1) FROM reviews r WHERE r.product_id = p.id AND r.status = 'approved') AS rating,
    (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.status = 'approved') AS reviews,
    (SELECT COALESCE(SUM(i.qty), 0) FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE i.product_id = p.id AND o.status != 'cancelled') AS sold
  FROM products p`;

export const productView = (p) => ({ ...p, price: units(p.price), was: units(p.was), deal: !!p.deal, active: !!p.active });

export const listProducts = (db, { all = false } = {}) =>
  db.prepare(`${productQuery} ${all ? '' : 'WHERE p.active = 1'} ORDER BY p.id`).all().map(productView);

export const userView = (u) => u && { id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone, address: u.address, city: u.city };

export function orderViews(db, where = '1 = 1', ...params) {
  const items = db.prepare('SELECT product_id, name, price, qty FROM order_items WHERE order_id = ?');
  return db.prepare(`SELECT * FROM orders WHERE ${where} ORDER BY id DESC`).all(...params).map((o) => ({
    ...o,
    subtotal: units(o.subtotal), discount: units(o.discount), delivery: units(o.delivery), total: units(o.total),
    items: items.all(o.id).map((i) => ({ ...i, price: units(i.price) })),
  }));
}

function findCoupon(db, code, subtotal) {
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? AND active = 1').get(code);
  if (!coupon) fail(400, 'That coupon code is not valid');
  if (coupon.expires_on && coupon.expires_on < now().slice(0, 10)) fail(400, 'That coupon has expired');
  if (subtotal < coupon.min_total) fail(400, `Spend at least ${units(coupon.min_total)} to use this coupon`);
  if (coupon.max_uses !== null) {
    const { used } = db.prepare("SELECT COUNT(*) AS used FROM orders WHERE coupon = ? AND status != 'cancelled'").get(code);
    if (used >= coupon.max_uses) fail(400, 'That coupon has been fully used');
  }
  return coupon;
}

function price(db, body) {
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100) fail(400, 'Your cart is empty');
  const wanted = new Map();
  for (const item of body.items) {
    const id = integer(item?.id, 'Product', { min: 1, max: Number.MAX_SAFE_INTEGER });
    wanted.set(id, (wanted.get(id) ?? 0) + integer(item.qty, 'Quantity', { min: 1, max: 999 }));
  }
  const find = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1');
  const lines = [...wanted].map(([id, qty]) => {
    const product = find.get(id) ?? fail(409, 'An item in your cart is no longer available');
    if (product.stock < qty) fail(409, product.stock ? `Only ${product.stock} of ${product.name} left` : `${product.name} is out of stock`);
    return { product, qty };
  });
  const settings = getSettings(db);
  const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  const code = text(body.coupon, 'Coupon', { max: 40, required: false }).toUpperCase();
  const coupon = code ? findCoupon(db, code, subtotal) : null;
  const discount = !coupon ? 0
    : Math.min(subtotal, coupon.type === 'percent' ? Math.round((subtotal * coupon.value) / 100) : coupon.value);
  const delivery = subtotal > Math.round(settings.freeOver * 100) ? 0 : Math.round(settings.deliveryFee * 100);
  return { lines, settings, code, subtotal, discount, delivery, total: subtotal - discount + delivery };
}

export function quote(db, body) {
  const { subtotal, discount, delivery, total, code } = price(db, body);
  return { subtotal: units(subtotal), discount: units(discount), delivery: units(delivery), total: units(total), coupon: code };
}

function orderNumber() {
  const letters = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  return Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join('');
}

export function placeOrder(db, body, user) {
  const contact = {
    name: text(body.name, 'Name'), email: email(body.email), phone: text(body.phone, 'Phone', { max: 40 }),
    address: text(body.address, 'Address', { max: 400 }), city: text(body.city, 'City'),
    note: text(body.note, 'Note', { max: 1000, required: false }),
  };
  const id = transaction(db, () => {
    const p = price(db, body);
    const payment = oneOf(body.payment, 'Payment method', p.settings.whatsapp ? ['cash', 'whatsapp'] : ['cash']);
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO orders (number, user_id, name, email, phone, address, city, note, payment, currency, subtotal, discount, delivery, total, coupon, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      orderNumber(), user?.id ?? null, contact.name, contact.email, contact.phone, contact.address, contact.city, contact.note,
      payment, p.settings.currency, p.subtotal, p.discount, p.delivery, p.total, p.code, now());
    const addItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, price, qty) VALUES (?,?,?,?,?)');
    const take = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const { product, qty } of p.lines) {
      addItem.run(lastInsertRowid, product.id, product.name, product.price, qty);
      take.run(qty, product.id);
    }
    return lastInsertRowid;
  });
  return orderViews(db, 'id = ?', id)[0];
}

export const statuses = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];

export function setOrderStatus(db, id, status) {
  oneOf(status, 'Status', statuses);
  transaction(db, () => {
    const order = db.prepare('SELECT status FROM orders WHERE id = ?').get(id) ?? fail(404, 'Order not found');
    if (order.status === 'cancelled' && status !== 'cancelled') fail(409, 'A cancelled order cannot be reopened');
    if (order.status !== 'cancelled' && status === 'cancelled') {
      const restore = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
      for (const i of db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(id)) restore.run(i.qty, i.product_id);
    }
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  });
}

export function addReview(db, productId, user, body) {
  const bought = db.prepare(`SELECT 1 FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE i.product_id = ? AND o.user_id = ? AND o.status = 'delivered'`).get(productId, user.id);
  if (!bought) fail(403, 'You can review a product once your order has been delivered');
  db.prepare(`INSERT INTO reviews (product_id, user_id, rating, body, created_at) VALUES (?,?,?,?,?)
    ON CONFLICT (product_id, user_id) DO UPDATE SET rating = excluded.rating, body = excluded.body, status = 'pending', created_at = excluded.created_at`)
    .run(productId, user.id, integer(body.rating, 'Rating', { min: 1, max: 5 }), text(body.body, 'Review', { max: 2000 }), now());
}

export function dashboard(db) {
  const { currency } = getSettings(db);
  const since = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  const sales = (from) => {
    const row = db.prepare("SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue FROM orders WHERE status != 'cancelled' AND currency = ? AND created_at >= ?").get(currency, from);
    return { orders: row.orders, revenue: units(row.revenue) };
  };
  const byDay = new Map(db.prepare("SELECT substr(created_at, 1, 10) AS day, SUM(total) AS total FROM orders WHERE status != 'cancelled' AND currency = ? AND created_at >= ? GROUP BY day")
    .all(currency, since(14)).map((r) => [r.day, units(r.total)]));
  return {
    today: sales(`${now().slice(0, 10)}T00:00:00.000Z`),
    month: sales(since(30)),
    allTime: sales(''),
    pending: db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'").get().n,
    customers: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'customer'").get().n,
    pendingReviews: db.prepare("SELECT COUNT(*) AS n FROM reviews WHERE status = 'pending'").get().n,
    days: Array.from({ length: 14 }, (_, i) => since(13 - i).slice(0, 10)).map((day) => ({ day, total: byDay.get(day) ?? 0 })),
    best: db.prepare(`SELECT i.name, SUM(i.qty) AS qty FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE o.status != 'cancelled' GROUP BY i.product_id, i.name ORDER BY qty DESC LIMIT 5`).all(),
    lowStock: db.prepare('SELECT id, name, stock FROM products WHERE active = 1 AND stock <= 5 ORDER BY stock LIMIT 20').all(),
  };
}
