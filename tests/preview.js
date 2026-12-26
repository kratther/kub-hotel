// Runs the built static preview (dist/preview) under a strict CSP: one page plays guest and staff in turn.
import http from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = resolve('dist/preview'); const out = resolve(process.env.E2E_OUT ?? 'test-results'); mkdirSync(out, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:";
const server = http.createServer(async (q, r) => {
  const p = new URL(q.url, 'http://x').pathname; const f = join(root, p === '/' ? 'index.html' : p);
  const b = f.startsWith(root) ? await readFile(f).catch(() => null) : null;
  r.writeHead(b ? 200 : 404, { 'Content-Type': MIME[extname(f)] ?? 'text/plain', 'Content-Security-Policy': CSP }); r.end(b ?? '');
});
await new Promise((ok) => server.listen(4395, '127.0.0.1', ok));
const browser = await chromium.launch(); const p = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'th-TH' }); p.setDefaultTimeout(6000);
const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text())); p.on('requestfailed', (q) => errors.push('failed ' + q.url()));
const tap = (name, o = {}) => p.getByRole('button', { name, ...o }).first().click();
const to = async (r) => { await p.evaluate((h) => { location.hash = h; }, r); await p.waitForFunction((h) => document.body.dataset.route === h, r); };
let code = 1;
try {
  const t0 = Date.now(); await p.goto('http://127.0.0.1:4395/'); await p.locator('.hotel').first().waitFor({ timeout: 20000 }); console.log(`พร้อมใช้ใน ${Date.now() - t0} ms`);
  await tap('เลือก Standard ที่ KUB Hotel ริมน้ำ'); await tap('เข้าสู่ระบบแล้วจอง'); await tap(/มะลิ/); await tap('ยืนยันการจอง'); await tap('จำลองว่าชำระสำเร็จ');
  await p.locator('.tag', { hasText: 'ยืนยันแล้ว' }).waitFor(); const ref = await p.locator('article b.num').first().innerText();
  await to('hotel'); await tap(/^Front Desk ริมน้ำ/); await p.locator('tr', { hasText: ref }).click(); await tap('เช็กอิน', { exact: true }); await p.getByRole('button', { name: 'เช็กเอาต์', exact: true }).waitFor(); await tap('ปิด', { exact: true });
  await to('stay'); await tap('Room service'); await tap('เพิ่ม ชาเย็น'); await tap('ส่งคำขอ'); await p.locator('.tag', { hasText: 'รอรับเรื่อง' }).waitFor();
  await to('coupons'); await tap('ใช้คูปอง'); await tap(/เจ้าหน้าที่สแกน/); const qr = await p.locator('.code').innerText(); await tap('ปิด', { exact: true });
  await to('hotel-me'); await tap('ออกจากระบบ'); await tap(/^Kitchen ริมน้ำ/); await p.getByRole('heading', { name: 'สแกนคูปอง' }).waitFor();
  await p.locator('input[name=code]').fill(qr); await tap('ตรวจคูปอง'); await tap('ยืนยันใช้สิทธิ์'); await p.locator('#scan-out', { hasText: 'ใช้สิทธิ์แล้ว' }).waitFor();
  await p.locator('input[name=code]').fill(qr); await tap('ตรวจคูปอง'); await p.getByText('QR นี้ถูกใช้ไปแล้ว').waitFor();
  await to('hotel-queue'); await tap(/^รับงาน/); await tap(/^เริ่มทำ/); await tap(/^เสร็จแล้ว/); await p.getByText('ไม่มีงานค้าง').waitFor();
  await to('hotel-me'); await tap('ออกจากระบบ'); await tap(/^Front Desk ริมน้ำ/); await p.locator('tr', { hasText: ref }).click(); await tap(/รับชำระ/); await p.locator('#toast', { hasText: 'รับชำระ' }).waitFor(); await tap('เช็กเอาต์', { exact: true }); await p.getByText(/ใบเสร็จ RIMNAM/).waitFor();
  await tap('ปิด', { exact: true }); await to('account'); await p.getByText(/^RIMNAM-/).waitFor(); await to('stay'); await p.getByText('บริการเปิดเมื่อเช็กอินแล้ว').waitFor();
  await p.screenshot({ path: join(out, 'preview-end.png') }); assert.equal(errors.join(' ; '), ''); console.log('PASS | preview: จอง เช็กอิน สั่งบริการ ใช้คูปอง กันใช้ซ้ำ เช็กเอาต์ ใบเสร็จ'); code = 0;
} catch (e) { console.log('FAIL | preview |', e.message.slice(0, 500), errors.join(' ; ')); await p.screenshot({ path: join(out, 'preview-fail.png') }); }
await browser.close(); server.close(); process.exit(code);
