import { DatabaseSync } from 'node:sqlite';

export function openNodeDb(path) {
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  const cache = new Map();
  const st = (sql) => { let s = cache.get(sql); if (!s) cache.set(sql, s = raw.prepare(sql)); return s; };
  return {
    get: (sql, ...p) => st(sql).get(...p),
    all: (sql, ...p) => st(sql).all(...p),
    run: (sql, ...p) => Number(st(sql).run(...p).changes),
    exec: (sql) => raw.exec(sql),
    // IMMEDIATE takes the write lock before the first read, so check-then-write is atomic across processes.
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close(),
  };
}

export { nodeCrypto } from './crypto.js';
