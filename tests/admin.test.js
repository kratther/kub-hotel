// Super admin: the one-time setup window, reach across hotels, and who may add or remove another.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { client, login } from './helper.js';

const CODE = 'TEST-SETUP-9'; const me = (x) => ({ code: CODE, name: 'ผู้ดูแล ทดสอบ', email: 'root@admin.test', password: 'long-password-1', ...x });
async function up(opts, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'kubhotel-test-')); const { server, ctx } = createServer({ dbPath: join(dir, 'test.sqlite'), ...opts }); await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try { await fn(`http://127.0.0.1:${server.address().port}`, ctx); } finally { await new Promise((ok) => { server.closeAllConnections(); server.close(ok); }); rmSync(dir, { recursive: true, force: true }); }
}
const is = (r, status, code) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (code) assert.equal(r.body.error, code); return r.body; };

test('super admin setup: needs the code, works once, even when raced', () => up({ setupCode: CODE }, async (base, ctx) => {
  const c = client(base); assert.deepEqual((await c.get('/api/meta')).body.setup, { ready: true, hotel: false }); assert.ok(!JSON.stringify((await c.get('/api/meta')).body).includes('SETUP'));
  is(await c.post('/api/staff/setup', me({ code: 'WRONG' })), 403, 'bad_setup_code'); is(await c.post('/api/staff/setup', me({ password: 'short' })), 400); is(await c.post('/api/staff/setup', me({ email: 'owner@kubhotel.test' })), 409, 'email_taken');
  ctx.db.run("DELETE FROM rate_limits WHERE key LIKE 'setup%'");
  const rs = await Promise.all([1, 2, 3, 4].map((i) => client(base).post('/api/staff/setup', me({ email: `root${i}@admin.test`, code: 'test setup 9' }))));
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409, 409, 409]); assert.equal(ctx.db.get('SELECT count(*) n FROM platform_admins').n, 1); assert.equal((await c.get('/api/meta')).body.setup, null);
  assert.ok(!JSON.stringify(ctx.db.all('SELECT * FROM audit_log')).includes('long-password'));
}));
test('super admin setup: guessing is limited, and it stays shut without a code', async () => {
  await up({ setupCode: CODE }, async (base) => { const c = client(base); for (let i = 0; i < 5; i++) is(await c.post('/api/staff/setup', me({ code: `BAD${i}` })), 403); is(await c.post('/api/staff/setup', me()), 429); });
  await up({}, async (base) => { const c = client(base); assert.equal((await c.get('/api/meta')).body.setup.ready, false); is(await c.post('/api/staff/setup', me({ code: '' })), 503, 'setup_off'); });
});
test('super admin reaches every hotel; owners cannot make, take over or remove one', () => up({ setupCode: CODE }, async (base) => {
  const a = client(base); const v = is(await a.post('/api/staff/setup', me()), 201); assert.equal(v.role, 'super_admin'); assert.equal(v.hotels.length, 3);
  for (const h of v.hotels) { is(await a.post('/api/staff/switch-hotel', { hotel_id: h.id }), 200); for (const p of ['dashboard', 'bookings', 'structure', 'ledger', 'audit']) is(await a.get(`/api/hotel/${p}`), 200); }
  const owner = await login(base, 'staff', 'owner@kubhotel.test'); is(await owner.get('/api/staff/admins'), 403); is(await owner.post('/api/staff/admins', { name: 'xx', email: 'x@admin.test' }), 403); is(await owner.post(`/api/staff/admins/${v.id}/remove`), 403);
  is(await owner.post('/api/hotel/staff', { name: 'xx', email: 'root@admin.test', role: 'kitchen' }), 409, 'email_taken'); is(await owner.post('/api/hotel/staff', { name: 'xx', email: 'y@admin.test', role: 'super_admin' }), 400);
  const n = is(await a.post('/api/staff/admins', { name: 'คนที่สอง', email: 'two@admin.test' }), 201); const b = client(base); assert.equal(is(await b.post('/api/staff/login', { email: 'two@admin.test', password: n.password }), 200).role, 'super_admin');
  is(await a.post(`/api/staff/admins/${v.id}/remove`), 403, 'self'); is(await a.post(`/api/staff/admins/${n.id}/remove`), 200); is(await b.get('/api/staff/me'), 401); is(await b.post('/api/staff/login', { email: 'two@admin.test', password: n.password }), 401);
  is(await a.post('/api/hotels', { name: 'โรงแรมใหม่', area: 'น่าน' }), 201); assert.equal(is(await a.get('/api/staff/me'), 200).hotels.length, 4);
  is(await a.post('/api/hotel/staff', { name: 'เจ้าของ ใหม่', email: 'o2@staff.test', role: 'owner' }), 201);
}));
test('an empty system: setup also creates the first hotel', () => up({ setupCode: CODE, demo: false }, async (base) => {
  const c = client(base); assert.equal((await c.get('/api/meta')).body.setup.hotel, true); is(await c.post('/api/staff/setup', me()), 400); assert.equal(is(await c.post('/api/staff/setup', me({ hotel_name: 'โรงแรมแรก', hotel_area: 'ตาก' })), 201).hotel_name, 'โรงแรมแรก');
}));
