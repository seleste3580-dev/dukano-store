// Exits with an error unless DATA_DIR holds a complete, undamaged store database.
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const db = new DatabaseSync(join(process.env.DATA_DIR, 'store.db'));
const { integrity_check: result } = db.prepare('PRAGMA integrity_check').get();
if (result !== 'ok') throw new Error(`The backup is damaged: ${result}`);
if (!db.prepare('SELECT COUNT(*) AS n FROM users').get().n) throw new Error('The backup has no accounts in it');
db.close();
