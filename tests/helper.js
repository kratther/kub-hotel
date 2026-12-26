import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.js';
import { DEMO_PASSWORD } from '../src/core/seed.js';

// Every run gets a brand new database in the OS temp folder. data/dev.sqlite is never opened by tests.
export async function boot() {
  const dir = mkdtempSync(join(tmpdir(), 'kubhotel-test-'));
  const clock = { offset: 0 };
  const dbPath = join(dir, 'test.sqlite');
  const { server, ctx } = createServer({ dbPath, now: () => Date.now() + clock.offset });
  ctx.registerPerHour = 500; // the suite signs up more people from one IP than the real limit allows
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, ctx, clock, dbPath, dir, stop: () => new Promise((r) => { server.closeAllConnections(); server.close(() => { rmSync(dir, { recursive: true, force: true }); r(); }); }) };
}
/** A tiny HTTP client with its own cookie jar: one per signed-in person. */
export function client(base) {
  const jar = globalThis.gateCookie?.[base] ? { kubh_gate: globalThis.gateCookie[base] } : {}; // set only by tests/online.js
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) jar[k] = v; else delete jar[k]; }
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  return { jar, get: (p, h) => call('GET', p, undefined, h), post: (p, b = {}, h) => call('POST', p, b, h) };
}
export async function login(base, kind, email) {
  const c = client(base); const r = await c.post(`/api/${kind}/login`, { email, password: DEMO_PASSWORD });
  if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.body)}`);
  return c;
}
let n = 0;
export const newGuest = async (base) => { const c = client(base); const r = await c.post('/api/guest/register', { email: `t${++n}-${Date.now()}@guest.test`, name: `แขก ทดสอบ${n}`, password: 'password-1234' }); if (r.status !== 201) throw new Error(JSON.stringify(r.body)); return c; };
export const plus = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 864e5).toISOString().slice(0, 10);
export async function quote(c, inn, out, guests, typeId, breakfast) {
  const s = (await c.get(`/api/search?check_in=${inn}&check_out=${out}&guests=${guests}`)).body;
  for (const h of s.hotels) for (const r of h.rooms) if (r.id === typeId) return { available: r.available, total: r.total + (breakfast ? h.breakfast_price * guests * s.nights : 0) };
}
export async function book(c, { inn, out, guests = 2, type = 'rt_rimnam_std', breakfast = false, pay = 'demo_online', key = `key-${Math.random()}` }) {
  const q = await quote(c, inn, out, guests, type, breakfast);
  return c.post('/api/bookings', { room_type_id: type, check_in: inn, check_out: out, guests, breakfast, pay_method: pay, expected_total: q.total, idempotency_key: key });
}
