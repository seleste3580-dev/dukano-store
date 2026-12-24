// Writes a consistent copy of the live database. Usage: node server/backup.js /path/to/copy.db
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';

const db = new DatabaseSync(join(resolve(process.env.DATA_DIR ?? 'data'), 'store.db'));
db.prepare('VACUUM INTO ?').run(process.argv[2]);
db.close();
