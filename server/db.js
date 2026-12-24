import { DatabaseSync } from 'node:sqlite';
import { products } from '../site/products.js';

const schema = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'customer', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, price INTEGER NOT NULL, was INTEGER,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0), art TEXT NOT NULL DEFAULT 'box', tint TEXT NOT NULL DEFAULT '#e4eefb',
  image TEXT NOT NULL DEFAULT '', about TEXT NOT NULL DEFAULT '', deal INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, city TEXT NOT NULL,
  note TEXT NOT NULL, payment TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', currency TEXT NOT NULL,
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, delivery INTEGER NOT NULL, total INTEGER NOT NULL,
  coupon TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL, name TEXT NOT NULL, price INTEGER NOT NULL, qty INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, type TEXT NOT NULL, value INTEGER NOT NULL,
  min_total INTEGER NOT NULL DEFAULT 0, max_uses INTEGER, expires_on TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, rating INTEGER NOT NULL, body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, UNIQUE (product_id, user_id));
CREATE TABLE IF NOT EXISTS subscribers (email TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS items_product ON order_items(product_id);
`;

export const defaultSettings = {
  storeName: 'Dukano',
  currency: 'USD',
  deliveryFee: 4.99,
  freeOver: 50,
  whatsapp: '',
  supportEmail: '',
  heroTitle: 'Big upgrades, small prices.',
  heroText: 'Phones, audio and wearables at prices you will like.',
  dealsEnd: '',
};

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(schema);
  if (!db.prepare("SELECT 1 FROM settings WHERE key = 'seeded'").get()) {
    transaction(db, () => {
      const add = db.prepare('INSERT INTO products (name, category, price, was, stock, art, tint, about, deal) VALUES (?,?,?,?,?,?,?,?,?)');
      for (const p of products) add.run(p.name, p.category, p.price * 100, p.was * 100, 20, p.art, p.tint, p.about, p.deal ? 1 : 0);
      db.prepare("INSERT INTO settings VALUES ('seeded', 'true')").run();
    });
  }
  return db;
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function getSettings(db) {
  const settings = { ...defaultSettings };
  for (const { key, value } of db.prepare('SELECT key, value FROM settings').all()) {
    if (key in settings) settings[key] = JSON.parse(value);
  }
  return settings;
}
