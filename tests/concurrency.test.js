// Two separate server processes share one database file: proves the guarantees do not depend on a single event loop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { client, login, newGuest, plus, book } from './helper.js';

const start = (port, db) => new Promise((ok, no) => {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT: port, KUB_HOTEL_DB: db } });
  p.stdout.on('data', (d) => /http/.test(d) && ok(p)); p.stderr.on('data', (d) => console.error(String(d))); p.on('exit', (c) => no(new Error('exit ' + c)));
});
test('two processes: no double-booking and no QR replay', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kubhotel-test-')); const db = join(dir, 'test.sqlite'); const a = 'http://127.0.0.1:4381', b = 'http://127.0.0.1:4383'; const am = 'http://127.0.0.1:4382', bm = 'http://127.0.0.1:4384';
  const p1 = await start(4381, db); const p2 = await start(4383, db);
  try {
    const day = (await client(a).get('/api/meta')).body.today; const gs = await Promise.all(Array.from({ length: 16 }, (_, i) => newGuest(i % 2 ? a : b)));
    const rs = await Promise.all(gs.map((g) => book(g, { inn: plus(day, 10), out: plus(day, 12), type: 'rt_talay_fam' })));
    assert.equal(rs.filter((r) => r.status === 201).length, 2, JSON.stringify(rs.map((r) => r.body.error)));
    assert.ok(rs.every((r) => [201, 409].includes(r.status)));
    const nate = await login(a, 'guest', 'nate@guest.test'); const k1 = await login(am, 'staff', 'kitchen@rimnam.test'); const k2 = await login(bm, 'staff', 'kitchen@rimnam.test');
    const cp = (await nate.get('/api/stay')).body.stays[0].coupons.find((c) => c.valid_date === day); const qr = (await nate.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 2 })).body.qr;
    const scans = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? k1 : k2).post('/api/hotel/coupons/redeem', { code: qr })));
    assert.equal(scans.filter((r) => r.status === 200).length, 1); assert.ok(scans.every((r) => [200, 409].includes(r.status)));
  } finally { for (const p of [p1, p2]) { p.removeAllListeners('exit'); p.kill(); } rmSync(dir, { recursive: true, force: true }); }
});
test('refuses to open a database that belongs to another product', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kubhotel-test-')); const f = join(dir, 'other.sqlite'); const d = new DatabaseSync(f); d.exec('CREATE TABLE tenants(id)'); d.close(); writeFileSync(join(dir, 'x'), '');
  const { createServer } = await import('../server.js'); assert.throws(() => createServer({ dbPath: f }), /does not belong to KUB Hotel/); rmSync(dir, { recursive: true, force: true });
});
test('a version 1 database is upgraded in place and keeps its bookings', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kubhotel-test-')); const f = join(dir, 'test.sqlite'); const { createServer } = await import('../server.js');
  const a = createServer({ dbPath: f }); const n = a.ctx.db.get('SELECT count(*) n FROM bookings').n; a.ctx.db.exec('ALTER TABLE hotels DROP COLUMN details; ALTER TABLE room_types DROP COLUMN details; PRAGMA user_version=1'); a.ctx.db.close();
  const b = createServer({ dbPath: f }); assert.equal(b.ctx.db.get('SELECT count(*) n FROM bookings').n, n); assert.ok(JSON.parse(b.ctx.db.get("SELECT details FROM room_types WHERE id='rt_talay_fam'").details).amenities['ห้องน้ำ'].length > 4); b.ctx.db.close(); rmSync(dir, { recursive: true, force: true });
});
