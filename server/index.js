import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApp } from './app.js';
import { openDb } from './db.js';

const data = resolve(process.env.DATA_DIR ?? 'data');
const uploads = join(data, 'uploads');
mkdirSync(uploads, { recursive: true });

const db = openDb(join(data, 'store.db'));
const port = Number(process.env.PORT ?? 8080);
const server = createApp({
  db, uploads,
  secure: process.env.PUBLIC_URL?.startsWith('https://') ?? false,
  trustProxy: process.env.TRUST_PROXY === 'true',
});
server.listen(port, () => console.log(`Store running on port ${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => { db.close(); process.exit(0); });
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
