// Creates an admin, or resets the password of an existing account and makes it an admin.
// Usage: node server/admin.js you@example.com   (set ADMIN_PASSWORD to choose the password)
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashPassword, randomPassword } from './auth.js';
import { openDb } from './db.js';
import { email, password } from './validate.js';

try {
  const address = email(process.argv[2]);
  const chosen = process.env.ADMIN_PASSWORD;
  const secret = password(chosen || randomPassword());
  const data = resolve(process.env.DATA_DIR ?? 'data');
  mkdirSync(data, { recursive: true });
  const db = openDb(join(data, 'store.db'));
  db.prepare(`INSERT INTO users (email, name, password, role, created_at) VALUES (?, 'Admin', ?, 'admin', ?)
    ON CONFLICT (email) DO UPDATE SET password = excluded.password, role = 'admin'`).run(address, await hashPassword(secret), new Date().toISOString());
  db.prepare('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)').run(address);
  db.close();
  console.log(`Admin email:    ${address}`);
  console.log(chosen ? 'Admin password: the one you provided' : `Admin password: ${secret}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
