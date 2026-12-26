import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { boot, client, login, newGuest, plus, book, quote } from './helper.js';

let s, base, day, front, kitchen, manager, owner, house, account, kitchen2, front2, nate, ploy;
before(async () => {
  s = await boot(); base = s.base; day = (await client(base).get('/api/meta')).body.today;
  const st = (e) => login(base, 'staff', e);
  [front, kitchen, manager, owner, house, account, kitchen2, front2] = await Promise.all(['front@rimnam.test', 'kitchen@rimnam.test', 'manager@rimnam.test', 'owner@kubhotel.test', 'house@rimnam.test', 'account@rimnam.test', 'kitchen@phupha.test', 'front@phupha.test'].map(st));
  nate = await login(base, 'guest', 'nate@guest.test'); ploy = await login(base, 'guest', 'ploy@guest.test');
});
after(() => s.stop());
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.body)); return r.body; };
const err = (r, status, code) => { assert.equal(r.status, status, JSON.stringify(r.body)); if (code) assert.equal(r.body.error, code); };
const stayOf = async (g) => ok(await g.get('/api/stay')).stays[0];
/** Books, pays and checks in a new guest; frees the room again through checkout(). */
async function inHouse(opts = {}) {
  const g = await newGuest(base); const b = ok(await book(g, { inn: day, out: plus(day, 2), ...opts }), 201);
  ok(await g.post(`/api/bookings/${b.id}/pay`, { simulate: 'success' })); ok(await front.post(`/api/hotel/bookings/${b.id}/check-in`));
  return { g, b };
}
async function checkout(b) {
  const d = ok(await front.get(`/api/hotel/bookings/${b.id}`));
  if (d.balance > 0) ok(await front.post(`/api/hotel/bookings/${b.id}/payment`));
  const r = ok(await front.post(`/api/hotel/bookings/${b.id}/check-out`));
  const q = ok(await house.get('/api/hotel/queue')).requests.find((x) => x.category === 'cleaning' && x.room === d.room.number && x.status === 'new');
  for (const status of ['accepted', 'in_progress', 'done']) ok(await house.post(`/api/hotel/queue/${q.id}`, { status }));
  return r;
}

test('full flow: book, pay, check in, order, redeem, check out, receipt', async () => {
  const g = await newGuest(base);
  const b = ok(await book(g, { inn: day, out: plus(day, 1), breakfast: true }), 201);
  assert.equal(b.status, 'pending'); assert.equal(b.balance, b.total);
  assert.equal(ok(await g.get('/api/stay')).stays.length, 0);
  err(await g.post(`/api/stay/${b.id}/requests`, { category: 'towel', items: [{ item_id: 'si_rimnam_2', qty: 1 }] }), 409, 'not_in_house');
  err(await g.post(`/api/bookings/${b.id}/pay`, { simulate: 'fail' }), 402);
  assert.equal(ok(await g.get(`/api/bookings/${b.id}`)).status, 'pending');
  const paid = ok(await g.post(`/api/bookings/${b.id}/pay`, { simulate: 'success' }));
  assert.equal(paid.status, 'confirmed'); assert.equal(paid.balance, 0);
  err(await g.post(`/api/bookings/${b.id}/pay`, { simulate: 'success' }), 409, 'nothing_due');
  ok(await front.post(`/api/hotel/bookings/${b.id}/check-in`));
  const st = await stayOf(g);
  assert.match(st.room.number, /^20/);
  assert.deepEqual(st.coupons.map((c) => [c.kind, c.valid_date, c.qty_total]), [['drink', day, 2], ['breakfast', plus(day, 1), 2]]);
  const food = st.items.find((i) => i.category === 'room_service');
  const rq = ok(await g.post(`/api/stay/${st.id}/requests`, { category: 'room_service', items: [{ item_id: food.id, qty: 2 }], note: 'ไม่เผ็ด' }), 201);
  ok(await kitchen.post(`/api/hotel/queue/${rq.id}`, { status: 'accepted' }));
  err(await g.post(`/api/stay/requests/${rq.id}/cancel`), 409);
  err(await front.post(`/api/hotel/bookings/${b.id}/check-out`), 409, 'open_requests');
  ok(await kitchen.post(`/api/hotel/queue/${rq.id}`, { status: 'in_progress' })); ok(await kitchen.post(`/api/hotel/queue/${rq.id}`, { status: 'done' }));
  err(await kitchen.post(`/api/hotel/queue/${rq.id}`, { status: 'done' }), 409);
  assert.equal((await stayOf(g)).balance, food.price * 2);
  const qr = ok(await g.post(`/api/stay/coupons/${st.coupons[0].id}/qr`, { qty: 2 }), 201);
  assert.equal(ok(await kitchen.post('/api/hotel/coupons/validate', { code: qr.qr })).room, st.room.number);
  assert.equal(ok(await kitchen.post('/api/hotel/coupons/redeem', { code: qr.qr })).remaining, 0);
  err(await front.post(`/api/hotel/bookings/${b.id}/check-out`), 409, 'balance_due');
  const out = await checkout(b);
  assert.match(out.receipt, /^RIMNAM-\d{4}-\d{5}$/);
  const rc = ok(await g.get('/api/receipts')).receipts[0];
  assert.equal(rc.charged, b.total + food.price * 2);
  assert.equal(ok(await g.get('/api/stay')).stays.length, 0);
});

test('double-booking: 12 parallel requests for 2 suites sell exactly 2', async () => {
  const inn = plus(day, 20), out = plus(day, 22);
  const gs = await Promise.all(Array.from({ length: 12 }, () => newGuest(base)));
  const rs = await Promise.all(gs.map((g) => book(g, { inn, out, type: 'rt_rimnam_fam' })));
  assert.equal(rs.filter((r) => r.status === 201).length, 2);
  assert.ok(rs.filter((r) => r.status !== 201).every((r) => r.status === 409 && r.body.error === 'sold_out'));
  assert.equal((await quote(gs[0], inn, out, 2, 'rt_rimnam_fam')).available, 0);
  err(await book(gs[0], { inn: plus(day, 21), out: plus(day, 23), type: 'rt_rimnam_fam' }), 409, 'sold_out');
  ok(await book(gs[0], { inn: out, out: plus(day, 23), type: 'rt_rimnam_fam' }), 201); // back-to-back stay is fine
});
test('double-booking: database itself refuses a second holder for a room night', () => {
  const n = s.ctx.db.get('SELECT * FROM room_nights LIMIT 1');
  assert.throws(() => s.ctx.db.run("INSERT INTO room_nights VALUES(?,?,?,NULL,'x')", n.room_id, n.night, n.hotel_id), /UNIQUE/);
});
test('double-booking: assign and block cannot take an occupied room', async () => {
  const g = await newGuest(base); const inn = plus(day, 30), out = plus(day, 32);
  const a = ok(await book(g, { inn, out }), 201); const b = ok(await book(g, { inn, out }), 201);
  const ra = ok(await front.get(`/api/hotel/bookings/${a.id}`)); const rb = ok(await front.get(`/api/hotel/bookings/${b.id}`));
  assert.notEqual(ra.room_id, rb.room_id);
  err(await front.post(`/api/hotel/bookings/${a.id}/assign`, { room_id: rb.room_id }), 409, 'room_taken');
  err(await manager.post(`/api/hotel/rooms/${rb.room_id}/block`, { action: 'block', from: inn, to: out, reason: 'ซ่อม' }), 409, 'room_taken');
  ok(await front.post(`/api/hotel/bookings/${a.id}/assign`, { room_id: ra.rooms[0].id }));
});
test('repeat submit with the same key creates one booking', async () => {
  const g = await newGuest(base); const o = { inn: plus(day, 40), out: plus(day, 41), key: 'same-key-123' };
  const [a, b] = [await book(g, o), await book(g, o)];
  assert.equal(a.body.id, b.body.id); assert.equal(ok(await g.get('/api/bookings')).bookings.length, 1);
});
test('server recomputes the price', async () => {
  const g = await newGuest(base);
  err(await g.post('/api/bookings', { room_type_id: 'rt_rimnam_std', check_in: plus(day, 40), check_out: plus(day, 41), guests: 2, breakfast: false, pay_method: 'at_hotel', expected_total: 100, idempotency_key: 'price-key-1' }), 409, 'price_changed');
});

test('cancellation: free early, first night charged late, refund recorded, room released', async () => {
  const g = await newGuest(base); const inn = plus(day, 45), out = plus(day, 47);
  const b = ok(await book(g, { inn, out }), 201); ok(await g.post(`/api/bookings/${b.id}/pay`, { simulate: 'success' }));
  const before = (await quote(g, inn, out, 2, 'rt_rimnam_std')).available;
  const x = ok(await g.post(`/api/bookings/${b.id}/cancel`, { expected_fee: 0 }));
  assert.equal(x.status, 'cancelled'); assert.equal(x.balance, 0);
  assert.equal((await quote(g, inn, out, 2, 'rt_rimnam_std')).available, before + 1);
  err(await g.post(`/api/bookings/${b.id}/cancel`, { expected_fee: 0 }), 409, 'not_cancellable');
  const l = ok(await book(g, { inn: plus(day, 1), out: plus(day, 3) }), 201); const p = ok(await g.post(`/api/bookings/${l.id}/pay`, { simulate: 'success' }));
  assert.ok(p.cancel.fee > 0); assert.equal(p.cancel.refund, p.total - p.cancel.fee);
  err(await g.post(`/api/bookings/${l.id}/cancel`, { expected_fee: 0 }), 409, 'fee_changed');
  assert.equal(ok(await g.post(`/api/bookings/${l.id}/cancel`, { expected_fee: p.cancel.fee })).balance, 0);
});
test('unconfirmed booking expires after 24 hours and releases the room', async () => {
  const g = await newGuest(base); const b = ok(await book(g, { inn: plus(day, 50), out: plus(day, 51), pay: 'at_hotel' }), 201);
  s.clock.offset = 25 * 36e5;
  try { assert.equal(ok(await g.get('/api/bookings')).bookings.find((x) => x.id === b.id).status, 'expired'); } finally { s.clock.offset = 0; }
  assert.equal(s.ctx.db.get('SELECT count(*) n FROM room_nights WHERE booking_id=?', b.id).n, 0);
});

test('guest QR: one use, replay and 10 parallel scans', async () => {
  const st = await stayOf(nate); const cp = st.coupons.find((c) => c.valid_date === day); assert.equal(cp.qty_total, 2);
  const old = ok(await nate.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 1 }), 201);
  const qr = ok(await nate.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 1 }), 201);
  err(await kitchen.post('/api/hotel/coupons/redeem', { code: old.qr }), 409, 'qr_revoked');
  err(await kitchen.post('/api/hotel/coupons/redeem', { code: qr.qr, room: '999' }), 409, 'room_mismatch');
  const rs = await Promise.all(Array.from({ length: 10 }, () => kitchen.post('/api/hotel/coupons/redeem', { code: qr.qr, room: st.room.number })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1);
  assert.ok(rs.filter((r) => r.status !== 200).every((r) => r.body.error === 'qr_used'));
  err(await nate.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 2 }), 409, 'no_quota');
  assert.equal((await stayOf(nate)).coupons.find((c) => c.id === cp.id).qty_used, 1);
});
test('guest QR expires after 2 minutes', async () => {
  const cp = (await stayOf(nate)).coupons.find((c) => c.valid_date === day);
  const qr = ok(await nate.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 1 }), 201);
  s.clock.offset = 121e3; const r = await kitchen.post('/api/hotel/coupons/redeem', { code: qr.qr }); s.clock.offset = 0;
  if (ok(await client(base).get('/api/meta')).today === day) err(r, 409, 'qr_expired');
});
test('coupon only works on its own date', async () => {
  const cp = (await stayOf(nate)).coupons.find((c) => c.valid_date > day);
  err(await nate.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 1 }), 409, 'wrong_date');
});
test('cross-hotel and cross-room coupon use is refused', async () => {
  const mine = (await stayOf(nate)).coupons.find((c) => c.valid_date === day);
  const theirs = (await stayOf(ploy)).coupons.find((c) => c.valid_date === day);
  err(await nate.post(`/api/stay/coupons/${theirs.id}/qr`, { qty: 1 }), 404);
  const qr = ok(await nate.post(`/api/stay/coupons/${mine.id}/qr`, { qty: 1 }), 201);
  err(await kitchen2.post('/api/hotel/coupons/validate', { code: qr.qr }), 404, 'qr_not_found');
  err(await kitchen2.post('/api/hotel/coupons/redeem', { code: qr.qr }), 404, 'qr_not_found');
  const station2 = ok(await kitchen2.post('/api/hotel/station'), 201);
  err(await nate.post(`/api/stay/coupons/${mine.id}/claim`, { code: station2.qr, qty: 1 }), 404, 'qr_not_found');
});
test('station QR: guest scans, staff confirms once, quota holds', async () => {
  const cp = (await stayOf(ploy)).coupons.find((c) => c.valid_date === day);
  const sq = ok(await kitchen2.post('/api/hotel/station'), 201);
  const cl = ok(await ploy.post(`/api/stay/coupons/${cp.id}/claim`, { code: sq.qr, qty: 2 }), 201);
  assert.equal((await stayOf(ploy)).coupons.find((c) => c.id === cp.id).qty_used, 0); // nothing is spent before staff confirms
  err(await ploy.post(`/api/stay/coupons/${cp.id}/claim`, { code: sq.qr, qty: 1 }), 409, 'claim_pending');
  err(await kitchen.post(`/api/hotel/claims/${cl.id}`, { action: 'confirm' }), 404);
  const rs = await Promise.all(Array.from({ length: 6 }, () => kitchen2.post(`/api/hotel/claims/${cl.id}`, { action: 'confirm' })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1);
  assert.equal(ok(await ploy.get(`/api/stay/claims/${cl.id}`)).status, 'confirmed');
  err(await ploy.post(`/api/stay/coupons/${cp.id}/claim`, { code: sq.qr, qty: 1 }), 409, 'no_quota');
  assert.throws(() => s.ctx.db.run('UPDATE coupons SET qty_used=qty_total+1 WHERE id=?', cp.id), /CHECK/);
});
test('issue, void and report coupons', async () => {
  const { g, b } = await inHouse();
  ok(await front.post('/api/hotel/coupons', { booking_id: b.id, kind: 'other', title: 'ของว่าง', qty: 3, valid_date: day }), 201);
  err(await front.post('/api/hotel/coupons', { booking_id: b.id, kind: 'other', title: 'ของว่าง', qty: 3, valid_date: plus(day, 9) }), 400);
  const cp = (await stayOf(g)).coupons.find((c) => c.title === 'ของว่าง');
  const qr = ok(await g.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 1 }), 201);
  ok(await front.post(`/api/hotel/coupons/${cp.id}/void`));
  err(await kitchen.post('/api/hotel/coupons/redeem', { code: qr.qr }), 409, 'qr_revoked');
  const rp = ok(await kitchen.get('/api/hotel/coupons')); assert.ok(rp.used >= 1 && rp.issued >= rp.used + rp.remaining);
  await checkout(b);
});
test('check-out closes coupons, open QR codes, claims and services', async () => {
  const { g, b } = await inHouse();
  ok(await front.post('/api/hotel/coupons', { booking_id: b.id, kind: 'breakfast', title: 'อาหารเช้า', qty: 2, valid_date: day }), 201);
  const st = await stayOf(g); const drink = st.coupons.find((c) => c.kind === 'drink'); const bf = st.coupons.find((c) => c.kind === 'breakfast');
  const qr = ok(await g.post(`/api/stay/coupons/${drink.id}/qr`, { qty: 1 }), 201);
  const sq = ok(await kitchen.post('/api/hotel/station'), 201); const cl = ok(await g.post(`/api/stay/coupons/${bf.id}/claim`, { code: sq.qr, qty: 1 }), 201);
  await checkout(b);
  err(await kitchen.post('/api/hotel/coupons/redeem', { code: qr.qr }), 409, 'qr_revoked');
  err(await kitchen.post(`/api/hotel/claims/${cl.id}`, { action: 'confirm' }), 409, 'claim_closed');
  err(await g.post(`/api/stay/coupons/${drink.id}/qr`, { qty: 1 }), 409, 'not_in_house');
  err(await g.post(`/api/stay/coupons/${bf.id}/claim`, { code: sq.qr, qty: 1 }), 409, 'not_in_house');
  err(await g.post(`/api/stay/${b.id}/requests`, { category: 'towel', items: [{ item_id: 'si_rimnam_2', qty: 1 }] }), 409, 'not_in_house');
  err(await front.post('/api/hotel/coupons', { booking_id: b.id, kind: 'other', title: 'x', qty: 1, valid_date: day }), 409);
  err(await front.post(`/api/hotel/bookings/${b.id}/check-out`), 409);
});
test('room move revokes outstanding QR and keeps the coupon', async () => {
  const { g, b } = await inHouse({ type: 'rt_rimnam_dlx' }); const cp = (await stayOf(g)).coupons[0];
  const qr = ok(await g.post(`/api/stay/coupons/${cp.id}/qr`, { qty: 1 }), 201);
  const d = ok(await front.get(`/api/hotel/bookings/${b.id}`)); const to = d.rooms.find((r) => r.hk_status === 'clean');
  if (!to) { await checkout(b); assert.fail('no spare room in fixture'); }
  ok(await front.post(`/api/hotel/bookings/${b.id}/assign`, { room_id: to.id }));
  err(await kitchen.post('/api/hotel/coupons/redeem', { code: qr.qr }), 409, 'qr_revoked');
  assert.equal((await stayOf(g)).room.number, to.number);
  await checkout(b); ok(await house.post(`/api/hotel/rooms/${d.room_id}/clean-status`, { status: 'clean' }));
});

test('tenant isolation: staff cannot read or change another hotel', async () => {
  const theirs = ok(await front2.get('/api/hotel/bookings?filter=all')).bookings; const ids = new Set(theirs.map((b) => b.id));
  assert.ok(ok(await front.get('/api/hotel/bookings?filter=all')).bookings.every((b) => !ids.has(b.id)));
  const id = theirs.find((b) => b.status === 'checked_in').id;
  err(await front.get(`/api/hotel/bookings/${id}`), 404);
  for (const a of ['confirm', 'check-in', 'check-out', 'payment', 'no-show']) err(await front.post(`/api/hotel/bookings/${id}/${a}`), 404);
  err(await front.post(`/api/hotel/bookings/${id}/cancel`, { expected_fee: 0, reason: 'test' }), 404);
  err(await front.post(`/api/hotel/bookings/${id}/assign`, { room_id: 'rm_rimnam_201' }), 404);
  err(await manager.post('/api/hotel/rooms/rm_phupha_201/block', { action: 'block', from: day, to: plus(day, 1), reason: 'x' }), 404);
  err(await manager.post('/api/hotel/rates', { room_type_id: 'rt_phupha_std', from: day, to: day, price: 5000 }), 404);
  err(await front.post('/api/hotel/coupons', { booking_id: id, kind: 'other', title: 'x', qty: 1, valid_date: day }), 404);
  err(await front.post('/api/staff/switch-hotel', { hotel_id: 'ho_phupha' }), 403);
  const st = await stayOf(ploy); const rq = ok(await ploy.post(`/api/stay/${st.id}/requests`, { category: 'towel', items: [{ item_id: 'si_phupha_2', qty: 1 }] }), 201);
  err(await house.post(`/api/hotel/queue/${rq.id}`, { status: 'accepted' }), 404);
  err(await ploy.post(`/api/stay/${st.id}/requests`, { category: 'towel', items: [{ item_id: 'si_rimnam_2', qty: 1 }] }), 404);
});
test('owner can switch only between own hotels', async () => {
  assert.equal(ok(await owner.post('/api/staff/switch-hotel', { hotel_id: 'ho_phupha' })).hotel_id, 'ho_phupha');
  err(await owner.post('/api/staff/switch-hotel', { hotel_id: 'ho_talay' }), 403);
  ok(await owner.post('/api/staff/switch-hotel', { hotel_id: 'ho_rimnam' }));
});
test('guest isolation: another guest sees nothing', async () => {
  const b = ok(await nate.get('/api/bookings')).bookings[0]; const g = await newGuest(base);
  err(await g.get(`/api/bookings/${b.id}`), 404); err(await g.post(`/api/bookings/${b.id}/cancel`, { expected_fee: 0 }), 404);
  err(await g.post(`/api/bookings/${b.id}/pay`, { simulate: 'success' }), 404);
  err(await g.post(`/api/stay/${b.id}/requests`, { category: 'towel', items: [{ item_id: 'si_rimnam_2', qty: 1 }] }), 404);
});
test('role matrix is enforced on the server', async () => {
  const g = '/api/hotel/';
  const expect = { // [owner, manager, front, house, kitchen, account]
    'dashboard': [200, 200, 200, 403, 403, 200], 'calendar': [200, 200, 200, 200, 403, 403], 'bookings': [200, 200, 200, 403, 403, 200],
    'queue': [200, 200, 200, 200, 200, 403], 'claims': [200, 200, 403, 403, 200, 403], 'coupons': [200, 200, 200, 403, 200, 200],
    'ledger': [200, 200, 200, 403, 403, 200], 'audit': [200, 200, 403, 403, 403, 200], 'structure': [200, 200, 403, 403, 403, 403] };
  const who = [owner, manager, front, house, kitchen, account];
  for (const [p, codes] of Object.entries(expect)) for (let i = 0; i < 6; i++) assert.equal((await who[i].get(g + p)).status, codes[i], `${p} role#${i}`);
  assert.equal(ok(await front.get(g + 'dashboard')).revenue_7d, undefined);
  err(await front.post(g + 'rates', { room_type_id: 'rt_rimnam_std', from: day, to: day, price: 5000 }), 403);
  err(await kitchen.post(g + 'bookings/x/check-in'), 403); err(await account.post(g + 'bookings/x/check-in'), 403);
  err(await front.post(g + 'bookings/x/adjust', { amount: -100, reason: 'test' }), 403); err(await house.post(g + 'coupons/redeem', { code: 'A'.repeat(12) }), 403);
  const k = ok(await kitchen.get(g + 'queue')); assert.ok(k.requests.every((r) => r.dept === 'kitchen'));
  assert.ok(!JSON.stringify(ok(await house.get(g + 'calendar'))).includes('ตัวอย่าง'), 'housekeeping must not see guest names');
});
test('sessions: guest and staff cookies are not interchangeable, logout and expiry work', async () => {
  const anon = client(base); err(await anon.get('/api/hotel/bookings'), 401); err(await anon.get('/api/stay'), 401);
  const x = client(base); x.jar.kubh_staff = nate.jar.kubh_guest; err(await x.get('/api/hotel/bookings'), 401);
  const g = await login(base, 'guest', 'mali@guest.test'); const old = g.jar.kubh_guest; ok(await g.post('/api/guest/logout'));
  const y = client(base); y.jar.kubh_guest = old; err(await y.get('/api/guest/me'), 401);
  const z = await login(base, 'staff', 'front@rimnam.test'); s.clock.offset = 13 * 36e5; const r = await z.get('/api/staff/me'); s.clock.offset = 0; err(r, 401);
  const raw = await fetch(base + '/api/guest/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'mali@guest.test', password: 'kubhotel-demo' }) });
  assert.match(raw.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(s.ctx.db.get('SELECT count(*) n FROM sessions WHERE token_hash=?', raw.headers.get('set-cookie').split(/[=;]/)[1]).n, 0, 'raw token must not be stored');
});
test('input validation, CSRF and transport limits', async () => {
  const g = await newGuest(base); const good = { room_type_id: 'rt_rimnam_std', check_in: plus(day, 5), check_out: plus(day, 6), guests: 2, breakfast: false, pay_method: 'at_hotel', expected_total: 1, idempotency_key: 'valid-key-1' };
  for (const bad of [{ guests: 0 }, { guests: '2' }, { guests: 99 }, { guests: 1.5 }, { breakfast: 'yes' }, { check_in: '2020-01-01' }, { check_in: '2027-02-31' }, { check_out: good.check_in }, { check_out: plus(day, 60) }, { pay_method: 'card' }, { idempotency_key: 'x' }, { room_type_id: { a: 1 } }])
    err(await g.post('/api/bookings', { ...good, ...bad }), 400);
  err(await g.post('/api/bookings', good, { Origin: 'https://evil.example' }), 403, 'bad_origin');
  err(await g.post('/api/bookings', '{"a":1}', { 'Content-Type': 'text/plain' }), 415);
  err(await g.post('/api/bookings', '{bad'), 400); err(await g.post('/api/bookings', '[]'), 400);
  err(await g.post('/api/guest/register', { email: 'a@b.test', name: 'xx', password: 'short' }), 400);
  err(await kitchen.post('/api/hotel/coupons/redeem', { code: "' OR 1=1 --" }), 400, 'bad_code');
  assert.equal((await fetch(base + '/..%2f..%2fserver.js')).status, 404); assert.equal((await fetch(base + '/../server.js')).status, 404);
});
test('structure: rank, tenant and demo-account limits on staff', async () => {
  const add = (who, x) => who.post('/api/hotel/staff', { name: 'พนักงาน ใหม่', role: 'kitchen', ...x });
  err(await add(front, { email: 'a1@staff.test' }), 403); err(await add(manager, { email: 'a1@staff.test', role: 'owner' }), 403); err(await add(manager, { email: 'a1@staff.test', role: 'manager' }), 403);
  const n = ok(await add(manager, { email: 'a1@staff.test' }), 201); err(await add(manager, { email: 'a1@staff.test' }), 409);
  const c = client(base); ok(await c.post('/api/staff/login', { email: 'a1@staff.test', password: n.password })); ok(await c.get('/api/hotel/claims')); err(await c.get('/api/hotel/structure'), 403);
  ok(await manager.post(`/api/hotel/staff/${n.id}/role`, { role: 'accounting' })); err(await c.get('/api/hotel/claims'), 403); ok(await c.get('/api/hotel/ledger')); // takes effect at once
  err(await manager.post(`/api/hotel/staff/${n.id}/role`, { role: 'manager' }), 403);
  err(await c.post('/api/staff/password', { current: 'wrong', next: 'my-new-password' }), 400); ok(await c.post('/api/staff/password', { current: n.password, next: 'my-new-password' }));
  const st = ok(await owner.get('/api/hotel/structure')); const id = (m) => st.staff.find((x) => x.email === m).id; assert.ok(!/hash|scrypt/.test(JSON.stringify(st)));
  err(await manager.post(`/api/hotel/staff/${id('owner@kubhotel.test')}/remove`), 403); err(await manager.post(`/api/hotel/staff/${id('manager@rimnam.test')}/remove`), 403, 'self'); err(await owner.post(`/api/hotel/staff/${id('owner@kubhotel.test')}/remove`), 403, 'self');
  err(await owner.post(`/api/hotel/staff/${id('front@rimnam.test')}/reset-password`), 403, 'demo_account'); err(await owner.post('/api/hotel/staff/st_6/remove'), 404); err(await manager.post('/api/hotel/staff/st_6/role', { role: 'kitchen' }), 404); // st_6 works at another hotel
  err(await add(manager, { email: 'front@phupha.test' }), 409); // and cannot be pulled in or have a password replaced
  const linked = ok(await add(owner, { email: 'front@phupha.test' }), 201); assert.equal(linked.password, null); err(await manager.post('/api/hotel/staff/st_6/reset-password'), 403); ok(await owner.post('/api/hotel/staff/st_6/remove'));
  const p = ok(await owner.post(`/api/hotel/staff/${n.id}/reset-password`)); err(await c.get('/api/hotel/ledger'), 401); ok(await c.post('/api/staff/login', { email: 'a1@staff.test', password: p.password }));
  ok(await manager.post(`/api/hotel/staff/${n.id}/remove`)); err(await c.get('/api/hotel/ledger'), 401); err(await c.post('/api/staff/login', { email: 'a1@staff.test', password: p.password }), 403);
  assert.ok(!JSON.stringify(s.ctx.db.all('SELECT * FROM audit_log')).includes(n.password));
});
test('structure: a new hotel goes from closed to bookable, and used rooms cannot be deleted', async () => {
  const o = await login(base, 'staff', 'owner@kubhotel.test'); err(await manager.post('/api/hotels', { name: 'x', area: 'y' }), 403);
  const h = ok(await o.post('/api/hotels', { name: 'KUB Hotel ทดสอบ', area: 'น่าน' }), 201); ok(await o.post('/api/staff/switch-hotel', { hotel_id: h.id })); ok(await o.get('/api/hotel/dashboard')); ok(await o.get('/api/hotel/calendar'));
  const info = { name: 'KUB Hotel ทดสอบ', area: 'น่าน', description: 'ทดสอบ', scene: 'mountain', free_cancel_days: 1, breakfast_price: 20000, active: true, check_in: '15:00', check_out: '11:00', view: 'วิวนา', facilities: ['ที่จอดรถ'] }; err(await o.post('/api/hotel/info', info), 409, 'no_rooms');
  const t = { name: 'Cabin', description: 'บ้านไม้', capacity: 2, beds: 'เตียงคู่', size_sqm: 30, base_price: 100000, amenities: { 'ห้องน้ำ': ['ฝักบัว'] } }; for (const bad of [{ base_price: 0 }, { capacity: 9 }, { amenities: [] }, { amenities: { a: 'b' } }]) err(await o.post('/api/hotel/room-types', { ...t, ...bad }), 400);
  const rt = ok(await o.post('/api/hotel/room-types', t), 201); ok(await o.post('/api/hotel/rooms', { room_type_id: rt.id, floor: 1, numbers: ['A1', 'A2'] }), 201); err(await o.post('/api/hotel/rooms', { room_type_id: rt.id, floor: 1, numbers: ['A3', 'A1'] }), 409); err(await manager.post('/api/hotel/rooms', { room_type_id: rt.id, floor: 1, numbers: ['Z1'] }), 404);
  const find = async () => ok(await client(base).get(`/api/search?check_in=${plus(day, 1)}&check_out=${plus(day, 2)}&guests=2`)).hotels.some((x) => x.id === h.id); assert.equal(await find(), false); ok(await o.post('/api/hotel/info', info)); assert.equal(await find(), true);
  const g = await newGuest(base); ok(await book(g, { inn: plus(day, 1), out: plus(day, 2), type: rt.id }), 201);
  const rooms = ok(await o.get('/api/hotel/structure')).types[0].rooms; assert.equal(rooms.length, 2); const used = s.ctx.db.get('SELECT room_id FROM bookings WHERE room_type_id=?', rt.id).room_id; err(await o.post(`/api/hotel/rooms/${used}/remove`), 409, 'room_in_use'); ok(await o.post(`/api/hotel/rooms/${rooms.find((x) => x.id !== used).id}/remove`));
  err(await manager.post(`/api/hotel/rooms/${used}`, { number: 'B1', floor: 1 }), 404); err(await manager.post('/api/hotel/info', info), 403); err(await manager.post(`/api/hotel/room-types/${rt.id}`, t), 404);
});
test('login throttling', async () => {
  const c = client(base); let r; for (let i = 0; i < 9; i++) r = await c.post('/api/guest/login', { email: 'nobody@guest.test', password: 'wrong' });
  err(r, 429);
});
test('ledger and audit are append-only; secrets never reach audit or outbox', () => {
  const { db } = s.ctx;
  for (const q of ['UPDATE ledger SET amount=0', 'DELETE FROM ledger', "UPDATE audit_log SET detail=''", 'DELETE FROM audit_log']) assert.throws(() => db.run(q), /append-only/);
  const dump = JSON.stringify([db.all('SELECT * FROM audit_log'), db.all('SELECT * FROM integration_outbox')]);
  assert.ok(!/KUBH[GS]1|scrypt|@guest\.test/.test(dump)); assert.equal(db.get("SELECT count(*) n FROM integration_outbox WHERE status<>'held'").n, 0);
  assert.equal(db.get('SELECT count(*) n FROM (SELECT coupon_id,SUM(qty) q FROM redemptions GROUP BY coupon_id) r JOIN coupons c ON c.id=r.coupon_id WHERE r.q<>c.qty_used').n, 0);
});
