// Auto-escaping templates: every interpolated value is text unless it was itself made by html``.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const put = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(put).join('') : v === null || v === undefined || v === false ? '' : esc(v));
export const html = (s, ...v) => new Safe(s.reduce((a, x, i) => a + put(v[i - 1]) + x));
export const trusted = (s) => new Safe(s); // only for markup produced by our own code or the QR library

export const $ = (s, r = document) => r.querySelector(s);
export const baht = (n) => (n / 100).toLocaleString('th-TH', { maximumFractionDigits: 2 }) + ' บาท';
const F = (o) => new Intl.DateTimeFormat('th-TH-u-ca-gregory-nu-latn', o);
const D = F({ day: 'numeric', month: 'short', timeZone: 'UTC' }), W = F({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const T = F({ hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' }), DT = F({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
const u = (d) => new Date(d + 'T00:00:00Z');
export const day = (d) => D.format(u(d)), wday = (d) => W.format(u(d)), time = (t) => T.format(t), stamp = (t) => DT.format(t);
export const plus = (d, n) => new Date(u(d).getTime() + n * 864e5).toISOString().slice(0, 10);

const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', list: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
  broom: '<path d="M14 3 11 12M7 12h9l2 9H5z M9 17v4M13 17v4"/>', towel: '<path d="M4 5h16v4H4zM6 9v11h12V9M6 16h12"/>', soap: '<rect x="5" y="9" width="10" height="12" rx="2"/><path d="M8 9V6h4v3M10 6V3h5M19 8v.01M20 12v.01"/>',
  cup: '<path d="M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 5h-2M8 2v3M12 2v3"/>', tray: '<path d="M3 18h18M5 15a7 7 0 0 1 14 0zM12 8V5M10 5h4M6 21h12"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-8M21 20H3"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', job: '<path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 20h2"/>', ticket: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 7v10"/>',
  bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>', log: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', ok: '<path d="m5 12 5 5 9-11"/>', left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>', org: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', out: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9"/>',
};
export const icon = (n) => trusted(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`);

const win = (x, y, w, h, cols, rows, on) => { let s = ''; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) s += `<rect x="${x + c * w * 1.7}" y="${y + r * h * 1.6}" width="${w}" height="${h}" fill="${(r * 3 + c * 5) % 4 < on ? '#FEA801' : '#0b3fae'}"/>`; return s; };
const SC = {
  river: `<rect width="400" height="200" fill="#013094"/><circle cx="318" cy="48" r="24" fill="#FEA801"/><path d="M0 128h60V84h34v44h30V62h16V40l8-14 8 14v22h16v66h228v40H0z" fill="#01205f"/><rect x="196" y="38" width="104" height="100" fill="#fff"/><g>${win(206, 48, 9, 10, 6, 5, 2)}</g><path d="M188 138h120v8H188z" fill="#FEA801"/><rect y="146" width="400" height="54" fill="#0b3fae"/><path d="M0 160h90M130 172h120M280 160h120M40 186h100M220 188h150" stroke="#fff" stroke-width="2.5" opacity=".6"/><path d="M52 150h70l-10 14H64z" fill="#fff"/><path d="M68 150v-12h36v12" fill="#FEA801"/>`,
  mountain: `<rect width="400" height="200" fill="#dfe8fa"/><circle cx="86" cy="52" r="24" fill="#FEA801"/><path d="m0 150 90-80 60 50 80-96 90 90 80-50v136H0z" fill="#5e7fc9"/><path d="m230 24 30 30-18 8-14-6-20-4z" fill="#fff"/><path d="m0 170 110-44 130 34 160-54v94H0z" fill="#013094"/><path d="M150 112l56-30 56 30v52H150z" fill="#fff"/><path d="m142 116 64-36 64 36" fill="none" stroke="#FEA801" stroke-width="7"/><g>${win(164, 120, 10, 12, 5, 2, 3)}</g><path d="M40 176l12-34 12 34zM320 172l14-40 14 40zM350 180l12-34 12 34z" fill="#01205f"/>`,
  sea: `<rect width="400" height="200" fill="#fff"/><circle cx="90" cy="92" r="46" fill="#FEA801"/><rect y="92" width="400" height="108" fill="#013094"/><path d="M0 106h70M110 116h120M30 130h90M160 138h60" stroke="#fff" stroke-width="2.5" opacity=".55"/><path d="M400 92v108H150c50-10 80-34 130-40 50-6 70-40 120-68z" fill="#ffe7b5"/><rect x="286" y="34" width="78" height="112" fill="#01205f"/><g>${win(294, 44, 9, 10, 4, 6, 2)}</g><path d="M252 160c0-30-4-50 4-74" stroke="#01205f" stroke-width="5" fill="none"/><path d="M256 86c-22-10-34 0-40 12 14-6 26-6 40-12zm0 0c0-22 16-28 30-24-6 12-18 16-30 24zm0 0c18-4 30 6 32 20-12-4-22-10-32-20zm0 0c-12-18-28-16-36-8 12 4 24 4 36 8z" fill="#013094"/>`,
};
export const scene = (n) => trusted(`<svg class="scene" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${SC[n]}</svg>`);
export const heroArt = trusted(`<svg class="art" viewBox="0 0 1200 300" preserveAspectRatio="xMaxYMax slice" aria-hidden="true"><circle cx="1010" cy="70" r="42" fill="#FEA801"/><path d="M0 230h120v-60h70v60h60v-90h90v90h70v-40h110v40h680v70H0z" fill="#01205f"/><rect x="700" y="70" width="220" height="230" fill="#fff"/><rect x="920" y="130" width="130" height="170" fill="#cfdcf7"/>${win(718, 88, 16, 20, 7, 6, 2)}${win(936, 148, 14, 18, 4, 5, 3)}<path d="M690 60h240v12H690zM910 122h150v10H910z" fill="#FEA801"/><path d="M640 300c0-34 10-52 26-52s26 18 26 52zM1064 300c0-40 12-62 30-62s30 22 30 62z" fill="#0b3fae"/></svg>`);

// ---------- room illustrations (stand-ins until real photos are added) ----------
const frame = (s) => trusted(`<svg class="scene" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s}</svg>`);
const viewAt = (n, x, y, w, h) => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice">${SC[n]}</svg><path d="M${x} ${y}h${w}v${h}h${-w}zM${x + w / 2} ${y}v${h}" fill="none" stroke="#fff" stroke-width="5"/>`;
const wall = '<rect width="400" height="240" fill="#dfe8fa"/><rect y="186" width="400" height="54" fill="#e9c98a"/><path d="M0 186h400" stroke="#fff" stroke-width="5"/>';
const bed = (x, w) => `<rect x="${x}" y="104" width="${w}" height="60" rx="8" fill="#01205f"/><rect x="${x - 4}" y="150" width="${w + 8}" height="50" rx="8" fill="#fff"/><rect x="${x - 4}" y="168" width="${w + 8}" height="34" rx="6" fill="#013094"/><rect x="${x - 4}" y="166" width="${w + 8}" height="9" fill="#FEA801"/>${w > 80 ? `<rect x="${x + 8}" y="136" width="${w / 2 - 14}" height="22" rx="8" fill="#fff" stroke="#c5d2ee"/><rect x="${x + w / 2 + 6}" y="136" width="${w / 2 - 14}" height="22" rx="8" fill="#fff" stroke="#c5d2ee"/>` : `<rect x="${x + 8}" y="136" width="${w - 16}" height="22" rx="8" fill="#fff" stroke="#c5d2ee"/>`}<path d="M${x + 4} 200v12M${x + w - 4} 200v12" stroke="#01205f" stroke-width="6"/>`;
const lamp = (x) => `<rect x="${x}" y="166" width="30" height="38" rx="3" fill="#b98a3e"/><path d="M${x + 15} 166v-16" stroke="#01205f" stroke-width="3"/><path d="M${x + 4} 150h22l-5-18h-12z" fill="#FEA801"/>`;
const sofa = (x) => `<rect x="${x}" y="142" width="112" height="44" rx="10" fill="#5e7fc9"/><rect x="${x - 8}" y="160" width="128" height="38" rx="10" fill="#013094"/><rect x="${x + 14}" y="148" width="26" height="24" rx="5" fill="#FEA801"/><path d="M${x + 2} 198v10M${x + 110} 198v10" stroke="#01205f" stroke-width="5"/>`;
const curtain = (x) => `<path d="M${x} 30h20q-8 70 0 130h-20z" fill="#FEA801"/>`;
export function roomArt(kind, view) {
  const last = kind.split('_').at(-1); const key = ['dlx', 'fam'].includes(last) ? last : 'std';
  const bedroom = { std: ['เตียงและมุมพักผ่อน', wall + viewAt(view, 252, 38, 112, 104) + curtain(238) + bed(76, 128) + lamp(34) + lamp(216) + '<rect x="318" y="156" width="66" height="7" fill="#b98a3e"/><path d="M324 163v44M378 163v44" stroke="#b98a3e" stroke-width="5"/>'],
    dlx: ['เตียงคิงและมุมนั่งเล่น', wall + viewAt(view, 238, 30, 146, 104) + curtain(222) + bed(52, 142) + lamp(12) + sofa(258)], fam: ['ห้องนอนหลัก', wall + viewAt(view, 254, 34, 120, 104) + curtain(238) + bed(66, 146) + lamp(26) + lamp(224) + '<rect x="296" y="150" width="78" height="54" rx="4" fill="#b98a3e"/><path d="M296 177h78M331 163h8M331 190h8" stroke="#01205f" stroke-width="2.5"/>'] }[key];
  const extra = { dlx: [['ระเบียงส่วนตัว', `<svg width="400" height="200" viewBox="0 0 400 200" preserveAspectRatio="none">${SC[view]}</svg><rect y="186" width="400" height="54" fill="#e9c98a"/><path d="M0 132h400M0 186h400${Array.from({ length: 17 }, (_, i) => `M${i * 25} 132v54`).join('')}" stroke="#fff" stroke-width="4"/><circle cx="200" cy="172" r="30" fill="#FEA801"/><path d="M200 176v46M180 222h40" stroke="#01205f" stroke-width="6"/><path d="M96 156v36h42v30M96 192v30M304 156v36h-42v30M304 192v30" stroke="#01205f" stroke-width="7" fill="none"/>`]],
    fam: [['ห้องนอนที่สอง', wall + viewAt(view, 150, 30, 100, 82) + bed(40, 78) + bed(282, 78) + lamp(185)], ['ห้องนั่งเล่น', wall + viewAt(view, 22, 34, 110, 90) + '<rect x="246" y="62" width="122" height="72" rx="4" fill="#01205f"/><rect x="236" y="164" width="142" height="26" rx="3" fill="#b98a3e"/>' + sofa(70) + '<ellipse cx="216" cy="214" rx="44" ry="10" fill="#FEA801"/>']] }[key] ?? [];
  const tub = key === 'fam' ? '<path d="M232 146h146v30q0 28-28 28h-90q-28 0-28-28z" fill="#fff"/><path d="M226 146h158" stroke="#FEA801" stroke-width="7"/><path d="M356 146v-34h-18v10" stroke="#01205f" stroke-width="5" fill="none"/>' : '<path d="M250 30h126v172H250z" fill="#9fb4de" opacity=".55"/><path d="M250 30v172M376 30v172" stroke="#fff" stroke-width="5"/><path d="M350 200V62h-32v10" stroke="#01205f" stroke-width="5" fill="none"/><path d="M300 72h36l6 12h-48z" fill="#FEA801"/><path d="M302 94v20M318 94v30M334 94v20" stroke="#fff" stroke-width="3"/>';
  const bath = ['ห้องน้ำ', `<rect width="400" height="240" fill="#cfdcf7"/><path d="${Array.from({ length: 9 }, (_, i) => `M${i * 50} 0v200`).join('')}M0 50h400M0 100h400M0 150h400" stroke="#fff" stroke-width="2"/><rect y="200" width="400" height="40" fill="#013094"/><rect x="44" y="34" width="112" height="82" rx="41" fill="#fff" stroke="#FEA801" stroke-width="6"/><rect x="26" y="146" width="148" height="12" rx="3" fill="#fff"/><rect x="36" y="158" width="128" height="44" fill="#b98a3e"/><path d="M100 146v-16h16" stroke="#01205f" stroke-width="5" fill="none"/><path d="M190 96h34v52h-34z" fill="#fff"/><path d="M190 134h34" stroke="#FEA801" stroke-width="5"/>${tub}`];
  return [bedroom, ...extra, bath, ['ภายนอกโรงแรม', `<svg width="400" height="240" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice">${SC[view]}</svg>`]].map(([label, s]) => ({ label, art: frame(s) }));
}

export const logo = (href) => html`<a class="logo" href="${href}" aria-label="KUB Hotel"><img src="assets/kub-logo.png" alt="KUB" data-logo><span>Hotel</span></a>`;
const TONE = { pending: 'y', confirmed: '', checked_in: 'n', checked_out: 'x', cancelled: 'r', expired: 'x', no_show: 'r', new: 'y', accepted: '', in_progress: 'n', done: 'g' };
export const tag = (s, label) => html`<span class="tag ${TONE[s]}">${label}</span>`;

let tt;
export function toast(msg, bad) {
  const t = $('#toast'); t.innerHTML = html`<div class="${bad ? 'err' : ''}">${msg}</div>`;
  t.popover = 'manual'; try { t.hidePopover(); } catch { /* not open */ } t.showPopover(); // popover keeps it above an open dialog
  clearTimeout(tt); tt = setTimeout(() => { try { t.hidePopover(); } catch { /* closed */ } t.textContent = ''; }, bad ? 6000 : 3500);
}
let onClose;
export function openDialog(title, body, closed) {
  const d = $('#dlg'); const prev = onClose; onClose = null; prev?.();
  d.innerHTML = html`<div class="dh"><h2 id="dlg-title">${title}</h2><button type="button" data-act="close" aria-label="ปิด">${icon('x')}</button></div><div class="db">${body}</div>`;
  onClose = closed; if (!d.open) d.showModal(); d.scrollTop = 0; return $('.db', d);
}
const cleared = () => { const f = onClose; onClose = null; $('#dlg').innerHTML = ''; f?.(); };
export const closeDialog = () => { if ($('#dlg').open) { $('#dlg').close(); cleared(); } };
// 'close' fires later than close(): by then another dialog may already be open, so leave that one alone.
$('#dlg').addEventListener('close', () => { if (!$('#dlg').open && $('#dlg').firstChild) cleared(); });

export const lines = (rows) => html`<div class="lines num">${rows.map(([a, b, sum]) => html`<div class="${sum ? 'sum' : ''}"><span>${a}</span><span>${b}</span></div>`)}</div>`;

const loadScript = (src) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
const once = {}; const lib = (src) => (once[src] ??= loadScript(src));
export async function qrSvg(text) { await lib('vendor/qrcode.js'); const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return trusted(q.createSvgTag({ cellSize: 6, margin: 12, scalable: true })); }
const decode = async (cv) => { await lib('vendor/jsQR.js'); const x = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height); return window.jsQR(x.data, x.width, x.height)?.data ?? null; };
export async function decodeFile(file) {
  const im = await createImageBitmap(file); const k = Math.min(1, 1200 / Math.max(im.width, im.height));
  const cv = document.createElement('canvas'); cv.width = im.width * k; cv.height = im.height * k; cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); return decode(cv);
}
/** Starts the camera and calls found(text) once. Returns a stop function. */
export async function camera(video, found) {
  const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); let on = true;
  const stop = () => { on = false; st.getTracks().forEach((t) => t.stop()); }; video.srcObject = st; await video.play();
  const cv = document.createElement('canvas');
  (async () => { while (on) { if (video.videoWidth) { cv.width = video.videoWidth; cv.height = video.videoHeight; cv.getContext('2d').drawImage(video, 0, 0); const t = await decode(cv); if (t && on) { stop(); found(t); return; } } await new Promise((r) => setTimeout(r, 200)); } })();
  return stop;
}
export const scanner = (id, preview) => html`<div class="scan stack" id="${id}"><video playsinline muted hidden></video>
  <div class="row">${!preview && html`<button type="button" class="navy" data-act="cam">${icon('qr')} เปิดกล้องสแกน</button>`}<label class="btn">เลือกรูป QR<input type="file" accept="image/*" data-qrfile hidden></label></div></div>`;
