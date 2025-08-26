import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const DB_PATH = process.env.SQLITE_CACHE_PATH || path.join(process.cwd(), 'data', 'cache.sqlite');
const DEFAULT_TTL = parseInt(process.env.SQLITE_CACHE_TTL || String(60 * 60 * 24 * 30)); // seconds (default 30 days)

function ensureDbDir(dbPath: string) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

ensureDbDir(DB_PATH);

const db = new Database(DB_PATH);

db.exec(`
CREATE TABLE IF NOT EXISTS cache (
  key TEXT PRIMARY KEY,
  value BLOB,
  created_at INTEGER,
  ttl INTEGER
);

CREATE INDEX IF NOT EXISTS idx_cache_created_at ON cache(created_at);
`);

export type CacheRecord = {
  key: string;
  value: Buffer;
  created_at: number;
  ttl: number;
};

const insertStmt = db.prepare(`INSERT OR REPLACE INTO cache (key, value, created_at, ttl) VALUES (@key, @value, @created_at, @ttl)`);
const getStmt = db.prepare(`SELECT key, value, created_at, ttl FROM cache WHERE key = ?`);
const deleteStmt = db.prepare(`DELETE FROM cache WHERE key = ?`);
const pruneStmt = db.prepare(`DELETE FROM cache WHERE (created_at + ttl) < ?`);

export const sqliteCache = {
  get(key: string): Buffer | null {
    const row = getStmt.get(key) as CacheRecord | undefined;
    if (!row) return null;
    const now = Math.floor(Date.now() / 1000);
    if (row.created_at + row.ttl < now) {
      deleteStmt.run(key);
      return null;
    }
    return Buffer.from(row.value as Buffer);
  },

  set(key: string, value: Buffer | string, ttlSeconds?: number) {
    const now = Math.floor(Date.now() / 1000);
    const ttl = typeof ttlSeconds === 'number' && ttlSeconds > 0 ? ttlSeconds : DEFAULT_TTL;
    const valBuf = typeof value === 'string' ? Buffer.from(value) : value;
    insertStmt.run({ key, value: valBuf, created_at: now, ttl });
  },

  delete(key: string) {
    deleteStmt.run(key);
  },

  prune() {
    const now = Math.floor(Date.now() / 1000);
    pruneStmt.run(now);
  },

  DEFAULT_TTL
};

// Periodic prune (best-effort). Only run in main process.
try {
  if (!process.env.DISABLE_SQLITE_CACHE_PRUNE) {
    setInterval(() => {
      try { sqliteCache.prune(); } catch (e) { /* ignore */ }
    }, 1000 * 60 * 60); // every hour
  }
} catch (e) {
  // In some serverless contexts setInterval may not be desirable; ignore failures silently.
}

export default sqliteCache;
