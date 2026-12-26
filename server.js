import http from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openNodeDb, nodeCrypto } from './src/platform/node.js';
import { openSchema } from './src/core/schema.js';
import { createApp } from './src/core/app.js';
import { setupState } from './src/core/admin.js';
import { newCode } from './src/core/shared.js';
import { seed } from './src/core/seed.js';
import { DemoPayment } from './src/adapters/payment.js';
import { DisabledEnterprise } from './src/adapters/enterprise.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

// Each site serves its own page, scripts and API. 'both' is one combined address used by the API tests.
const HOME = { booking: 'index.html', management: 'management.html', both: 'index.html' };
const HIDDEN = { booking: ['management.html', 'js/hotel.js'], management: ['index.html', 'js/guest.js'], both: [] };

/** One database and one set of rules, behind one HTTP server per site. */
export function createSites(sites, { dbPath, demo = true, now = () => Date.now(), secureCookies = false, setupCode }) {
  mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  const db = openNodeDb(dbPath);
  const ctx = { db, now, crypto: nodeCrypto, demo, setupCode, payment: new DemoPayment(), enterprise: new DisabledEnterprise(), log: (e) => console.error(e) };
  if (openSchema(db) && demo) seed(ctx);
  const app = createApp(ctx);

  const send = (res, status, body, headers = {}) => { res.writeHead(status, { ...HEADERS, ...headers }); res.end(body); };
  const json = (res, status, body, headers) => send(res, status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });

  const serve = (site) => http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local');
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '');
        const file = normalize(join(PUBLIC, url.pathname === '/' ? HOME[site] : decodeURIComponent(url.pathname)));
        if (!file.startsWith(PUBLIC + sep) || HIDDEN[site].some((f) => file === join(PUBLIC, f))) return send(res, 404, 'Not found');
        const data = await readFile(file).catch(() => null);
        return data ? send(res, 200, req.method === 'HEAD' ? '' : data, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }) : send(res, 404, 'Not found');
      }
      let body = {};
      if (req.method === 'POST') {
        // CSRF: SameSite=Strict cookies + JSON only + same-origin check.
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) return json(res, 403, { error: 'bad_origin', message: 'คำขอมาจากเว็บไซต์อื่น' });
        if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'json_only', message: 'รองรับเฉพาะ JSON' });
        let size = 0; const chunks = [];
        for await (const ch of req) { size += ch.length; if (size > 64 * 1024) { json(res, 413, { error: 'too_large', message: 'ข้อมูลใหญ่เกินไป' }, { Connection: 'close' }); return; } chunks.push(ch); }
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return json(res, 400, { error: 'bad_json', message: 'รูปแบบข้อมูลไม่ถูกต้อง' }); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { error: 'bad_json', message: 'รูปแบบข้อมูลไม่ถูกต้อง' });
      } else if (req.method !== 'GET') return json(res, 405, { error: 'method', message: 'ไม่รองรับ' });
      const cookies = Object.fromEntries((req.headers.cookie ?? '').split(';').map((x) => x.trim().split('=')).filter((x) => x.length === 2));
      const out = await app({ site, method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, cookies, ip: req.socket.remoteAddress ?? '' });
      const k = out.cookie;
      json(res, out.status, out.body, k ? { 'Set-Cookie': `${k.name}=${k.value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${k.maxAge}${secureCookies ? '; Secure' : ''}` } : {});
    } catch (e) { console.error(e); if (!res.headersSent) json(res, 500, { error: 'server_error', message: 'ระบบขัดข้อง' }); }
  });
  const servers = sites.map(serve); let open = servers.length;
  for (const x of servers) x.on('close', () => { if (--open === 0) db.close(); });
  return { servers, ctx };
}
export function createServer({ site = 'both', ...options }) { const { servers: [server], ctx } = createSites([site], options); return { server, ctx }; }

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 4310); const host = process.env.HOST ?? '127.0.0.1';
  const ports = [port, Number(process.env.MANAGEMENT_PORT ?? port + 1)];
  const setupCode = process.env.ADMIN_SETUP_CODE || newCode({ crypto: nodeCrypto }, 12).match(/.{4}/g).join('-');
  const { servers, ctx } = createSites(['booking', 'management'], {
    dbPath: process.env.KUB_HOTEL_DB ?? join(ROOT, 'data', 'dev.sqlite'),
    setupCode, demo: process.env.DEMO !== '0', secureCookies: process.env.COOKIE_SECURE === '1',
  });
  await Promise.all(servers.map((x, i) => new Promise((ok) => x.listen(ports[i], host, ok))));
  console.log(`KUB Hotel Booking:    http://${host}:${ports[0]}\nKUB Hotel Management: http://${host}:${ports[1]}`);
  if (setupState(ctx) && !process.env.ADMIN_SETUP_CODE) console.log(`รหัสตั้งค่าระบบ สำหรับสร้าง Super Admin คนแรก: ${setupCode} (เปลี่ยนทุกครั้งที่เริ่มเซิร์ฟเวอร์)`);
}
