// The Booking and Management sites share one database, and neither can reach the other's API, page or script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSites } from '../server.js';
import { createApp } from '../src/core/app.js';
import { client, login, book, newGuest, plus } from './helper.js';

test('two sites: shared data, separate API, accounts and files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kubhotel-test-')); const { servers, ctx } = createSites(['booking', 'management'], { dbPath: join(dir, 'test.sqlite') });
  await Promise.all(servers.map((s) => new Promise((ok) => s.listen(0, '127.0.0.1', ok)))); const [B, M] = servers.map((s) => `http://127.0.0.1:${s.address().port}`);
  try {
    const b = client(B), m = client(M); const kinds = async (c) => [...new Set((await c.get('/api/meta')).body.accounts.map((a) => a.kind))];
    assert.deepEqual(await kinds(b), ['guest']); assert.deepEqual(await kinds(m), ['staff']);
    for (const p of ['/api/staff/me', '/api/hotel/bookings', '/api/hotel/structure']) assert.equal((await b.get(p)).status, 404, p);
    for (const p of ['/api/guest/me', '/api/search', '/api/bookings', '/api/stay', '/api/receipts', '/api/room-types/rt_rimnam_std']) assert.equal((await m.get(p)).status, 404, p);
    assert.equal((await b.post('/api/staff/login', { email: 'owner@kubhotel.test', password: 'kubhotel-demo' })).status, 404);
    assert.equal((await m.post('/api/guest/login', { email: 'mali@guest.test', password: 'kubhotel-demo' })).status, 404);
    // A real staff session is still useless on the Booking address, and the client cannot choose the site.
    const front = await login(M, 'staff', 'front@rimnam.test'); Object.assign(b.jar, front.jar); assert.equal((await b.get('/api/hotel/bookings')).status, 404); assert.equal((await b.get('/api/hotel/bookings?site=both')).status, 404);
    const file = async (base, p) => { const r = await fetch(base + p); return [r.status, await r.text()]; };
    for (const [base, hidden] of [[B, ['/management.html', '/js/hotel.js']], [M, ['/index.html', '/js/guest.js']]]) for (const p of hidden) assert.equal((await file(base, p))[0], 404, p);
    assert.match((await file(B, '/'))[1], /KUB Hotel Booking/); assert.match((await file(M, '/'))[1], /KUB Hotel Management/);
    // One guest account, before and after check-in, across both sites.
    const day = (await b.get('/api/meta')).body.today; const g = await newGuest(B); const k = (await book(g, { inn: day, out: plus(day, 1) })).body; assert.equal((await g.post(`/api/bookings/${k.id}/pay`, { simulate: 'success' })).status, 200);
    assert.equal((await g.get('/api/stay')).body.stays.length, 0); assert.equal((await front.post(`/api/hotel/bookings/${k.id}/check-in`)).status, 200); assert.equal((await g.get('/api/stay')).body.stays.length, 1);
    const app = createApp(ctx); for (const site of [undefined, 'x']) assert.equal((await app({ site, method: 'GET', path: '/api/meta', query: {}, body: {}, cookies: {}, ip: '' })).status, 404);
  } finally { await Promise.all(servers.map((s) => new Promise((ok) => { s.closeAllConnections(); s.close(ok); }))); rmSync(dir, { recursive: true, force: true }); }
});
