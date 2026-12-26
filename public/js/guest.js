import { get, post } from './api.js';
import { $, html, icon, scene, heroArt, tag, toast, openDialog, closeDialog, lines, baht, day, wday, stamp, plus, qrSvg, scanner, roomArt } from './ui.js';
import { S, views, acts, forms, go, show, refresh, chrome } from './main.js';

const find = { q: '', check_in: '', check_out: '', guests: 2 }; let results = null; let sel = null;
const CAT = [['housekeeping', 'แม่บ้าน', 'broom'], ['towel', 'ผ้าเช็ดตัว', 'towel'], ['amenity', 'ของใช้ในห้อง', 'soap'], ['breakfast', 'อาหารเช้าที่ห้อง', 'cup'], ['room_service', 'Room service', 'tray']];
const opt = (v, l, on) => html`<option value="${v}" ${on ? html`selected` : ''}>${l}</option>`;

// ---------- sign in ----------
const authForm = (kind, mode, msg) => html`<form data-form="auth" class="stack"><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="mode" value="${mode}">
  ${msg && html`<p class="alert">${msg}</p>`}
  ${mode === 'register' && html`<label>ชื่อและนามสกุล<input name="name" autocomplete="name" required minlength="2" maxlength="80"></label><label>เบอร์โทร (ไม่บังคับ)<input name="phone" type="tel" autocomplete="tel" maxlength="20"></label>`}
  <label>อีเมล<input name="email" type="email" autocomplete="username" required></label>
  <label>รหัสผ่าน${mode === 'register' ? ' อย่างน้อย 8 ตัว' : ''}<input name="password" type="password" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}" required minlength="${mode === 'register' ? 8 : 1}"></label>
  <button class="go full" type="submit">${mode === 'register' ? 'สร้างบัญชี' : 'เข้าสู่ระบบ'}</button>
  ${kind === 'guest' && html`<button type="button" class="plain" data-act="auth-mode" data-mode="${mode === 'register' ? 'login' : 'register'}">${mode === 'register' ? 'มีบัญชีแล้ว เข้าสู่ระบบ' : 'ยังไม่มีบัญชี สร้างบัญชีใหม่'}</button>`}
  ${mode === 'login' && S.meta.accounts.length > 0 && html`<div class="info stack"><p>บัญชีทดลอง: แตะเพื่อเข้าใช้ทันที</p><div class="chips">${S.meta.accounts.filter((a) => a.kind === kind).map((a) => html`<button type="button" data-act="demo" data-kind="${kind}" data-email="${a.email}">${a.label}</button>`)}</div></div>`}</form>`;
views.login = { render: (kind, msg) => html`<div class="wrap sect"><div class="box stack" style="max-width:480px;margin:auto"><h1>${kind === 'staff' ? 'เข้าสู่ระบบโรงแรม' : 'เข้าสู่ระบบ'}</h1><p class="muted">${kind === 'staff' ? 'เห็นเมนูตามบทบาทและโรงแรมที่คุณสังกัด' : 'บัญชีเดียวใช้ทั้งจองห้องและระหว่างเข้าพัก'}</p>${authForm(kind, 'login', msg)}</div></div>` };
let after = null;
const askLogin = (then) => { after = then; openDialog('เข้าสู่ระบบเพื่อจองต่อ', authForm('guest', 'login')); };
async function signedIn(kind, u) {
  S[kind] = u; const f = after; after = null;
  if (f) { chrome('search'); return f(); }
  closeDialog(); return show();
}
forms.auth = async (f) => { const { kind, mode, ...b } = f; await signedIn(kind, await post(`/api/${kind}/${mode}`, b)); };
acts['auth-mode'] = (d, el) => { el.closest('form').outerHTML = authForm('guest', d.mode); };
acts.demo = async (d) => signedIn(d.kind, await post(`/api/${d.kind}/login`, { email: d.email, password: 'kubhotel-demo' }));
acts['guest-out'] = async () => { await post('/api/guest/logout'); S.guest = null; show(); };

// ---------- room page ----------
const slug = (id) => id.replace('rt_', 'room-').replaceAll('_', '-');
let R = null;
views.room = {
  load: async () => { find.check_in ||= S.meta.today; find.check_out ||= plus(S.meta.today, 1); const id = 'rt_' + location.hash.slice(6).replaceAll('-', '_'); return (R = await get(`/api/room-types/${id}`, { check_in: find.check_in, check_out: find.check_out, guests: find.guests })); },
  render: ({ room: r, hotel: h, nights, prices }) => { const pics = r.photos?.length ? r.photos.map((f, i) => ({ label: `รูปที่ ${i + 1}`, art: html`<img class="scene" src="assets/rooms/${f}" alt="${r.name} รูปที่ ${i + 1}">` })) : roomArt(r.id, h.scene);
    return html`<div class="wrap sect"><a class="more" href="#search">กลับไปหน้าค้นหา</a>
    <section class="gal" aria-label="รูปห้อง ${r.name}"><div class="slides" tabindex="0">${pics.map((p) => html`<figure>${p.art}<figcaption>${p.label}</figcaption></figure>`)}</div><button data-act="slide" data-k="-1" aria-label="รูปก่อนหน้า">${icon('left')}</button><button data-act="slide" data-k="1" aria-label="รูปถัดไป">${icon('right')}</button></section>
    ${!r.photos?.length && html`<p class="small muted">ภาพประกอบ ใช้แทนรูปถ่ายจริงของโรงแรม</p>`}
    <div class="detail"><div class="stack" style="gap:26px"><header><p class="muted">${h.name} · ${h.area}</p><h1>${r.name}</h1><p>${r.long ?? r.description}</p></header>
      <section><h2>รายละเอียดห้อง</h2><dl class="facts">${[['ประเภทห้อง', r.name], ['ขนาด', `${r.size_sqm} ตร.ม.`], ['เตียง', r.beds], ['ผู้เข้าพัก', `สูงสุด ${r.capacity} คน`], ['แบ่งพื้นที่', r.layout], ['ห้องน้ำ', r.bathroom], ['วิว', h.view], ['ตำแหน่ง', r.floor], ['การสูบบุหรี่', r.smoking ? 'สูบได้ในห้อง' : 'ห้องปลอดบุหรี่']].filter((x) => x[1]).map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl></section>
      <section><h2>สิ่งอำนวยความสะดวกในห้อง</h2><div class="amen">${Object.entries(r.amenities ?? {}).map(([k, v]) => html`<div><h3>${k}</h3><ul>${v.map((x) => html`<li>${icon('ok')}${x}</li>`)}</ul></div>`)}</div></section>
      <section><h2>สิ่งอำนวยความสะดวกของโรงแรม</h2><ul class="fac">${(h.facilities ?? []).map((x) => html`<li>${icon('ok')}${x}</li>`)}</ul></section>
      <section><h2>เงื่อนไขการเข้าพัก</h2><dl class="facts">${[['เช็กอิน', `ตั้งแต่ ${h.check_in} น.`], ['เช็กเอาต์', `ก่อน ${h.check_out} น.`], ['ยกเลิกฟรี', `ก่อนเข้าพัก ${h.free_cancel_days} วัน หลังจากนั้นคิดราคาคืนแรก`], ['อาหารเช้า', `เพิ่มได้ ${baht(h.breakfast_price)} ต่อคนต่อวัน`]].map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl></section></div>
    <aside class="buy"><p>${wday(find.check_in)} ถึง ${wday(find.check_out)}<br>${nights} คืน · ${find.guests} คน</p><p class="price num">${baht(r.total)}</p>${prices.length > 1 && html`<details><summary>ราคาแต่ละคืน</summary>${lines(prices.map((p) => [wday(p.night), baht(p.price)]))}</details>`}
      ${!r.fits ? html`<p class="alert">ห้องนี้พักได้ไม่เกิน ${r.capacity} คน</p>` : !r.available ? html`<p class="alert">เต็มแล้วในช่วงวันที่เลือก</p>` : html`<p class="small">เหลือ ${r.available} ห้อง</p><button class="navy full" data-act="choose-room">จองห้องนี้</button>`}<a class="more" href="#search">เปลี่ยนวันหรือจำนวนคน</a></aside></div></div>`; },
};
acts.slide = (d, el) => { const s = $('.slides', el.parentElement); const n = s.children.length; const i = Math.round(s.scrollLeft / s.clientWidth); s.scrollTo({ left: ((i + Number(d.k) + n) % n) * s.clientWidth, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
document.addEventListener('keydown', (e) => { if (e.target.matches?.('.slides') && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); acts.slide({ k: e.key === 'ArrowLeft' ? -1 : 1 }, e.target); } });
acts['choose-room'] = () => pick(R.hotel, R.room, R.nights);

// ---------- 1. booking ----------
views.search = {
  load: async () => { find.check_in ||= S.meta.today; find.check_out ||= plus(S.meta.today, 1); results = await get('/api/search', find); return results; },
  render: (r) => html`<section class="hero"><div class="wrap"><h1><span class="keep">จองห้อง เช็กอิน</span> <span class="keep">แล้วพักได้เลย</span></h1><p>เลือกวันเข้าพัก ดูราคาจริงของแต่ละคืน แล้วใช้บัญชีเดียวกันสั่งบริการระหว่างพัก</p></div>${heroArt}</section>
  <div class="wrap"><form class="find" data-form="find"><label>โรงแรมหรือจังหวัด<input name="q" value="${find.q}" placeholder="เช่น เชียงใหม่" maxlength="60"></label>
    <label>เช็กอิน<input type="date" name="check_in" value="${find.check_in}" min="${S.meta.today}" required></label><label>เช็กเอาต์<input type="date" name="check_out" value="${find.check_out}" min="${plus(S.meta.today, 1)}" required></label>
    <label>แขก<select name="guests">${[1, 2, 3, 4, 5, 6].map((n) => opt(n, `${n} คน`, n === Number(find.guests)))}</select></label><button class="go" type="submit">${icon('search')} ค้นหา</button></form>
  <section class="sect stack" id="results"><div><h2>ห้องว่าง ${day(find.check_in)} ถึง ${day(find.check_out)}</h2><p class="muted">${r.nights} คืน สำหรับ ${find.guests} คน</p></div>
  ${r.hotels.length ? html`<div class="grid hotels">${r.hotels.map((h) => html`<article class="hotel">${scene(h.scene)}<div class="txt"><h2>${h.name}</h2><p class="muted">${h.area} · ${h.description}</p><p class="small">ยกเลิกฟรีก่อนเข้าพัก ${h.free_cancel_days} วัน</p></div>
    ${h.rooms.map((x) => html`<div class="room"><a class="thumb" href="#${slug(x.id)}" tabindex="-1" aria-hidden="true">${roomArt(x.id, h.scene)[0].art}</a><div><h3>${x.name}</h3><p class="small muted">${x.size_sqm} ตร.ม. · ${x.beds} · พักได้ ${x.capacity} คน</p><p class="price num">${baht(x.total)}</p><p class="small muted num">เฉลี่ยคืนละ ${baht(x.per_night)}</p><a class="more" href="#${slug(x.id)}" aria-label="ดูรูปและรายละเอียด ${x.name} ที่ ${h.name}">ดูรูปและรายละเอียด</a></div>
      ${!x.fits ? html`<span class="tag x">พักได้ไม่เกิน ${x.capacity} คน</span>` : !x.available ? html`<span class="tag r">เต็มแล้ว</span>` : html`<div class="stack" style="gap:4px"><button class="navy" data-act="choose" data-hotel="${h.id}" data-id="${x.id}" aria-label="เลือก ${x.name} ที่ ${h.name}">เลือกห้องนี้</button><small class="muted">เหลือ ${x.available} ห้อง</small></div>`}</div>`)}</article>`)}</div>`
    : html`<div class="empty"><h2>ไม่พบโรงแรมที่ตรงกับ “${find.q}”</h2><p>ลองค้นด้วยชื่อจังหวัด หรือเว้นว่างเพื่อดูทั้งหมด</p></div>`}</section></div>`,
};
forms.find = async (f) => { Object.assign(find, f); await show(true); $('#results')?.scrollIntoView({ block: 'start' }); };
const total = () => sel.r.total + (sel.bf ? sel.h.breakfast_price * find.guests * sel.nights : 0);
const sumRows = () => lines([[`${sel.r.name} ${sel.nights} คืน`, baht(sel.r.total)], ...(sel.bf ? [[`อาหารเช้า ${find.guests} คน ${sel.nights} วัน`, baht(total() - sel.r.total)]] : []), ['รวม', baht(total()), true]]);
const bookDialog = () => { const box = openDialog('ยืนยันรายละเอียด', html`<form data-form="book" class="stack"><div><h3>${sel.h.name}</h3><p class="muted">${wday(find.check_in)} ถึง ${wday(find.check_out)} · ${find.guests} คน</p></div>
  <label class="pick"><input type="checkbox" name="bf" ${sel.bf ? html`checked` : ''}><span><b>เพิ่มอาหารเช้า</b><br><small>${baht(sel.h.breakfast_price)} ต่อคนต่อวัน ได้คูปองเมื่อเช็กอิน</small></span></label>
  <div class="stack" role="radiogroup" aria-label="วิธีชำระเงิน"><label class="pick"><input type="radio" name="pay" value="demo_online" ${sel.pay !== 'at_hotel' ? html`checked` : ''}><span>ชำระออนไลน์ (จำลอง ไม่ใช้เงินจริง)</span></label><label class="pick"><input type="radio" name="pay" value="at_hotel" ${sel.pay === 'at_hotel' ? html`checked` : ''}><span>ชำระที่โรงแรม รอโรงแรมยืนยันภายใน 24 ชั่วโมง</span></label></div>
  <div id="sum">${sumRows()}</div><button class="go full" type="submit">${S.guest ? 'ยืนยันการจอง' : 'เข้าสู่ระบบแล้วจอง'}</button></form>`);
  $('form', box).addEventListener('change', (e) => { const f = e.currentTarget.elements; sel.bf = f.bf.checked; sel.pay = f.pay.value; $('#sum', box).innerHTML = sumRows(); }); };
const pick = (h, r, nights) => { sel = { h, r, nights, bf: false, pay: 'demo_online', key: crypto.randomUUID?.() ?? `k-${Date.now()}-${Math.random()}` }; bookDialog(); };
acts.choose = (d) => { const h = results.hotels.find((x) => x.id === d.hotel); pick(h, h.rooms.find((x) => x.id === d.id), results.nights); };
forms.book = async () => {
  if (!S.guest) return askLogin(bookDialog);
  const b = await post('/api/bookings', { room_type_id: sel.r.id, check_in: find.check_in, check_out: find.check_out, guests: Number(find.guests), breakfast: sel.bf, pay_method: sel.pay, expected_total: total(), idempotency_key: sel.key });
  closeDialog(); await go('bookings'); if (sel.pay === 'demo_online') payDialog(b); else toast(`ส่งคำขอจอง ${b.ref} แล้ว รอโรงแรมยืนยัน`);
};
const payDialog = (b) => openDialog('ชำระเงินจำลอง', html`<p>การจอง <b>${b.ref}</b> ที่ ${b.hotel.name}</p><p class="price num">${baht(b.balance)}</p><p class="info">หน้านี้ไม่รับข้อมูลบัตรและไม่ตัดเงินจริง เลือกผลที่ต้องการทดสอบ</p>
  <button class="go full" data-act="pay" data-id="${b.id}" data-sim="success">จำลองว่าชำระสำเร็จ</button><button class="full" data-act="pay" data-id="${b.id}" data-sim="fail">จำลองว่าชำระไม่สำเร็จ</button>`);
acts.pay = async (d) => { const b = await post(`/api/bookings/${d.id}/pay`, { simulate: d.sim }); closeDialog(); await refresh(); toast(`ชำระเงินจำลองแล้ว การจอง ${b.ref} ${b.status_label}`); };
let mine = [];
views.bookings = {
  load: async () => (mine = (await get('/api/bookings')).bookings), poll: 5000,
  render: (bs) => html`<div class="wrap sect stack"><h1>การจองของฉัน</h1>${bs.length ? html`<div class="grid g2">${bs.map((b) => html`<article class="box stack"><div class="row between"><b class="num">${b.ref}</b>${tag(b.status, b.status_label)}</div>
    <div><h2>${b.hotel.name}</h2><p>${b.room_type} · ${b.guests} คน${b.breakfast ? ' · รวมอาหารเช้า' : ''}</p><p class="muted">${wday(b.check_in)} ถึง ${wday(b.check_out)} (${b.nights} คืน)</p></div>
    ${lines([['ราคารวม', baht(b.total)], ...(b.balance > 0 && b.status !== 'expired' ? [['ค้างชำระ', baht(b.balance)]] : [])])}
    ${b.status === 'confirmed' && html`<p class="info">แสดงเลขจอง ${b.ref} ที่ Front Desk ในวันเช็กอิน</p>`}
    <div class="row">${['pending', 'confirmed'].includes(b.status) && b.balance > 0 && html`<button class="go" data-act="pay-open" data-id="${b.id}">ชำระเงินจำลอง</button>`}${b.status === 'checked_in' && html`<a class="btn navy" href="#stay">เปิดบริการห้องพัก</a>`}${b.status === 'checked_out' && html`<a class="btn" href="#account">ดูใบเสร็จ</a>`}
    ${b.cancel.allowed && html`<button class="danger" data-act="cancel-open" data-id="${b.id}">ยกเลิกการจอง</button>`}</div></article>`)}</div>` : html`<div class="empty"><h2>ยังไม่มีการจอง</h2><p>ค้นหาห้องว่างแล้วจองได้ทันที</p><a class="btn go" href="#search">ค้นหาห้อง</a></div>`}</div>`,
};
acts['pay-open'] = (d) => payDialog(mine.find((b) => b.id === d.id));
acts['cancel-open'] = (d) => { const b = mine.find((x) => x.id === d.id); const q = b.cancel; openDialog('ยกเลิกการจอง', html`<form data-form="cancel" class="stack"><input type="hidden" name="id" value="${b.id}"><input type="hidden" name="fee" value="${q.fee}"><p><b>${b.ref}</b> ${b.hotel.name}</p>
  <p class="${q.free ? 'info' : 'alert'}">${q.free ? 'การจองนี้ยกเลิกได้โดยไม่มีค่าธรรมเนียม' : `เลยกำหนดยกเลิกฟรี (${day(q.free_until)}) แล้ว มีค่าธรรมเนียมเท่ากับราคาคืนแรก`}</p>
  ${lines([['ค่าธรรมเนียม', baht(q.fee)], ['ชำระแล้ว', baht(q.paid)], q.due ? ['ต้องชำระเพิ่ม', baht(q.due), true] : ['คืนเงิน (จำลอง)', baht(q.refund), true]])}<label>เหตุผล (ไม่บังคับ)<input name="reason" maxlength="200"></label><button class="danger full" type="submit">ยืนยันยกเลิกการจอง</button></form>`); };
forms.cancel = async (f) => { await post(`/api/bookings/${f.id}/cancel`, { expected_fee: Number(f.fee), reason: f.reason }); closeDialog(); await refresh(); toast('ยกเลิกการจองแล้ว'); };

// ---------- 2. guest stay ----------
let stay = null; let stays = null; let which = null;
const stayView = (tab, body) => ({ poll: 4000, load: async () => (stays = await get('/api/stay')), render: (d) => {
  stay = d.stays.find((x) => x.id === which) ?? d.stays[0] ?? null;
  if (!stay) return html`<div class="wrap sect stack"><h1>ระหว่างเข้าพัก</h1><div class="empty">${icon('key')}<h2>บริการเปิดเมื่อเช็กอินแล้ว</h2><p>${d.upcoming ? `คุณมีการจองที่รอเข้าพัก ${d.upcoming} รายการ แจ้งเลขจองที่ Front Desk แล้วหน้านี้จะเปิดให้เอง` : 'เมื่อ Front Desk เช็กอินให้ คุณจะเห็นห้อง คูปอง และสั่งบริการได้ที่นี่'}</p><a class="btn go" href="${d.upcoming ? '#bookings' : '#search'}">${d.upcoming ? 'ดูเลขจอง' : 'ค้นหาห้อง'}</a></div></div>`;
  return html`<div class="wrap sect">${d.stays.length > 1 && html`<div class="chips" style="margin-bottom:12px">${d.stays.map((x) => html`<button data-act="which" data-id="${x.id}" class="${x === stay ? 'navy' : ''}">${x.hotel.name} ห้อง ${x.room.number}</button>`)}</div>`}
    <section class="key">${scene(stay.hotel.scene)}<p>${stay.hotel.name}</p><h1 class="no num"><span style="position:absolute;clip-path:inset(50%)">ห้อง </span>${stay.room.number}</h1><p>${stay.room.type} ชั้น ${stay.room.floor}</p><p>เช็กเอาต์ ${wday(stay.check_out)}</p></section>
    <nav class="tabs" aria-label="การเข้าพัก">${[['stay', 'บริการ'], ['coupons', 'คูปองของฉัน'], ['bill', 'ค่าใช้จ่าย']].map(([r, l]) => html`<a href="#${r}" ${r === tab ? html`aria-current="page"` : ''}>${l}</a>`)}</nav>${body(stay, d)}</div>`; } });
acts.which = (d) => { which = d.id; refresh(); };
views.stay = views.services = stayView('stay', (s) => html`<div class="stack"><h2>ต้องการให้ช่วยอะไร</h2><div class="svc">${CAT.map(([k, l, i]) => html`<button data-act="svc" data-cat="${k}">${icon(i)}<span>${l}</span></button>`)}</div>
  <h2>คำขอของฉัน</h2>${s.requests.length ? html`<div class="grid g2">${s.requests.map((r) => html`<article class="box stack"><div class="row between"><h3>${r.category_label}</h3>${tag(r.status, r.status_label)}</div><p>${r.items.map((i) => `${i.name} x${i.qty}`).join(', ')}</p>${r.note && html`<p class="muted">หมายเหตุ: ${r.note}</p>`}
    <div class="row between"><small class="muted">ส่งเมื่อ ${stamp(r.created_at)}</small>${r.total > 0 && html`<b class="num">${baht(r.total)}</b>`}</div>${r.status === 'new' && html`<button class="sm" data-act="req-cancel" data-id="${r.id}">ยกเลิกคำขอ</button>`}</article>`)}</div>` : html`<p class="muted">ยังไม่มีคำขอ</p>`}</div>`);
acts.svc = (d) => { const items = stay.items.filter((i) => i.category === d.cat); const label = CAT.find((c) => c[0] === d.cat)[1]; openDialog(label, html`<form data-form="svc" class="stack"><input type="hidden" name="cat" value="${d.cat}">
  ${items.map((i) => html`<div class="row between" style="flex-wrap:nowrap"><div><h3>${i.name}</h3><small class="muted">${i.price ? baht(i.price) : 'ไม่มีค่าใช้จ่าย'}</small></div><div class="qty" data-max="${i.max_qty}" data-price="${i.price}"><button type="button" data-act="less" aria-label="ลด ${i.name}">−</button><output data-item="${i.id}">0</output><button type="button" data-act="more" aria-label="เพิ่ม ${i.name}">+</button></div></div>`)}
  <label>หมายเหตุ (ไม่บังคับ)<textarea name="note" maxlength="300"></textarea></label><p class="row between"><span>${items.some((i) => i.price) ? 'คิดเงินเข้าห้องเมื่อส่งของแล้ว' : 'บริการนี้ไม่มีค่าใช้จ่าย'}</span><b id="cart" class="num"></b></p><button class="go full" type="submit">ส่งคำขอ</button></form>`); };
const step = (el, k) => { const q = el.closest('.qty'); const o = $('output', q); o.value = Math.max(0, Math.min(Number(q.dataset.max), Number(o.value) + k)); const f = el.closest('form'); const c = f && $('#cart', f); if (c) { const t = [...f.querySelectorAll('.qty')].reduce((a, x) => a + x.dataset.price * Number($('output', x).value), 0); c.textContent = t ? baht(t) : ''; } };
acts.less = (d, el) => step(el, -1); acts.more = (d, el) => step(el, 1);
forms.svc = async (f, el) => { const items = [...el.querySelectorAll('[data-item]')].map((o) => ({ item_id: o.dataset.item, qty: Number(o.value) })).filter((x) => x.qty); if (!items.length) return toast('กรุณาเลือกจำนวนอย่างน้อย 1 รายการ', true);
  await post(`/api/stay/${stay.id}/requests`, { category: f.cat, note: f.note, items }); closeDialog(); await refresh(); toast('ส่งคำขอแล้ว ติดตามสถานะได้ในหน้านี้'); };
acts['req-cancel'] = async (d) => { await post(`/api/stay/requests/${d.id}/cancel`); await refresh(); toast('ยกเลิกคำขอแล้ว'); };

views.coupons = stayView('coupons', (s, d) => { const live = (c) => c.status === 'active' && c.valid_date === d.today && c.qty_used < c.qty_total; const list = [...s.coupons].sort((a, b) => live(b) - live(a));
  return html`<div class="stack"><p class="muted">คูปองใช้ได้เฉพาะห้องนี้และวันที่ระบุ สิทธิ์จะถูกหักเมื่อเจ้าหน้าที่ยืนยัน</p>${list.length ? html`<div class="grid g2">${list.map((c) => { const left = c.qty_total - c.qty_used; const on = live(c); const future = c.status === 'active' && c.valid_date > d.today; return html`<article class="ticket ${on || future ? '' : 'off'}"><div class="stub"><b class="num">${left}</b><small>จาก ${c.qty_total} สิทธิ์</small></div><div class="in"><div><h3>${c.title}</h3><p class="small">${c.valid_date === d.today ? 'ใช้ได้วันนี้' : `ใช้วันที่ ${wday(c.valid_date)}`}</p></div>
    ${c.pending_claim ? html`<span class="tag y">รอเจ้าหน้าที่ยืนยัน</span>` : on ? html`<div class="row"><button class="go sm" data-act="use" data-id="${c.id}">ใช้คูปอง</button></div>` : html`<small>${c.status === 'void' ? 'ถูกยกเลิก' : c.status === 'closed' ? 'ปิดสิทธิ์แล้ว' : left === 0 ? 'ใช้ครบแล้ว' : future ? 'ยังไม่ถึงวันใช้' : 'เลยวันใช้แล้ว'}</small>`}</div></article>`; })}</div>` : html`<div class="empty"><h2>ยังไม่มีคูปอง</h2><p>คูปองจากแพ็กเกจหรือที่โรงแรมมอบให้จะแสดงที่นี่</p></div>`}</div>`; });
let useC = null;
acts.use = (d) => { useC = stay.coupons.find((c) => c.id === d.id); const left = useC.qty_total - useC.qty_used; openDialog(useC.title, html`<div class="row between"><div><h3>ใช้กี่สิทธิ์</h3><small class="muted">คงเหลือ ${left} สิทธิ์</small></div><div class="qty" data-max="${left}"><button type="button" data-act="less" aria-label="ลดสิทธิ์">−</button><output id="cq">1</output><button type="button" data-act="more" aria-label="เพิ่มสิทธิ์">+</button></div></div>
  <button class="go full" data-act="show-qr">${icon('qr')} แสดง QR ให้เจ้าหน้าที่สแกน</button>${useC.kind === 'breakfast' && html`<button class="full" data-act="scan-station">สแกน QR ที่จุดอาหารเช้า</button>`}`); };
const cq = () => Math.max(1, Number($('#cq')?.value ?? 1));
acts['show-qr'] = async (d) => { const qty = Number(d.qty ?? cq()); const q = await post(`/api/stay/coupons/${useC.id}/qr`, { qty }); const svg = await qrSvg(q.qr); const end = Date.now() + q.ttl_ms; let t;
  const box = openDialog(`${useC.title} ${qty} สิทธิ์`, html`<div class="qr" role="img" aria-label="QR คูปอง">${svg}</div><div class="right" style="text-align:center"><p class="muted small">หรือแจ้งรหัส</p><p class="code">${q.code.match(/.{4}/g).join('-')}</p></div><div class="time"><i></i></div><p id="left" style="text-align:center"></p><button class="sm" data-act="copy" data-text="${q.code}">คัดลอกรหัส</button><p class="small muted">ใช้ได้ครั้งเดียว การเปิด QR ใหม่จะยกเลิกอันเดิม</p>`, () => { clearInterval(t); refresh(); });
  let n = 0; const beat = async () => { const ms = end - Date.now(); if (!$('.time i', box)) return clearInterval(t); $('.time i', box).style.width = `${Math.max(0, ms / q.ttl_ms * 100)}%`; $('#left', box).textContent = ms > 0 ? `หมดอายุใน ${Math.floor(ms / 6e4)}:${String(Math.floor(ms / 1e3) % 60).padStart(2, '0')} นาที` : '';
    let st = ms <= 0 ? 'expired' : 'active'; if (ms > 0 && n++ % 2 === 0) st = (await get(`/api/stay/qr/${q.id}`).catch(() => ({ status: 'active' }))).status; if (st === 'active' || !box.isConnected || !$('.qr', box)) return; clearInterval(t);
    box.innerHTML = st === 'used' ? html`<div class="good"><b>ใช้สิทธิ์แล้ว</b><p>${useC.title} ${qty} สิทธิ์</p></div><button class="full" data-act="close">ปิด</button>` : html`<p class="alert">${st === 'expired' ? 'QR นี้หมดอายุแล้ว' : 'QR นี้ถูกยกเลิกแล้ว'}</p><button class="go full" data-act="show-qr" data-qty="${qty}">เปิด QR ใหม่</button>`; }; t = setInterval(beat, 1000); beat(); };
acts.copy = async (d) => { try { await navigator.clipboard.writeText(d.text); toast('คัดลอกรหัสแล้ว'); } catch { toast('คัดลอกไม่ได้ กรุณาจดรหัสแทน', true); } };
acts['scan-station'] = () => { const qty = cq(); openDialog('สแกนที่จุดอาหารเช้า', html`<p>สแกน QR บนหน้าจอจุดบริการ เพื่อขอใช้ ${qty} สิทธิ์</p>${scanner('gs', S.meta.preview)}<form data-form="claim" class="stack"><input type="hidden" name="qty" value="${qty}"><label>หรือพิมพ์รหัสใต้ QR<input name="code" autocomplete="off" autocapitalize="characters" maxlength="60" required></label><button class="go full" type="submit">ส่งให้เจ้าหน้าที่ยืนยัน</button></form>`); };
forms.claim = async (f) => { const c = await post(`/api/stay/coupons/${useC.id}/claim`, { code: f.code, qty: Number(f.qty) }); let on = true; const box = openDialog(useC.title, html`<div class="empty"><h2>รอเจ้าหน้าที่ยืนยัน</h2><p>แจ้งเลขห้อง ${stay.room.number} กับเจ้าหน้าที่ ${c.qty} สิทธิ์</p></div>`, () => { on = false; refresh(); });
  (async () => { while (on) { await new Promise((r) => setTimeout(r, 1500)); const s = (await get(`/api/stay/claims/${c.id}`).catch(() => ({ status: 'pending' }))).status; if (!on || s === 'pending') continue; box.innerHTML = s === 'confirmed' ? html`<div class="good"><b>ใช้สิทธิ์แล้ว</b><p>${useC.title} ${c.qty} สิทธิ์</p></div><button class="full" data-act="close">ปิด</button>` : html`<p class="alert">${s === 'rejected' ? 'เจ้าหน้าที่ไม่ยืนยันคำขอนี้ สิทธิ์ยังอยู่ครบ' : 'คำขอหมดอายุ สิทธิ์ยังอยู่ครบ'}</p><button class="full" data-act="close">ปิด</button>`; return; } })(); };
views.bill = stayView('bill', (s) => html`<div class="stack" style="max-width:640px"><h2>ค่าใช้จ่ายห้อง ${s.room.number}</h2>${lines([...s.folio.map((l) => [l.description, baht(l.amount)]), [s.balance > 0 ? 'ค้างชำระ' : 'ยอดคงเหลือ', baht(s.balance), true]])}<p class="info">ชำระยอดค้างที่ Front Desk ตอนเช็กเอาต์ ใบเสร็จจะอยู่ในหน้าบัญชี</p></div>`);

views.account = { load: () => get('/api/receipts'), render: (d) => html`<div class="wrap sect stack"><div class="row between"><div><h1>${S.guest?.name ?? ''}</h1><p class="muted">${S.guest?.email ?? ''}</p></div><button data-act="guest-out">${icon('out')} ออกจากระบบ</button></div><h2>ประวัติใบเสร็จ</h2>
  ${d.receipts.length ? html`<div class="grid g2">${d.receipts.map((r) => html`<article class="box stack"><div class="row between"><b class="num">${r.number}</b><small class="muted">${stamp(r.created_at)}</small></div><div><h3>${r.hotel} ห้อง ${r.room}</h3><p class="muted">${day(r.check_in)} ถึง ${day(r.check_out)} · ${r.ref}</p></div>${lines([...r.lines.map((l) => [l.description, baht(l.amount)]), ['รวมค่าใช้จ่าย', baht(r.charged), true]])}<small class="muted">เอกสารจำลอง ใช้เป็นหลักฐานทางภาษีไม่ได้</small></article>`)}</div>` : html`<div class="empty"><h2>ยังไม่มีใบเสร็จ</h2><p>ใบเสร็จจะออกเมื่อเช็กเอาต์</p></div>`}</div>` };
