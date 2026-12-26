// KUB Hotel online: Cloudflare Worker + one SQLite-backed Durable Object. The rules are the same src/core as the Node server.
import { DurableObject } from 'cloudflare:workers';
import { nodeCrypto } from '../src/platform/crypto.js';
import { SCHEMA } from '../src/core/schema.js';
import { createApp } from '../src/core/app.js';
import { seed } from '../src/core/seed.js';
import { DemoPayment } from '../src/adapters/payment.js';
import { DisabledEnterprise } from '../src/adapters/enterprise.js';

function openDurableDb(storage) {
  const { sql } = storage; const all = (q, ...p) => sql.exec(q, ...p).toArray();
  return { all, get: (q, ...p) => all(q, ...p)[0], exec: (q) => { sql.exec(q); }, tx: (fn) => storage.transactionSync(fn),
    run: (q, ...p) => { sql.exec(q, ...p).toArray(); return sql.exec('SELECT changes() n').one().n; } };
}
export class HotelDatabase extends DurableObject {
  constructor(state, env) {
    super(state, env);
    const db = openDurableDb(state.storage);
    const c = { db, now: () => Date.now(), crypto: nodeCrypto, demo: true, payment: new DemoPayment(), enterprise: new DisabledEnterprise(), log: (e) => console.error(e) };
    if (!db.get("SELECT 1 x FROM sqlite_master WHERE name='hotels'")) state.storage.transactionSync(() => { db.exec(SCHEMA); seed({ ...c, db: { ...db, tx: (f) => f() } }); });
    this.app = createApp(c);
  }
  call(req) { return this.app(req); }
}

const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex, nofollow',
  'Strict-Transport-Security': 'max-age=31536000', 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const json = (status, body, h = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h } });
const page = (status, body, h = {}) => new Response(body, { status, headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...h } });
const refuse = (status, message) => json(status, { error: 'refused', message });
const cookiesOf = (r) => Object.fromEntries((r.headers.get('cookie') ?? '').split(';').map((x) => x.trim().split('=')).filter((x) => x.length === 2));
const gate = (wrong) => `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KUB Hotel</title><link rel="stylesheet" href="/app.css"></head><body><main class="wrap sect"><form method="post" action="/enter" class="box stack" style="max-width:440px;margin:6vh auto"><span class="logo" style="justify-self:start"><img src="/assets/kub-logo.png" alt="KUB"><span>Hotel</span></span><h1>ใส่รหัสเข้าชม</h1><p class="muted">ระบบทดลองนี้เปิดเฉพาะผู้ที่ได้รับรหัส</p>${wrong ? '<p class="alert" role="alert">รหัสไม่ถูกต้อง ลองตรวจอีกครั้ง</p>' : ''}<label>รหัสเข้าชม<input name="code" autocomplete="off" autocapitalize="characters" required maxlength="40"></label><button class="go full" type="submit">เข้าใช้งาน</button></form></main></body></html>`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!env.ACCESS_CODE) return page(503, 'Not configured');
    const pass = nodeCrypto.sha256(`kub-hotel-gate:${env.ACCESS_CODE}`);
    const origin = req.headers.get('origin');
    if (req.method === 'POST' && origin && origin !== url.origin) return refuse(403, 'คำขอมาจากเว็บไซต์อื่น');
    if (url.pathname === '/enter' && req.method === 'POST') {
      if (Number(req.headers.get('content-length') ?? 0) > 2000) return page(413, gate(true));
      const code = String((await req.formData().catch(() => new FormData())).get('code') ?? '').toUpperCase().replace(/[\s-]/g, '');
      if (nodeCrypto.sha256(`kub-hotel-gate:${code}`) !== pass) return page(401, gate(true));
      return new Response(null, { status: 303, headers: { ...HEADERS, Location: '/', 'Set-Cookie': `kubh_gate=${pass}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000` } });
    }
    const cookies = cookiesOf(req); const inside = cookies.kubh_gate === pass;
    if (!url.pathname.startsWith('/api/')) {
      if (!inside) return page(401, gate(false));
      if (url.pathname !== '/' && url.pathname !== '/index.html') return page(404, 'Not found');
      const r = await env.ASSETS.fetch(new Request(`${url.origin}/index.html`));
      return page(200, r.body);
    }
    if (!inside) return refuse(403, 'กรุณาโหลดหน้าใหม่แล้วใส่รหัสเข้าชม');
    let body = {};
    if (req.method === 'POST') {
      if (!/^application\/json\b/.test(req.headers.get('content-type') ?? '')) return refuse(415, 'รองรับเฉพาะ JSON');
      const raw = await req.arrayBuffer(); if (raw.byteLength > 64 * 1024) return refuse(413, 'ข้อมูลใหญ่เกินไป');
      try { body = JSON.parse(new TextDecoder().decode(raw) || '{}'); } catch { body = null; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return refuse(400, 'รูปแบบข้อมูลไม่ถูกต้อง');
    } else if (req.method !== 'GET') return refuse(405, 'ไม่รองรับ');
    const db = env.HOTEL.get(env.HOTEL.idFromName(env.INSTANCE));
    const out = await db.call({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, cookies: { kubh_guest: cookies.kubh_guest, kubh_staff: cookies.kubh_staff }, ip: req.headers.get('cf-connecting-ip') ?? '' });
    const k = out.cookie;
    return json(out.status, out.body, k ? { 'Set-Cookie': `${k.name}=${k.value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${k.maxAge}` } : {});
  },
};
