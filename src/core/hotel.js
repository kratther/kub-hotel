import { fail, notFound, str, int, oneOf, date, addDays, diffDays, eachNight } from './util.js';
import { newId, audit, post, balance, emit, todayOf, closeCouponAccess } from './shared.js';
import { requireStaff } from './auth.js';
import { can } from './permissions.js';
import { sweep, nightly, freeRooms, cancelQuote, cancelBooking, takePayment, confirmBooking, guestStatus } from './booking.js';
import { createCoupon } from './coupons.js';
import { requestView, chargeRequest, CATEGORY } from './stay.js';

const bk = (c, s, id) => c.db.get('SELECT * FROM bookings WHERE id=? AND hotel_id=?', id, s.hotelId) ?? notFound('การจอง');

function bookingRow(c, b) {
  const g = c.db.get('SELECT name,email,phone FROM guests WHERE id=?', b.guest_id);
  return { id: b.id, ref: b.ref, guest: g.name, email: g.email, phone: g.phone, status: b.status, status_label: guestStatus[b.status],
    room_type_id: b.room_type_id, room_type: c.db.get('SELECT name FROM room_types WHERE id=?', b.room_type_id).name,
    room_id: b.room_id, room: c.db.get('SELECT number,hk_status FROM rooms WHERE id=?', b.room_id),
    check_in: b.check_in, check_out: b.check_out, nights: diffDays(b.check_in, b.check_out), guests: b.guests, breakfast: !!b.breakfast,
    pay_method: b.pay_method, total: b.total, balance: balance(c, b.id), created_at: b.created_at };
}
const NEXT = { new: 'accepted', accepted: 'in_progress', in_progress: 'done' };

export const hotelRoutes = {
  'GET /api/hotel/dashboard': (c, req) => {
    const s = requireStaff(c, req, 'dashboard.view'); c.db.tx(() => sweep(c));
    const h = s.hotelId; const day = todayOf(c); const from = addDays(day, -6);
    const n = (sql, ...p) => c.db.get(sql, h, ...p).n;
    const rooms = n('SELECT count(*) n FROM rooms WHERE hotel_id=?');
    const series = eachNight(from, addDays(day, 8)).map((d) => ({
      date: d, future: d > day, occupied: n('SELECT count(*) n FROM room_nights WHERE hotel_id=? AND night=? AND booking_id IS NOT NULL', d),
      blocked: n('SELECT count(*) n FROM room_nights WHERE hotel_id=? AND night=? AND booking_id IS NULL', d),
      ...(can(s.role, 'revenue.view') && { room_revenue: n(`SELECT COALESCE(SUM(bn.price),0) n FROM booking_nights bn JOIN bookings b ON b.id=bn.booking_id
        WHERE b.hotel_id=? AND bn.night=? AND b.status IN('confirmed','checked_in','checked_out')`, d) }),
    }));
    const t = series.find((x) => x.date === day);
    const body = { today: day, rooms, occupied: t.occupied, series,
      arrivals: n("SELECT count(*) n FROM bookings WHERE hotel_id=? AND check_in<=? AND check_out>? AND status='confirmed'", day, day),
      departures: n("SELECT count(*) n FROM bookings WHERE hotel_id=? AND check_out<=? AND status='checked_in'", day),
      in_house: n("SELECT count(*) n FROM bookings WHERE hotel_id=? AND status='checked_in'"),
      pending: n("SELECT count(*) n FROM bookings WHERE hotel_id=? AND status='pending'"),
      open_requests: n("SELECT count(*) n FROM service_requests WHERE hotel_id=? AND status IN('new','accepted','in_progress')"),
      dirty: n("SELECT count(*) n FROM rooms WHERE hotel_id=? AND hk_status<>'clean'"),
      by_status: c.db.all('SELECT status,count(*) n FROM bookings WHERE hotel_id=? GROUP BY status', h).map((x) => ({ ...x, label: guestStatus[x.status] })) };
    if (can(s.role, 'revenue.view')) {
      const since = Date.parse(from + 'T00:00:00+07:00');
      body.revenue_7d = series.filter((x) => !x.future).reduce((a, x) => a + x.room_revenue, 0);
      const occ7 = series.filter((x) => !x.future).reduce((a, x) => a + x.occupied, 0);
      body.adr = occ7 ? Math.round(body.revenue_7d / occ7) : 0;
      body.received_7d = -n("SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE hotel_id=? AND type IN('payment','refund') AND created_at>=?", since);
      body.outstanding = n("SELECT COALESCE(SUM(l.amount),0) n FROM ledger l JOIN bookings b ON b.id=l.booking_id WHERE l.hotel_id=? AND b.status='checked_in'");
    }
    return { body };
  },
  'GET /api/hotel/calendar': (c, req) => {
    const s = requireStaff(c, req, 'rooms.view'); c.db.tx(() => sweep(c));
    const from = req.query.from ? date(req.query.from, 'วันที่') : todayOf(c); const to = addDays(from, 14); const showGuest = can(s.role, 'bookings.view');
    const cells = c.db.all(`SELECT n.room_id,n.night,n.block_reason,b.id bid,b.ref,b.status,g.name guest FROM room_nights n
      LEFT JOIN bookings b ON b.id=n.booking_id LEFT JOIN guests g ON g.id=b.guest_id WHERE n.hotel_id=? AND n.night>=? AND n.night<?`, s.hotelId, from, to);
    return { body: { today: todayOf(c), from, days: eachNight(from, to),
      types: c.db.all('SELECT id,name,base_price,capacity FROM room_types WHERE hotel_id=? ORDER BY base_price', s.hotelId).map((t) => ({
        ...t, rates: can(s.role, 'rates.manage') ? nightly(c, t, from, to) : [],
        rooms: c.db.all('SELECT id,number,floor,hk_status FROM rooms WHERE room_type_id=? ORDER BY number', t.id).map((r) => ({
          ...r, nights: Object.fromEntries(cells.filter((x) => x.room_id === r.id).map((x) => [x.night,
            x.bid ? { booking: x.bid, status: x.status, ...(showGuest && { guest: x.guest, ref: x.ref }) } : { block: x.block_reason }])) })) })) } };
  },
  'POST /api/hotel/rooms/:id/clean-status': (c, req) => {
    const s = requireStaff(c, req, 'rooms.clean'); const st = oneOf(req.body.status, 'สถานะ', ['clean', 'dirty', 'cleaning']);
    return c.db.tx(() => {
      const r = c.db.get('SELECT * FROM rooms WHERE id=? AND hotel_id=?', req.params.id, s.hotelId) ?? notFound('ห้อง');
      c.db.run('UPDATE rooms SET hk_status=? WHERE id=?', st, r.id);
      audit(c, s, s.hotelId, 'room.clean_status', `ห้อง ${r.number}`, st); return { body: { ok: true } };
    });
  },
  'POST /api/hotel/rooms/:id/block': (c, req) => {
    const s = requireStaff(c, req, 'rooms.block'); const x = req.body;
    const from = date(x.from, 'วันเริ่ม'); const to = date(x.to, 'วันสิ้นสุด'); const n = diffDays(from, to);
    if (from < todayOf(c) || n < 1 || n > 60) fail(400, 'bad_range', 'ช่วงวันที่ไม่ถูกต้อง (1-60 คืน)');
    const on = oneOf(x.action, 'คำสั่ง', ['block', 'unblock']) === 'block'; const reason = on ? str(x.reason, 'เหตุผล', { max: 80 }) : '';
    return c.db.tx(() => {
      const r = c.db.get('SELECT * FROM rooms WHERE id=? AND hotel_id=?', req.params.id, s.hotelId) ?? notFound('ห้อง');
      if (on) {
        if (c.db.get('SELECT 1 x FROM room_nights WHERE room_id=? AND night>=? AND night<?', r.id, from, to)) fail(409, 'room_taken', 'ห้องนี้มีการจองหรือปิดอยู่แล้วในช่วงที่เลือก');
        for (const d of eachNight(from, to)) c.db.run('INSERT INTO room_nights VALUES(?,?,?,NULL,?)', r.id, d, s.hotelId, reason);
      } else c.db.run('DELETE FROM room_nights WHERE room_id=? AND night>=? AND night<? AND booking_id IS NULL', r.id, from, to);
      audit(c, s, s.hotelId, on ? 'room.blocked' : 'room.unblocked', `ห้อง ${r.number}`, `${from} ถึง ${to} ${reason}`); return { body: { ok: true } };
    });
  },
  'POST /api/hotel/rates': (c, req) => {
    const s = requireStaff(c, req, 'rates.manage'); const x = req.body;
    const price = int(x.price, 'ราคา', 100, 1e8); const from = date(x.from, 'วันเริ่ม'); const to = date(x.to, 'วันสิ้นสุด'); const n = diffDays(from, to);
    if (from < todayOf(c) || n < 0 || n > 180) fail(400, 'bad_range', 'ช่วงวันที่ไม่ถูกต้อง');
    return c.db.tx(() => {
      const t = c.db.get('SELECT * FROM room_types WHERE id=? AND hotel_id=?', str(x.room_type_id, 'ประเภทห้อง'), s.hotelId) ?? notFound('ประเภทห้อง');
      for (const d of eachNight(from, addDays(to, 1))) c.db.run('INSERT OR REPLACE INTO rate_overrides VALUES(?,?,?,?)', t.id, s.hotelId, d, price);
      audit(c, s, s.hotelId, 'rate.changed', t.name, `${from} ถึง ${to}: ${price / 100} บาท`); return { body: { ok: true } };
    });
  },

  'GET /api/hotel/bookings': (c, req) => {
    const s = requireStaff(c, req, 'bookings.view'); c.db.tx(() => sweep(c));
    const day = todayOf(c); const f = oneOf(req.query.filter ?? 'active', 'ตัวกรอง', ['active', 'arrivals', 'in_house', 'departures', 'all']);
    const where = { active: "status IN('pending','confirmed','checked_in') AND ?=?", arrivals: "status='confirmed' AND check_in<=? AND check_out>?",
      in_house: "status='checked_in' AND ?=?", departures: "status='checked_in' AND check_out<=? AND ?<>''", all: '?=?' }[f];
    const q = str(req.query.q, 'คำค้น', { optional: true, max: 60 }).toLowerCase();
    const rows = c.db.all(`SELECT * FROM bookings WHERE hotel_id=? AND ${where} ORDER BY check_in,created_at DESC LIMIT 300`, s.hotelId, day, day).map((b) => bookingRow(c, b));
    return { body: { today: day, bookings: rows.filter((b) => !q || `${b.ref} ${b.guest} ${b.room?.number}`.toLowerCase().includes(q)) } };
  },
  'GET /api/hotel/bookings/:id': (c, req) => {
    const s = requireStaff(c, req, 'bookings.view'); const b = bk(c, s, req.params.id);
    const from = b.status === 'checked_in' ? todayOf(c) : b.check_in;
    return { body: { ...bookingRow(c, b), today: todayOf(c), cancel: cancelQuote(c, b),
      rooms: ['pending', 'confirmed', 'checked_in'].includes(b.status) && from < b.check_out ? freeRooms(c, s.hotelId, b.room_type_id, from, b.check_out).map((r) => ({ id: r.id, number: r.number, hk_status: r.hk_status })) : [],
      folio: c.db.all('SELECT type,category,description,amount,created_at FROM ledger WHERE booking_id=? ORDER BY seq', b.id),
      coupons: c.db.all('SELECT id,title,valid_date,qty_total,qty_used,status FROM coupons WHERE booking_id=? ORDER BY valid_date', b.id),
      open_requests: c.db.get("SELECT count(*) n FROM service_requests WHERE booking_id=? AND status IN('new','accepted','in_progress')", b.id).n,
      receipt: c.db.get('SELECT number FROM receipts WHERE booking_id=?', b.id)?.number ?? null } };
  },
  'POST /api/hotel/bookings/:id/confirm': (c, req) => {
    const s = requireStaff(c, req, 'bookings.manage');
    return c.db.tx(() => { sweep(c); confirmBooking(c, bk(c, s, req.params.id), s); return { body: { ok: true } }; });
  },
  'POST /api/hotel/bookings/:id/assign': (c, req) => {
    const s = requireStaff(c, req, 'bookings.manage');
    return c.db.tx(() => {
      const b = bk(c, s, req.params.id);
      if (!['pending', 'confirmed', 'checked_in'].includes(b.status)) fail(409, 'bad_status', 'เปลี่ยนห้องไม่ได้ในสถานะนี้');
      const r = c.db.get('SELECT * FROM rooms WHERE id=? AND hotel_id=? AND room_type_id=?', str(req.body.room_id, 'ห้อง'), s.hotelId, b.room_type_id) ?? notFound('ห้องประเภทเดียวกัน');
      if (r.id === b.room_id) return { body: { ok: true } };
      const from = b.status === 'checked_in' ? todayOf(c) : b.check_in;
      if (from >= b.check_out) fail(409, 'past_checkout', 'ถึงกำหนดเช็กเอาต์แล้ว ย้ายห้องไม่ได้');
      if (!freeRooms(c, s.hotelId, r.room_type_id, from, b.check_out).some((x) => x.id === r.id)) fail(409, 'room_taken', 'ห้องนี้ไม่ว่างในช่วงเข้าพัก');
      if (b.status === 'checked_in' && r.hk_status !== 'clean') fail(409, 'room_dirty', 'ห้องใหม่ยังไม่พร้อม');
      c.db.run('DELETE FROM room_nights WHERE booking_id=? AND night>=?', b.id, from);
      for (const d of eachNight(from, b.check_out)) c.db.run('INSERT INTO room_nights VALUES(?,?,?,?,NULL)', r.id, d, s.hotelId, b.id);
      const old = c.db.get('SELECT number FROM rooms WHERE id=?', b.room_id).number;
      c.db.run('UPDATE bookings SET room_id=? WHERE id=?', r.id, b.id);
      if (b.status === 'checked_in') {
        closeCouponAccess(c, b.id); // outstanding QR codes were issued for the old room
        c.db.run("UPDATE rooms SET hk_status='dirty' WHERE id=?", b.room_id);
        c.db.run("UPDATE service_requests SET room_id=? WHERE booking_id=? AND status IN('new','accepted','in_progress')", r.id, b.id);
      }
      audit(c, s, s.hotelId, 'booking.room_assigned', b.ref, `${old} เป็น ${r.number}`); return { body: { ok: true } };
    });
  },
  'POST /api/hotel/bookings/:id/check-in': (c, req) => {
    const s = requireStaff(c, req, 'bookings.manage');
    return c.db.tx(() => {
      const b = bk(c, s, req.params.id); const day = todayOf(c);
      if (b.status !== 'confirmed') fail(409, 'bad_status', 'เช็กอินได้เฉพาะการจองที่ยืนยันแล้ว');
      if (day < b.check_in) fail(409, 'too_early', `ยังไม่ถึงวันเช็กอิน (${b.check_in})`);
      if (day >= b.check_out) fail(409, 'too_late', 'เลยช่วงเข้าพักแล้ว');
      const r = c.db.get('SELECT * FROM rooms WHERE id=?', b.room_id);
      if (r.hk_status !== 'clean') fail(409, 'room_dirty', `ห้อง ${r.number} ยังไม่พร้อม กรุณารอแม่บ้านหรือเปลี่ยนห้อง`);
      if (c.db.get("SELECT 1 x FROM bookings WHERE room_id=? AND status='checked_in'", r.id)) fail(409, 'room_occupied', `ห้อง ${r.number} ยังมีแขกพักอยู่`);
      c.db.run("UPDATE bookings SET status='checked_in',checked_in_at=? WHERE id=?", c.now(), b.id);
      createCoupon(c, b, { kind: 'drink', title: 'เครื่องดื่มต้อนรับ', day, qty: b.guests, by: 'system' });
      // Breakfast is served on the morning after each night.
      if (b.breakfast) for (const d of eachNight(addDays(b.check_in, 1), addDays(b.check_out, 1))) if (d >= day) createCoupon(c, b, { kind: 'breakfast', title: 'อาหารเช้า', day: d, qty: b.guests, by: 'system' });
      audit(c, s, s.hotelId, 'stay.checked_in', b.ref, `ห้อง ${r.number}`); emit(c, s.hotelId, 'stay.checked_in', { ref: b.ref, room: r.number });
      return { body: { ok: true } };
    });
  },
  'POST /api/hotel/bookings/:id/payment': async (c, req) => {
    const s = requireStaff(c, req, 'billing.payment');
    await takePayment(c, { load: () => bk(c, s, req.params.id), actor: s, method: 'at_hotel', simulate: 'success' });
    return { body: { ok: true } };
  },
  'POST /api/hotel/bookings/:id/adjust': (c, req) => {
    const s = requireStaff(c, req, 'billing.adjust'); const amount = int(req.body.amount, 'ยอดปรับ', -1e8, 1e8); const reason = str(req.body.reason, 'เหตุผล', { min: 3, max: 120 });
    if (!amount) fail(400, 'invalid_input', 'ยอดปรับต้องไม่เป็นศูนย์');
    return c.db.tx(() => {
      const b = bk(c, s, req.params.id); if (b.status !== 'checked_in' && b.status !== 'confirmed') fail(409, 'closed', 'บิลนี้ปิดแล้ว');
      post(c, b, 'adjustment', 'manual', reason, amount, s.id); audit(c, s, s.hotelId, 'ledger.adjusted', b.ref, `${amount / 100} บาท: ${reason}`);
      return { status: 201, body: { ok: true } };
    });
  },
  'POST /api/hotel/bookings/:id/check-out': (c, req) => {
    const s = requireStaff(c, req, 'bookings.manage');
    return c.db.tx(() => {
      const b = bk(c, s, req.params.id); const day = todayOf(c);
      if (b.status !== 'checked_in') fail(409, 'bad_status', 'เช็กเอาต์ได้เฉพาะแขกที่กำลังเข้าพัก');
      const working = c.db.get("SELECT count(*) n FROM service_requests WHERE booking_id=? AND status IN('accepted','in_progress')", b.id).n;
      if (working) fail(409, 'open_requests', `ยังมีงานบริการที่กำลังทำ ${working} รายการ กรุณาปิดงานหรือยกเลิกก่อน`);
      const due = balance(c, b.id);
      if (due > 0) fail(409, 'balance_due', `ยังมียอดค้าง ${due / 100} บาท กรุณารับชำระก่อนเช็กเอาต์`);
      if (due < 0) fail(409, 'credit_left', `มียอดเงินเกิน ${-due / 100} บาท กรุณาให้บัญชีปรับยอดก่อนเช็กเอาต์`);
      c.db.run("UPDATE bookings SET status='checked_out',checked_out_at=? WHERE id=?", c.now(), b.id);
      c.db.run('DELETE FROM room_nights WHERE booking_id=? AND night>=?', b.id, day);
      c.db.run("UPDATE coupons SET status='closed' WHERE booking_id=? AND status='active'", b.id);
      closeCouponAccess(c, b.id);
      c.db.run("UPDATE service_requests SET status='cancelled',updated_at=? WHERE booking_id=? AND status='new'", c.now(), b.id);
      c.db.run("UPDATE rooms SET hk_status='dirty' WHERE id=?", b.room_id);
      c.db.run("INSERT INTO service_requests VALUES(?,?,NULL,?,'housekeeping','cleaning','',0,'new',?,?,NULL)", newId(c, 'sr'), s.hotelId, b.room_id, c.now(), c.now());
      const h = c.db.get('SELECT name,slug FROM hotels WHERE id=?', s.hotelId); const room = c.db.get('SELECT number FROM rooms WHERE id=?', b.room_id).number;
      const lines = c.db.all('SELECT type,description,amount FROM ledger WHERE booking_id=? ORDER BY seq', b.id);
      const no = c.db.get('SELECT count(*)+1 n FROM receipts WHERE hotel_id=?', s.hotelId).n;
      const number = `${h.slug.toUpperCase()}-${day.slice(0, 4)}-${String(no).padStart(5, '0')}`;
      c.db.run('INSERT INTO receipts VALUES(?,?,?,?,?,?)', newId(c, 'rc'), number, s.hotelId, b.id, JSON.stringify({ hotel: h.name, ref: b.ref, room,
        guest: c.db.get('SELECT name FROM guests WHERE id=?', b.guest_id).name, check_in: b.check_in, check_out: b.check_out, lines,
        charged: lines.filter((l) => l.type === 'charge' || l.type === 'adjustment').reduce((a, l) => a + l.amount, 0) }), c.now());
      audit(c, s, s.hotelId, 'stay.checked_out', b.ref, `ห้อง ${room} ใบเสร็จ ${number}`); emit(c, s.hotelId, 'stay.checked_out', { ref: b.ref, receipt: number });
      return { body: { ok: true, receipt: number } };
    });
  },
  'POST /api/hotel/bookings/:id/no-show': (c, req) => {
    const s = requireStaff(c, req, 'bookings.manage');
    return c.db.tx(() => {
      const b = bk(c, s, req.params.id); if (b.status !== 'confirmed' || todayOf(c) <= b.check_in) fail(409, 'bad_status', 'บันทึก No-show ได้หลังผ่านวันเช็กอินแล้วเท่านั้น');
      c.db.run("UPDATE bookings SET status='no_show' WHERE id=?", b.id); c.db.run('DELETE FROM room_nights WHERE booking_id=?', b.id);
      audit(c, s, s.hotelId, 'booking.no_show', b.ref); return { body: { ok: true } };
    });
  },
  'POST /api/hotel/bookings/:id/cancel': async (c, req) => {
    const s = requireStaff(c, req, 'bookings.manage');
    await cancelBooking(c, req.params.id, () => bk(c, s, req.params.id), s, int(req.body.expected_fee, 'ค่าธรรมเนียม', 0, 1e10), str(req.body.reason, 'เหตุผล', { min: 3, max: 200 }));
    return { body: { ok: true } };
  },

  'GET /api/hotel/queue': (c, req) => {
    const s = requireStaff(c, req); const depts = ['housekeeping', 'kitchen'].filter((d) => can(s.role, `queue.${d}`));
    if (!depts.length) fail(403, 'forbidden', 'บทบาทของคุณไม่มีสิทธิ์ดูคิวงาน');
    const since = c.now() - 12 * 36e5;
    const rows = c.db.all(`SELECT r.*,rm.number room,g.name guest,st.name handler FROM service_requests r JOIN rooms rm ON rm.id=r.room_id
      LEFT JOIN bookings b ON b.id=r.booking_id LEFT JOIN guests g ON g.id=b.guest_id LEFT JOIN staff st ON st.id=r.handled_by
      WHERE r.hotel_id=? AND (r.status IN('new','accepted','in_progress') OR r.updated_at>?) ORDER BY r.created_at`, s.hotelId, since).filter((r) => depts.includes(r.dept));
    return { body: { depts, requests: rows.map((r) => ({ ...requestView(c, r), room: r.room, guest: r.guest?.split(' ')[0] ?? null, handler: r.handler })) } };
  },
  'POST /api/hotel/queue/:id': (c, req) => {
    const s = requireStaff(c, req); const to = oneOf(req.body.status, 'สถานะ', ['accepted', 'in_progress', 'done', 'cancelled']);
    return c.db.tx(() => {
      const r = c.db.get('SELECT * FROM service_requests WHERE id=? AND hotel_id=?', req.params.id, s.hotelId) ?? notFound('งาน');
      if (!can(s.role, `queue.${r.dept}`)) fail(403, 'forbidden', 'งานนี้ไม่ใช่ของแผนกคุณ');
      if (to === 'cancelled' ? !NEXT[r.status] : NEXT[r.status] !== to) fail(409, 'bad_status', 'สถานะงานเปลี่ยนไปแล้ว กรุณาดูรายการล่าสุด');
      c.db.run('UPDATE service_requests SET status=?,updated_at=?,handled_by=? WHERE id=?', to, c.now(), s.id, r.id);
      if (to === 'done') {
        chargeRequest(c, r, s.id);
        if (r.category === 'cleaning') c.db.run("UPDATE rooms SET hk_status='clean' WHERE id=?", r.room_id);
      }
      if (to === 'in_progress' && r.category === 'cleaning') c.db.run("UPDATE rooms SET hk_status='cleaning' WHERE id=?", r.room_id);
      audit(c, s, s.hotelId, `request.${to}`, `ห้อง ${c.db.get('SELECT number FROM rooms WHERE id=?', r.room_id).number}`, CATEGORY[r.category]);
      return { body: { ok: true } };
    });
  },

  'GET /api/hotel/ledger': (c, req) => {
    const s = requireStaff(c, req, 'billing.view');
    const rows = c.db.all(`SELECT l.type,l.category,l.description,l.amount,l.created_at,l.booking_id,b.ref,g.name guest FROM ledger l
      JOIN bookings b ON b.id=l.booking_id JOIN guests g ON g.id=b.guest_id WHERE l.hotel_id=? ORDER BY l.seq DESC LIMIT 200`, s.hotelId);
    const sums = c.db.all('SELECT type,SUM(amount) n FROM ledger WHERE hotel_id=? GROUP BY type', s.hotelId);
    const open = c.db.all(`SELECT b.id,b.ref,b.status,g.name guest,SUM(l.amount) balance FROM ledger l JOIN bookings b ON b.id=l.booking_id JOIN guests g ON g.id=b.guest_id
      WHERE l.hotel_id=? GROUP BY b.id HAVING SUM(l.amount)<>0 ORDER BY SUM(l.amount) DESC`, s.hotelId).map((x) => ({ ...x, status_label: guestStatus[x.status] }));
    return { body: { rows, open, totals: Object.fromEntries(sums.map((x) => [x.type, x.n])) } };
  },
  'GET /api/hotel/audit': (c, req) => {
    const s = requireStaff(c, req, 'audit.view');
    return { body: { rows: c.db.all('SELECT actor_kind,actor_name,action,entity,detail,created_at FROM audit_log WHERE hotel_id=? ORDER BY seq DESC LIMIT 200', s.hotelId) } };
  },
};
