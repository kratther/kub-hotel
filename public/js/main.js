import { get, post } from './api.js';
import { $, html, icon, logo, toast, closeDialog, camera, decodeFile } from './ui.js';

// "booking" and "management" are separate sites. Only the preview page shows both, with a switch between them.
export const SITE = document.documentElement.dataset.site; const BOTH = SITE === 'both';
export const S = { meta: null, guest: null, staff: null };
export const views = {}; export const acts = {}; export const forms = {};
let token = 0; let timer = null; let lastJson = ''; let stopCam = null;

// Resolves once the new screen is drawn, so a caller can safely open a dialog on top of it.
let arrived = null;
export const go = (r) => { if (location.hash === '#' + r) return show(); return new Promise((ok) => { arrived = ok; location.hash = r; }); };
export const refresh = () => show(true);
const isHotel = (r) => r.startsWith('hotel');
/** The route to show: a link that belongs to the other site falls back to this site's first page. */
const routeNow = () => { const r = location.hash.slice(1); const home = SITE === 'management' ? 'hotel' : 'search'; return !r || (!BOTH && isHotel(r) !== (SITE === 'management')) ? home : r; };

export function chrome(route) {
  const hotel = isHotel(route); const stay = ['stay', 'services', 'coupons', 'bill'].includes(route); const me = hotel ? S.staff : S.guest;
  document.body.classList.toggle('staff', hotel && !!S.staff);
  $('#note').textContent = S.meta.demo ? (S.meta.preview ? 'ตัวอย่างใช้ข้อมูลจำลอง ทำงานในหน้านี้เท่านั้น และเริ่มใหม่เมื่อโหลดหน้าอีกครั้ง' : 'ระบบทดลอง: ข้อมูลและการชำระเงินเป็นข้อมูลจำลองทั้งหมด') : '';
  $('#top').innerHTML = html`<div class="wrap bar">${logo(hotel ? '#hotel' : '#search')}<b class="part">${hotel ? 'Management' : 'Booking'}</b>
    ${BOTH ? html`<nav class="sys" aria-label="เลือกระบบ">${[['search', 'ลูกค้า', !hotel], ['hotel', 'โรงแรม', hotel]].map(([r, l, on]) => html`<a href="#${r}" ${on ? html`aria-current="page"` : ''}>${l}</a>`)}</nav>`
    : me ? html`<a class="me" href="#${hotel ? 'hotel-me' : 'account'}">${icon('user')}<span>${me.name}</span></a>` : ''}</div>`;
  const im = $('[data-logo]'); im.onerror = () => { const b = document.createElement('b'); b.className = 'kub'; b.textContent = 'KUB'; im.replaceWith(b); };
  $('#dock').innerHTML = hotel ? '' : html`${[['search', 'ค้นหา', 'search'], ['bookings', 'การจอง', 'list'], ['stay', 'เข้าพัก', 'key'], ['account', 'บัญชี', 'user']].map(([r, l, i]) => html`<a href="#${r}" ${route === r || (r === 'stay' && stay) ? html`aria-current="page"` : ''}>${icon(i)}${l}</a>`)}`;
  views.side?.(route);
}
export async function show(keep) {
  if (location.hash === '#main') return; const route = routeNow();
  const v = views[route] ?? (route.startsWith('room-') ? views.room : isHotel(route) ? views.hotel : views.search); const my = ++token; clearTimeout(timer);
  if (!keep) { closeDialog(); stopCam?.(); stopCam = null; }
  try {
    const data = await (v.load?.() ?? null); if (my !== token) return;
    lastJson = JSON.stringify(data); chrome(route); $('#main').innerHTML = v.render(data); document.body.dataset.route = route;
    if (!keep) { scrollTo(0, 0); if (document.activeElement !== document.body) $('#main').focus({ preventScroll: true }); }
    v.after?.(data); if (v.poll) tick(v, my);
  } catch (e) {
    if (my !== token) return;
    document.body.dataset.route = route;
    if (e.status === 401) { S[isHotel(route) ? 'staff' : 'guest'] = null; chrome(route); $('#main').innerHTML = views.login.render(isHotel(route) ? 'staff' : 'guest', keep ? 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง' : ''); return; }
    chrome(route); $('#main').innerHTML = html`<div class="wrap sect"><div class="empty"><h2>เปิดหน้านี้ไม่ได้</h2><p>${e.message}</p><button data-act="reload">ลองใหม่</button></div></div>`;
    if (!e.status) console.error(e);
  }
}
function tick(v, my) {
  timer = setTimeout(async () => {
    if (my !== token) return;
    const a = document.activeElement; const busy = document.hidden || (a && $('#main').contains(a) && a.matches('input,textarea,select'));
    if (!busy) try {
      const d = await v.load(); if (my !== token) return; const j = JSON.stringify(d);
      if (j !== lastJson) { lastJson = j; const ae = document.activeElement?.dataset; const k = ae?.act && `[data-act="${ae.act}"]${ae.id ? `[data-id="${ae.id}"]` : ''}`; $('#main').innerHTML = v.render(d); v.after?.(d); if (k) $('#main').querySelector(k)?.focus(); }
    } catch (e) { if (e.status === 401) return show(true); }
    if (my === token) tick(v, my);
  }, v.poll);
}
const run = async (el, f) => {
  const b = el.matches('form') ? el.querySelector('[type=submit]') : el; if (b?.dataset.busy) return; if (b) { b.dataset.busy = 1; b.setAttribute('aria-busy', 'true'); }
  try { await f(); } catch (e) { if (!e.status && e.code !== 'offline') console.error(e); toast(e.message, true); } finally { if (b) { delete b.dataset.busy; b.removeAttribute('aria-busy'); } }
};
document.addEventListener('click', (e) => { const t = e.target.closest('[data-act]'); if (!t || t.disabled) return; const f = acts[t.dataset.act]; if (f) run(t, () => f(t.dataset, t)); });
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-act]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('submit', (e) => { const f = forms[e.target.dataset.form]; if (!f) return; e.preventDefault(); run(e.target, () => f(Object.fromEntries(new FormData(e.target)), e.target)); });
const scanned = (box, text) => { const f = box.closest('form') ?? box.parentElement.querySelector('form'); f.elements.code.value = text; f.requestSubmit(); };
document.addEventListener('change', (e) => { if (!e.target.matches('[data-qrfile]')) return; run(e.target, async () => { const t = await decodeFile(e.target.files[0]); if (!t) throw Object.assign(new Error('อ่าน QR จากรูปนี้ไม่ได้ ลองรูปที่ชัดขึ้นหรือพิมพ์รหัส'), { code: 'offline' }); scanned(e.target.closest('.scan'), t); }); });
Object.assign(acts, {
  close: () => closeDialog(), reload: () => show(),
  cam: async (d, el) => { const box = el.closest('.scan'); const v = $('video', box); v.hidden = false;
    try { stopCam = await camera(v, (t) => { v.hidden = true; scanned(box, t); }); } catch { v.hidden = true; toast('เปิดกล้องไม่ได้ ใช้การพิมพ์รหัสหรือเลือกรูป QR แทน', true); } },
});
$('#dlg').addEventListener('close', () => { if ($('#dlg').open) return; stopCam?.(); stopCam = null; });

export async function start() {
  const booking = SITE !== 'management'; const management = SITE !== 'booking';
  await import('./login.js'); if (booking) await import('./guest.js'); if (management) await import('./hotel.js');
  S.meta = await get('/api/meta');
  if (booking) S.guest = await get('/api/guest/me').catch(() => null);
  if (management) S.staff = await get('/api/staff/me').catch(() => null);
  addEventListener('hashchange', async () => { const f = arrived; arrived = null; await show(); f?.(); }); await show();
}
if (!window.KUB_PREVIEW) start();
