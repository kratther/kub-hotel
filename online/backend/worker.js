// KUB Hotel database: one SQLite-backed Durable Object running the same src/core rules as the Node server.
// It has no public address. Only the two Pages sites reach it, through their Durable Object binding.
import { DurableObject } from 'cloudflare:workers';
import { nodeCrypto } from '../../src/platform/crypto.js';
import { SCHEMA, PLATFORM } from '../../src/core/schema.js';
import { createApp } from '../../src/core/app.js';
import { limit } from '../../src/core/shared.js';
import { seed } from '../../src/core/seed.js';
import { DemoPayment } from '../../src/adapters/payment.js';
import { DisabledEnterprise } from '../../src/adapters/enterprise.js';

function openDurableDb(storage) {
  const { sql } = storage; const all = (q, ...p) => sql.exec(q, ...p).toArray();
  return { all, get: (q, ...p) => all(q, ...p)[0], exec: (q) => { sql.exec(q); }, tx: (fn) => storage.transactionSync(fn),
    run: (q, ...p) => { sql.exec(q, ...p).toArray(); return sql.exec('SELECT changes() n').one().n; } };
}
export class HotelDatabase extends DurableObject {
  constructor(state, env) {
    super(state, env);
    const db = openDurableDb(state.storage);
    const c = this.c = { db, now: () => Date.now(), crypto: nodeCrypto, demo: true, setupCode: env.ADMIN_SETUP_CODE, payment: new DemoPayment(), enterprise: new DisabledEnterprise(), log: (e) => console.error(e) };
    if (!db.get("SELECT 1 x FROM sqlite_master WHERE name='hotels'")) state.storage.transactionSync(() => { db.exec(SCHEMA); seed({ ...c, db: { ...db, tx: (f) => f() } }); });
    db.exec(PLATFORM);
    this.app = createApp(c);
  }
  /** /gate counts access-code attempts per address; /api runs one application request. */
  async fetch(request) {
    const req = await request.json();
    if (new URL(request.url).pathname === '/gate') {
      const key = `gate:${req.ip}`;
      try { limit(this.c, key, 10, 10 * 60e3); } catch { return Response.json({ ok: false, wait: true }); }
      if (req.ok) this.c.db.run('DELETE FROM rate_limits WHERE key=?', key);
      return Response.json({ ok: !!req.ok });
    }
    return Response.json(await this.app(req));
  }
}
export default { fetch: () => new Response('Not found', { status: 404 }) };
