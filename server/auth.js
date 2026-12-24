import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DAY = 86_400_000;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt, 32, options)).toString('hex')}`;
}

// Unknown accounts are checked against this so they take as long as real ones.
const placeholder = `${'0'.repeat(32)}:${'0'.repeat(64)}`;

export async function checkPassword(password, stored = placeholder) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(password, salt, 32, options), hash);
}

export const randomPassword = () => randomBytes(12).toString('base64url');

const digest = (token) => createHash('sha256').update(token).digest('hex');

export function startSession(db, user) {
  const token = randomBytes(32).toString('base64url');
  const life = user.role === 'admin' ? DAY : 30 * DAY;
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token), user.id, Date.now() + life);
  return { token, maxAge: life / 1000 };
}

export function endSession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(digest(token));
}

export function sessionUser(db, token) {
  if (!token) return null;
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?')
    .get(digest(token), Date.now()) ?? null;
}

export function createLimiter() {
  const hits = new Map();
  return (key, max, windowMs) => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    let entry = hits.get(key);
    if (!entry || entry.reset < now) hits.set(key, entry = { count: 0, reset: now + windowMs });
    return ++entry.count <= max;
  };
}
