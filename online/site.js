// Runs in front of both Pages sites (copied to _worker.js by scripts/build-pages.js; it has no imports on purpose).
// It checks the access code, then passes API calls to the database with this site's name, which the visitor cannot change.
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex, nofollow',
  'Strict-Transport-Security': 'max-age=31536000', 'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const json = (status, body, h = {}) => new Response(JSON.stringify(body), { status, headers: { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...h } });
const page = (status, body, h = {}) => new Response(body, { status, headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...h } });
const refuse = (status, message) => json(status, { error: 'refused', message });
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const cookiesOf = (r) => Object.fromEntries((r.headers.get('cookie') ?? '').split(';').map((x) => x.trim().split('=')).filter((x) => x.length === 2));
const PART = { booking: 'Booking', management: 'Management' };
const gate = (site, alert) => `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KUB Hotel ${PART[site]}</title><link rel="stylesheet" href="/app.css"></head><body><main class="wrap sect"><form method="post" action="/enter" class="box stack" style="max-width:440px;margin:6vh auto"><div class="bar"><span class="logo"><img src="/assets/kub-logo.png" alt="KUB"><span>Hotel</span></span><b class="part">${PART[site]}</b></div><h1>ใส่รหัสเข้าชม</h1><p class="muted">ระบบทดลองนี้เปิดเฉพาะผู้ที่ได้รับรหัส</p>${alert ? `<p class="alert" role="alert">${alert}</p>` : ''}<label>รหัสเข้าชม<input name="code" autocomplete="off" autocapitalize="characters" required maxlength="40"></label><button class="go full" type="submit">เข้าใช้งาน</button></form></main></body></html>`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url); const site = env.SITE;
    if (!env.ACCESS_CODE || !env.HOTEL || !env.INSTANCE || !PART[site]) return page(503, 'Not configured');
    const hash = (code) => sha256(`kub-hotel-gate:${site}:${code}`); const pass = await hash(env.ACCESS_CODE); const ip = req.headers.get('cf-connecting-ip') ?? '';
    const ask = async (path, body) => (await env.HOTEL.get(env.HOTEL.idFromName(env.INSTANCE)).fetch(`https://backend${path}`, { method: 'POST', body: JSON.stringify(body) })).json();
    const origin = req.headers.get('origin');
    if (req.method === 'POST' && origin && origin !== url.origin) return refuse(403, 'คำขอมาจากเว็บไซต์อื่น');
    if (url.pathname === '/enter' && req.method === 'POST') {
      if (Number(req.headers.get('content-length') ?? 0) > 2000) return page(413, gate(site, 'รหัสไม่ถูกต้อง ลองตรวจอีกครั้ง'));
      const code = String((await req.formData().catch(() => new FormData())).get('code') ?? '').toUpperCase().replace(/[\s-]/g, '');
      const r = await ask('/gate', { ip, ok: (await hash(code)) === pass });
      if (!r.ok) return page(r.wait ? 429 : 401, gate(site, r.wait ? 'ลองหลายครั้งเกินไป กรุณารอ 10 นาทีแล้วลองใหม่' : 'รหัสไม่ถูกต้อง ลองตรวจอีกครั้ง'));
      return new Response(null, { status: 303, headers: { ...HEADERS, Location: '/', 'Set-Cookie': `kubh_gate=${pass}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000` } });
    }
    const cookies = cookiesOf(req); const inside = cookies.kubh_gate === pass;
    if (!url.pathname.startsWith('/api/')) {
      if (!inside) return page(401, gate(site));
      return url.pathname === '/' ? page(200, (await env.ASSETS.fetch(new Request(`${url.origin}/`))).body) : page(404, 'Not found');
    }
    if (!inside) return refuse(403, 'กรุณาโหลดหน้าใหม่แล้วใส่รหัสเข้าชม');
    let body = {};
    if (req.method === 'POST') {
      if (!/^application\/json\b/.test(req.headers.get('content-type') ?? '')) return refuse(415, 'รองรับเฉพาะ JSON');
      const raw = await req.arrayBuffer(); if (raw.byteLength > 64 * 1024) return refuse(413, 'ข้อมูลใหญ่เกินไป');
      try { body = JSON.parse(new TextDecoder().decode(raw) || '{}'); } catch { body = null; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return refuse(400, 'รูปแบบข้อมูลไม่ถูกต้อง');
    } else if (req.method !== 'GET') return refuse(405, 'ไม่รองรับ');
    const session = site === 'booking' ? { kubh_guest: cookies.kubh_guest } : { kubh_staff: cookies.kubh_staff };
    const out = await ask('/api', { site, method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, cookies: session, ip });
    const k = out.cookie;
    return json(out.status, out.body, k ? { 'Set-Cookie': `${k.name}=${k.value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${k.maxAge}` } : {});
  },
};
