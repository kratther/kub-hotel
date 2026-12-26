import { fail, notFound, str, int, oneOf, date, addDays, diffDays, eachNight, stayRange } from './util.js';
import { newId, newCode, audit, post, balance, emit, todayOf, closeCouponAccess } from './shared.js';
import { requireGuest } from './auth.js';

const HOLD_MS = 24 * 36e5;
export const guestStatus = {
  pending: 'รอยืนยัน', confirmed: 'ยืนยันแล้ว', checked_in: 'กำลังเข้าพัก', checked_out: 'เช็กเอาต์แล้ว',
  cancelled: 'ยกเลิกแล้ว', expired: 'หมดเวลาจอง', no_show: 'ไม่มาเข้าพัก',
};

// Unconfirmed bookings hold a room for 24 hours, then the nights go back on sale.
export function sweep(c) {
  for (const b of c.db.all("SELECT * FROM bookings WHERE status='pending' AND hold_expires_at<=?", c.now())) {
    c.db.run("UPDATE bookings SET status='expired' WHERE id=?", b.id);
    c.db.run('DELETE FROM room_nights WHERE booking_id=?', b.id);
    voidCharges(c, b, 0, 'system');
    audit(c, { kind: 'system', name: 'ระบบ' }, b.hotel_id, 'booking.expired', b.ref);
  }
}
export function nightly(c, rt, inn, out) {
  const o = new Map(c.db.all('SELECT date,price FROM rate_overrides WHERE room_type_id=? AND date>=? AND date<?', rt.id, inn, out)
    .map((r) => [r.date, r.price]));
  return eachNight(inn, out).map((night) => ({ night, price: o.get(night) ?? rt.base_price }));
}
export const freeRooms = (c, hotelId, typeId, inn, out) => c.db.all(`SELECT r.* FROM rooms r WHERE r.hotel_id=? AND r.room_type_id=?
  AND NOT EXISTS(SELECT 1 FROM room_nights n WHERE n.room_id=r.id AND n.night>=? AND n.night<?) ORDER BY r.number`, hotelId, typeId, inn, out);

function voidCharges(c, b, fee, by) {
  const owed = c.db.get("SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE booking_id=? AND type IN('charge','adjustment')", b.id).n;
  if (owed - fee !== 0) post(c, b, 'adjustment', 'cancellation', fee ? 'ยกเลิกการจอง (หักค่าธรรมเนียมคืนแรก)' : 'ยกเลิกการจอง', fee - owed, by);
}
export function cancelQuote(c, b) {
  const h = c.db.get('SELECT free_cancel_days FROM hotels WHERE id=?', b.hotel_id);
  const daysLeft = diffDays(todayOf(c), b.check_in);
  const allowed = ['pending', 'confirmed'].includes(b.status);
  const free = b.status === 'pending' || daysLeft >= h.free_cancel_days;
  const first = c.db.get('SELECT price FROM booking_nights WHERE booking_id=? ORDER BY night LIMIT 1', b.id).price;
  const fee = free ? 0 : first;
  const paid = -c.db.get("SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE booking_id=? AND type IN('payment','refund')", b.id).n;
  return { allowed, free, fee, paid, refund: Math.max(0, paid - fee), due: Math.max(0, fee - paid),
    free_until: addDays(b.check_in, -h.free_cancel_days) };
}
/** Shared by guest and Front Desk. expectedFee makes the caller agree to the fee that is actually charged. */
export async function cancelBooking(c, id, scope, actor, expectedFee, reason) {
  const plan = c.db.tx(() => {
    const b = scope(); const q = cancelQuote(c, b);
    if (!q.allowed) fail(409, 'not_cancellable', 'การจองนี้ยกเลิกไม่ได้แล้ว');
    if (expectedFee !== q.fee) fail(409, 'fee_changed', 'ค่าธรรมเนียมเปลี่ยน กรุณาตรวจสอบอีกครั้ง');
    c.db.run("UPDATE bookings SET status='cancelled',cancelled_at=?,cancel_fee=? WHERE id=?", c.now(), q.fee, b.id);
    c.db.run('DELETE FROM room_nights WHERE booking_id=?', b.id);
    c.db.run("UPDATE coupons SET status='closed' WHERE booking_id=? AND status='active'", b.id);
    closeCouponAccess(c, b.id);
    voidCharges(c, b, q.fee, actor.id);
    audit(c, actor, b.hotel_id, 'booking.cancelled', b.ref, reason || (q.fee ? 'มีค่าธรรมเนียม' : 'ไม่มีค่าธรรมเนียม'));
    emit(c, b.hotel_id, 'booking.cancelled', { ref: b.ref, fee: q.fee });
    return { b, q };
  });
  if (plan.q.refund > 0) {
    const r = await c.payment.refund({ bookingId: id, amount: plan.q.refund, currency: 'THB', idempotencyKey: `${id}-cancel` });
    if (r.ok) c.db.tx(() => post(c, plan.b, 'refund', 'demo', 'คืนเงิน (จำลอง)', plan.q.refund, 'system', r.ref));
    else c.db.tx(() => audit(c, { kind: 'system', name: 'ระบบ' }, plan.b.hotel_id, 'refund.failed', plan.b.ref, r.reason ?? ''));
  }
}
/** Charge outside the transaction, then re-check inside it. Used by online payment and desk payment. */
export async function takePayment(c, { load, actor, method, simulate, onPaid }) {
  const b = load(); const due = balance(c, b.id);
  if (due <= 0) fail(409, 'nothing_due', 'ไม่มียอดค้างชำระ');
  const n = c.db.get("SELECT count(*) n FROM ledger WHERE booking_id=? AND type='payment'", b.id).n;
  const r = await c.payment.charge({ bookingId: b.id, amount: due, currency: 'THB', idempotencyKey: `${b.id}-${n + 1}`, simulate });
  if (!r.ok) fail(402, 'payment_failed', r.reason);
  c.db.tx(() => {
    const cur = load();
    if (balance(c, b.id) !== due || cur.status !== b.status) fail(409, 'changed', 'ยอดหรือสถานะเปลี่ยนระหว่างชำระ กรุณาลองใหม่');
    post(c, b, 'payment', method, method === 'demo_online' ? 'ชำระออนไลน์ (จำลอง)' : `รับชำระที่โรงแรม (จำลอง)`, -due, actor.id, r.ref);
    audit(c, actor, b.hotel_id, 'payment.recorded', b.ref, `${due / 100} บาท (จำลอง)`);
    onPaid?.(cur);
  });
}
export function confirmBooking(c, b, actor) {
  if (b.status !== 'pending') fail(409, 'bad_status', 'ยืนยันได้เฉพาะการจองที่รอยืนยัน');
  c.db.run("UPDATE bookings SET status='confirmed',hold_expires_at=NULL WHERE id=?", b.id);
  audit(c, actor, b.hotel_id, 'booking.confirmed', b.ref);
  emit(c, b.hotel_id, 'booking.confirmed', { ref: b.ref });
}
const own = (c, g, id) => c.db.get('SELECT * FROM bookings WHERE id=? AND guest_id=?', id, g.id) ?? notFound('การจอง');

function view(c, b) {
  const h = c.db.get('SELECT name,area,scene FROM hotels WHERE id=?', b.hotel_id);
  const rt = c.db.get('SELECT name,beds FROM room_types WHERE id=?', b.room_type_id);
  return {
    id: b.id, ref: b.ref, hotel: h, room_type: rt.name, beds: rt.beds, check_in: b.check_in, check_out: b.check_out,
    nights: diffDays(b.check_in, b.check_out), guests: b.guests, breakfast: !!b.breakfast, status: b.status,
    status_label: guestStatus[b.status], pay_method: b.pay_method, room_total: b.room_total, breakfast_total: b.breakfast_total,
    total: b.total, balance: balance(c, b.id), hold_expires_at: b.hold_expires_at, cancel: cancelQuote(c, b), created_at: b.created_at,
  };
}

export const bookingRoutes = {
  'GET /api/search': (c, req) => {
    const q = req.query; stayRange(q.check_in, q.check_out, c.now());
    const guests = int(Number(q.guests), 'จำนวนแขก', 1, 6);
    const text = str(q.q, 'คำค้น', { optional: true, max: 60 }).toLowerCase();
    c.db.tx(() => sweep(c));
    const hotels = c.db.all('SELECT * FROM hotels WHERE active=1 ORDER BY slug')
      .filter((h) => !text || (h.name + ' ' + h.area + ' ' + h.description).toLowerCase().includes(text));
    const nights = diffDays(q.check_in, q.check_out);
    return { body: { nights, hotels: hotels.map((h) => ({
      id: h.id, name: h.name, area: h.area, description: h.description, scene: h.scene,
      free_cancel_days: h.free_cancel_days, breakfast_price: h.breakfast_price,
      rooms: c.db.all('SELECT * FROM room_types WHERE hotel_id=? ORDER BY base_price', h.id).map((rt) => {
        const total = nightly(c, rt, q.check_in, q.check_out).reduce((a, x) => a + x.price, 0);
        return { id: rt.id, name: rt.name, description: rt.description, capacity: rt.capacity, beds: rt.beds, size_sqm: rt.size_sqm,
          available: freeRooms(c, h.id, rt.id, q.check_in, q.check_out).length, fits: rt.capacity >= guests,
          total, per_night: Math.round(total / nights) };
      }) })) } };
  },
  'GET /api/room-types/:id': (c, req) => {
    const q = req.query; stayRange(q.check_in, q.check_out, c.now()); const guests = int(Number(q.guests), 'จำนวนแขก', 1, 6);
    c.db.tx(() => sweep(c));
    const rt = c.db.get('SELECT rt.* FROM room_types rt JOIN hotels h ON h.id=rt.hotel_id AND h.active=1 WHERE rt.id=?', req.params.id) ?? notFound('ห้องพัก');
    const h = c.db.get('SELECT * FROM hotels WHERE id=?', rt.hotel_id); const nights = nightly(c, rt, q.check_in, q.check_out);
    const total = nights.reduce((a, n) => a + n.price, 0);
    return { body: { nights: nights.length, prices: nights,
      hotel: { id: h.id, name: h.name, area: h.area, description: h.description, scene: h.scene, free_cancel_days: h.free_cancel_days, breakfast_price: h.breakfast_price, ...JSON.parse(h.details) },
      room: { id: rt.id, name: rt.name, description: rt.description, capacity: rt.capacity, beds: rt.beds, size_sqm: rt.size_sqm, ...JSON.parse(rt.details), total, per_night: Math.round(total / nights.length),
        available: freeRooms(c, h.id, rt.id, q.check_in, q.check_out).length, fits: rt.capacity >= guests } } };
  },
  'POST /api/bookings': (c, req) => {
    const g = requireGuest(c, req); const x = req.body;
    stayRange(x.check_in, x.check_out, c.now());
    const guests = int(x.guests, 'จำนวนแขก', 1, 6);
    if (typeof x.breakfast !== 'boolean') fail(400, 'invalid_input', 'ข้อมูลไม่ถูกต้อง: อาหารเช้า');
    const pay = oneOf(x.pay_method, 'วิธีชำระเงิน', ['demo_online', 'at_hotel']);
    const idem = str(x.idempotency_key, 'รหัสคำขอ', { min: 8, max: 80 });
    const expected = int(x.expected_total, 'ราคา', 1, 1e10);
    const typeId = str(x.room_type_id, 'ประเภทห้อง');
    return c.db.tx(() => {
      sweep(c);
      const dup = c.db.get('SELECT * FROM bookings WHERE guest_id=? AND idem_key=?', g.id, idem);
      if (dup) return { status: 200, body: view(c, dup) };
      const rt = c.db.get('SELECT rt.* FROM room_types rt JOIN hotels h ON h.id=rt.hotel_id AND h.active=1 WHERE rt.id=?', typeId) ?? notFound('ประเภทห้อง');
      if (guests > rt.capacity) fail(400, 'over_capacity', `ห้องนี้พักได้สูงสุด ${rt.capacity} คน`);
      const h = c.db.get('SELECT * FROM hotels WHERE id=?', rt.hotel_id);
      const nights = nightly(c, rt, x.check_in, x.check_out);
      const roomTotal = nights.reduce((a, n) => a + n.price, 0);
      const bfTotal = x.breakfast ? h.breakfast_price * guests * nights.length : 0;
      if (roomTotal + bfTotal !== expected) fail(409, 'price_changed', 'ราคาเปลี่ยนแล้ว กรุณาค้นหาใหม่เพื่อดูราคาล่าสุด');
      const room = freeRooms(c, h.id, rt.id, x.check_in, x.check_out)[0];
      if (!room) fail(409, 'sold_out', 'ห้องประเภทนี้เต็มแล้วในช่วงวันที่เลือก');
      const id = newId(c, 'bk'); const ref = 'KH' + newCode(c, 8);
      c.db.run(`INSERT INTO bookings(id,ref,hotel_id,guest_id,room_type_id,room_id,check_in,check_out,guests,breakfast,status,pay_method,
        room_total,breakfast_total,total,idem_key,hold_expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,?,?,?,?)`,
      id, ref, h.id, g.id, rt.id, room.id, x.check_in, x.check_out, guests, x.breakfast ? 1 : 0, pay, roomTotal, bfTotal, roomTotal + bfTotal, idem,
      c.now() + HOLD_MS, c.now());
      for (const n of nights) {
        c.db.run('INSERT INTO booking_nights VALUES(?,?,?)', id, n.night, n.price);
        c.db.run('INSERT INTO room_nights VALUES(?,?,?,?,NULL)', room.id, n.night, h.id, id);
      }
      const b = c.db.get('SELECT * FROM bookings WHERE id=?', id);
      post(c, b, 'charge', 'room', `${rt.name} ${nights.length} คืน`, roomTotal, 'system');
      if (bfTotal) post(c, b, 'charge', 'breakfast', `อาหารเช้า ${guests} คน x ${nights.length} วัน`, bfTotal, 'system');
      audit(c, g, h.id, 'booking.created', ref);
      emit(c, h.id, 'booking.created', { ref, check_in: b.check_in, check_out: b.check_out, total: b.total });
      return { status: 201, body: view(c, b) };
    });
  },
  'GET /api/bookings': (c, req) => {
    const g = requireGuest(c, req); c.db.tx(() => sweep(c));
    return { body: { bookings: c.db.all('SELECT * FROM bookings WHERE guest_id=? ORDER BY created_at DESC', g.id).map((b) => view(c, b)) } };
  },
  'GET /api/bookings/:id': (c, req) => { const g = requireGuest(c, req); return { body: view(c, own(c, g, req.params.id)) }; },
  'POST /api/bookings/:id/pay': async (c, req) => {
    const g = requireGuest(c, req); const simulate = oneOf(req.body.simulate, 'ผลจำลอง', ['success', 'fail']);
    c.db.tx(() => sweep(c));
    if (own(c, g, req.params.id).status === 'checked_out') fail(409, 'closed', 'การจองนี้ปิดแล้ว');
    await takePayment(c, { load: () => own(c, g, req.params.id), actor: g, method: 'demo_online', simulate,
      onPaid: (b) => { if (b.status === 'pending') confirmBooking(c, b, { kind: 'system', name: 'ระบบ' }); } });
    return { body: view(c, own(c, g, req.params.id)) };
  },
  'POST /api/bookings/:id/cancel': async (c, req) => {
    const g = requireGuest(c, req); const fee = int(req.body.expected_fee, 'ค่าธรรมเนียม', 0, 1e10);
    const reason = str(req.body.reason, 'เหตุผล', { optional: true, max: 200 });
    await cancelBooking(c, req.params.id, () => own(c, g, req.params.id), g, fee, reason);
    return { body: view(c, own(c, g, req.params.id)) };
  },
};
