import { fail, notFound, str, int, oneOf, date } from './util.js';
import { newId, newCode, normalizeCode, audit, emit, limit, todayOf, closeCouponAccess } from './shared.js';
import { requireGuest, requireStaff } from './auth.js';

export const QR_TTL = 2 * 60e3;       // guest QR: 2 minutes, one use
export const STATION_TTL = 5 * 60e3;  // breakfast point QR: 5 minutes, staff still confirms each claim
export const CLAIM_TTL = 5 * 60e3;

const readCode = (v) => { const s = normalizeCode(str(v, 'รหัส QR', { max: 60 })); return /^[0-9A-Z]{12}$/.test(s) ? s : fail(400, 'bad_code', 'รหัส QR ไม่ถูกต้อง'); };

/** The one place that decides whether a coupon can be used. Called again inside the redeeming transaction. */
function checkUsable(c, cp, b, qty) {
  if (!b || b.status !== 'checked_in') fail(409, 'not_in_house', 'ใช้สิทธิ์ได้เฉพาะช่วงที่เช็กอินอยู่');
  if (cp.status !== 'active') fail(409, 'coupon_closed', 'คูปองนี้ถูกปิดแล้ว');
  if (cp.valid_date !== todayOf(c)) fail(409, 'wrong_date', `คูปองนี้ใช้ได้เฉพาะวันที่ ${cp.valid_date}`);
  if (cp.qty_total - cp.qty_used < qty) fail(409, 'no_quota', `สิทธิ์คงเหลือ ${cp.qty_total - cp.qty_used} ไม่พอสำหรับ ${qty}`);
}
export const expireClaims = (c) => c.db.run("UPDATE coupon_claims SET status='expired' WHERE status='pending' AND expires_at<=?", c.now());

const ownCoupon = (c, g, id) => c.db.get(`SELECT cp.* FROM coupons cp JOIN bookings b ON b.id=cp.booking_id
  WHERE cp.id=? AND b.guest_id=?`, id, g.id) ?? notFound('คูปอง');
const booking = (c, id) => c.db.get('SELECT * FROM bookings WHERE id=?', id);

function redeem(c, staff, { cp, b, qty, method, qrId = null, claimId = null }) {
  checkUsable(c, cp, b, qty);
  const n = c.db.run("UPDATE coupons SET qty_used=qty_used+? WHERE id=? AND hotel_id=? AND status='active' AND qty_used+?<=qty_total", qty, cp.id, staff.hotelId, qty);
  if (n !== 1) fail(409, 'no_quota', 'สิทธิ์ไม่พอ');
  c.db.run('INSERT INTO redemptions VALUES(?,?,?,?,?,?,?,?,?,?,?)', newId(c, 'rd'), staff.hotelId, cp.id, b.id, b.room_id, qty, method, qrId, claimId, staff.id, c.now());
  audit(c, staff, staff.hotelId, 'coupon.redeemed', b.ref, `${cp.title} x${qty}`);
  emit(c, staff.hotelId, 'coupon.redeemed', { ref: b.ref, kind: cp.kind, qty });
  return card(c, cp.id, qty);
}
function card(c, couponId, qty) {
  const r = c.db.get(`SELECT cp.title,cp.kind,cp.valid_date,cp.qty_total,cp.qty_used,r.number room,g.name guest FROM coupons cp
    JOIN bookings b ON b.id=cp.booking_id JOIN rooms r ON r.id=b.room_id JOIN guests g ON g.id=b.guest_id WHERE cp.id=?`, couponId);
  return { title: r.title, kind: r.kind, valid_date: r.valid_date, remaining: r.qty_total - r.qty_used, qty_total: r.qty_total,
    room: r.room, guest: r.guest.split(' ')[0], qty };
}
function findQr(c, staff, code) {
  const q = c.db.get('SELECT * FROM coupon_qr WHERE token_hash=?', c.crypto.sha256(code));
  // A QR from another hotel is reported exactly like one that does not exist.
  if (!q || q.hotel_id !== staff.hotelId) fail(404, 'qr_not_found', 'ไม่พบ QR นี้ในโรงแรมของคุณ');
  if (q.used_at) fail(409, 'qr_used', 'QR นี้ถูกใช้ไปแล้ว');
  if (q.revoked_at) fail(409, 'qr_revoked', 'QR นี้ถูกยกเลิกแล้ว ขอให้แขกเปิด QR ใหม่');
  if (q.expires_at <= c.now()) fail(409, 'qr_expired', 'QR หมดอายุ ขอให้แขกเปิด QR ใหม่');
  const b = booking(c, q.booking_id); const cp = c.db.get('SELECT * FROM coupons WHERE id=?', q.coupon_id);
  if (b.room_id !== q.room_id) fail(409, 'room_mismatch', 'แขกย้ายห้องแล้ว ขอให้เปิด QR ใหม่');
  return { q, b, cp };
}
const checkRoom = (c, b, room) => {
  if (room && c.db.get('SELECT number FROM rooms WHERE id=?', b.room_id).number !== room) fail(409, 'room_mismatch', 'เลขห้องไม่ตรงกับคูปอง');
};

export const couponRoutes = {
  // ---- guest ----
  'POST /api/stay/coupons/:id/qr': (c, req) => {
    const g = requireGuest(c, req); const qty = int(req.body.qty, 'จำนวนสิทธิ์', 1, 20);
    return c.db.tx(() => {
      const cp = ownCoupon(c, g, req.params.id); const b = booking(c, cp.booking_id);
      checkUsable(c, cp, b, qty);
      c.db.run('UPDATE coupon_qr SET revoked_at=? WHERE coupon_id=? AND used_at IS NULL AND revoked_at IS NULL', c.now(), cp.id);
      const code = newCode(c, 12); const id = newId(c, 'qr');
      c.db.run('INSERT INTO coupon_qr VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL)', id, c.crypto.sha256(code), cp.hotel_id, cp.id, b.id, b.room_id, qty, c.now(), c.now() + QR_TTL);
      return { status: 201, body: { id, code, qr: `KUBHG1.${code}`, qty, ttl_ms: QR_TTL } };
    });
  },
  'GET /api/stay/qr/:id': (c, req) => {
    const g = requireGuest(c, req);
    const q = c.db.get('SELECT q.* FROM coupon_qr q JOIN bookings b ON b.id=q.booking_id WHERE q.id=? AND b.guest_id=?', req.params.id, g.id) ?? notFound('QR');
    return { body: { status: q.used_at ? 'used' : q.revoked_at ? 'revoked' : q.expires_at <= c.now() ? 'expired' : 'active' } };
  },
  'POST /api/stay/coupons/:id/claim': (c, req) => {
    const g = requireGuest(c, req); const qty = int(req.body.qty, 'จำนวนสิทธิ์', 1, 20);
    limit(c, `claim:${g.id}`, 20, 60e3);
    const code = readCode(req.body.code);
    return c.db.tx(() => {
      expireClaims(c);
      const cp = ownCoupon(c, g, req.params.id); const b = booking(c, cp.booking_id);
      const s = c.db.get('SELECT * FROM station_qr WHERE token_hash=?', c.crypto.sha256(code));
      if (!s || s.hotel_id !== cp.hotel_id) fail(404, 'qr_not_found', 'QR นี้ไม่ใช่จุดบริการของโรงแรมที่คุณพัก');
      if (s.revoked_at || s.expires_at <= c.now()) fail(409, 'qr_expired', 'QR จุดบริการหมดอายุ กรุณาสแกนใหม่จากหน้าจอ');
      if (cp.kind !== 'breakfast') fail(409, 'wrong_kind', 'QR จุดนี้ใช้กับคูปองอาหารเช้าเท่านั้น');
      checkUsable(c, cp, b, qty);
      if (c.db.get("SELECT 1 x FROM coupon_claims WHERE coupon_id=? AND status='pending'", cp.id)) fail(409, 'claim_pending', 'มีคำขอที่รอเจ้าหน้าที่ยืนยันอยู่แล้ว');
      const id = newId(c, 'cl');
      c.db.run("INSERT INTO coupon_claims VALUES(?,?,?,?,?,?,?,'pending',?,?)", id, cp.hotel_id, cp.id, b.id, b.room_id, s.id, qty, c.now(), c.now() + CLAIM_TTL);
      return { status: 201, body: { id, status: 'pending', qty } };
    });
  },
  'GET /api/stay/claims/:id': (c, req) => {
    const g = requireGuest(c, req); c.db.tx(() => expireClaims(c));
    const x = c.db.get('SELECT cl.status,cl.qty FROM coupon_claims cl JOIN bookings b ON b.id=cl.booking_id WHERE cl.id=? AND b.guest_id=?', req.params.id, g.id) ?? notFound('คำขอ');
    return { body: x };
  },

  // ---- staff ----
  'POST /api/hotel/coupons/validate': (c, req) => {
    const s = requireStaff(c, req, 'coupons.redeem'); limit(c, `scan:${s.id}`, 60, 60e3);
    const { q, b, cp } = findQr(c, s, readCode(req.body.code));
    checkUsable(c, cp, b, q.qty);
    return { body: { ...card(c, cp.id, q.qty), expires_in_ms: q.expires_at - c.now() } };
  },
  'POST /api/hotel/coupons/redeem': (c, req) => {
    const s = requireStaff(c, req, 'coupons.redeem'); limit(c, `scan:${s.id}`, 60, 60e3);
    const code = readCode(req.body.code); const room = str(req.body.room, 'เลขห้อง', { optional: true, max: 10 });
    return c.db.tx(() => {
      const { q, b, cp } = findQr(c, s, code); checkRoom(c, b, room);
      if (c.db.run('UPDATE coupon_qr SET used_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>?', c.now(), q.id, c.now()) !== 1) fail(409, 'qr_used', 'QR นี้ถูกใช้ไปแล้ว');
      return { body: redeem(c, s, { cp, b, qty: q.qty, method: 'guest_qr', qrId: q.id }) };
    });
  },
  'POST /api/hotel/station': (c, req) => {
    const s = requireStaff(c, req, 'coupons.redeem');
    return c.db.tx(() => {
      c.db.run('UPDATE station_qr SET revoked_at=? WHERE hotel_id=? AND created_by=? AND revoked_at IS NULL', c.now(), s.hotelId, s.id);
      const code = newCode(c, 12);
      c.db.run('INSERT INTO station_qr VALUES(?,?,?,?,?,?,NULL)', newId(c, 'sq'), c.crypto.sha256(code), s.hotelId, s.id, c.now(), c.now() + STATION_TTL);
      return { status: 201, body: { code, qr: `KUBHS1.${code}`, ttl_ms: STATION_TTL } };
    });
  },
  'GET /api/hotel/claims': (c, req) => {
    const s = requireStaff(c, req, 'coupons.redeem'); c.db.tx(() => expireClaims(c));
    return { body: { claims: c.db.all("SELECT id,coupon_id,qty,created_at FROM coupon_claims WHERE hotel_id=? AND status='pending' ORDER BY created_at", s.hotelId)
      .map((x) => ({ ...card(c, x.coupon_id, x.qty), id: x.id, created_at: x.created_at })) } };
  },
  'POST /api/hotel/claims/:id': (c, req) => {
    const s = requireStaff(c, req, 'coupons.redeem'); const action = oneOf(req.body.action, 'คำสั่ง', ['confirm', 'reject']);
    return c.db.tx(() => {
      const cl = c.db.get('SELECT * FROM coupon_claims WHERE id=? AND hotel_id=?', req.params.id, s.hotelId) ?? notFound('คำขอ');
      if (cl.status !== 'pending' || cl.expires_at <= c.now()) fail(409, 'claim_closed', 'คำขอนี้ถูกจัดการหรือหมดอายุแล้ว');
      const b = booking(c, cl.booking_id); const cp = c.db.get('SELECT * FROM coupons WHERE id=?', cl.coupon_id);
      c.db.run('UPDATE coupon_claims SET status=? WHERE id=?', action === 'confirm' ? 'confirmed' : 'rejected', cl.id);
      if (action === 'reject') { audit(c, s, s.hotelId, 'coupon.claim_rejected', b.ref, cp.title); return { body: { status: 'rejected' } }; }
      if (b.room_id !== cl.room_id) fail(409, 'room_mismatch', 'แขกย้ายห้องแล้ว ขอให้สแกนใหม่');
      return { body: { status: 'confirmed', ...redeem(c, s, { cp, b, qty: cl.qty, method: 'station_qr', claimId: cl.id }) } };
    });
  },
  'POST /api/hotel/coupons': (c, req) => {
    const s = requireStaff(c, req, 'coupons.issue'); const x = req.body;
    const kind = oneOf(x.kind, 'ประเภท', ['breakfast', 'drink', 'other']); const title = str(x.title, 'ชื่อคูปอง', { max: 80 });
    const qty = int(x.qty, 'จำนวนสิทธิ์', 1, 20); const day = date(x.valid_date, 'วันที่ใช้');
    return c.db.tx(() => {
      const b = c.db.get('SELECT * FROM bookings WHERE id=? AND hotel_id=?', str(x.booking_id, 'การจอง'), s.hotelId) ?? notFound('การจอง');
      if (!['confirmed', 'checked_in'].includes(b.status)) fail(409, 'bad_status', 'ออกคูปองได้เฉพาะการจองที่ยืนยันแล้วหรือกำลังเข้าพัก');
      if (day < todayOf(c) || day < b.check_in || day > b.check_out) fail(400, 'bad_date', 'วันที่ใช้ต้องอยู่ในช่วงเข้าพักและไม่ใช่วันที่ผ่านมาแล้ว');
      createCoupon(c, b, { kind, title, day, qty, by: s.id });
      audit(c, s, s.hotelId, 'coupon.issued', b.ref, `${title} x${qty} (${day})`);
      return { status: 201, body: { ok: true } };
    });
  },
  'POST /api/hotel/coupons/:id/void': (c, req) => {
    const s = requireStaff(c, req, 'coupons.issue');
    return c.db.tx(() => {
      const cp = c.db.get('SELECT * FROM coupons WHERE id=? AND hotel_id=?', req.params.id, s.hotelId) ?? notFound('คูปอง');
      if (cp.status !== 'active') fail(409, 'coupon_closed', 'คูปองนี้ถูกปิดแล้ว');
      c.db.run("UPDATE coupons SET status='void' WHERE id=?", cp.id);
      c.db.run('UPDATE coupon_qr SET revoked_at=? WHERE coupon_id=? AND used_at IS NULL AND revoked_at IS NULL', c.now(), cp.id);
      c.db.run("UPDATE coupon_claims SET status='rejected' WHERE coupon_id=? AND status='pending'", cp.id);
      audit(c, s, s.hotelId, 'coupon.voided', booking(c, cp.booking_id).ref, cp.title);
      return { body: { ok: true } };
    });
  },
  'GET /api/hotel/coupons': (c, req) => {
    const s = requireStaff(c, req, 'coupons.report'); const day = req.query.date ? date(req.query.date, 'วันที่') : todayOf(c);
    const coupons = c.db.all(`SELECT cp.id,cp.kind,cp.title,cp.valid_date,cp.qty_total,cp.qty_used,cp.status,b.ref,r.number room,g.name guest
      FROM coupons cp JOIN bookings b ON b.id=cp.booking_id JOIN rooms r ON r.id=b.room_id JOIN guests g ON g.id=b.guest_id
      WHERE cp.hotel_id=? AND cp.valid_date=? ORDER BY r.number,cp.title`, s.hotelId, day)
      .map((x) => ({ ...x, guest: x.guest.split(' ')[0] }));
    const live = coupons.filter((x) => x.status !== 'void');
    const sum = (f) => live.reduce((a, x) => a + f(x), 0);
    const redemptions = c.db.all(`SELECT rd.qty,rd.method,rd.created_at,cp.title,r.number room,st.name staff FROM redemptions rd
      JOIN coupons cp ON cp.id=rd.coupon_id JOIN rooms r ON r.id=rd.room_id JOIN staff st ON st.id=rd.staff_id
      WHERE rd.hotel_id=? AND cp.valid_date=? ORDER BY rd.created_at DESC LIMIT 100`, s.hotelId, day);
    return { body: { date: day, issued: sum((x) => x.qty_total), used: sum((x) => x.qty_used),
      remaining: sum((x) => (x.status === 'active' ? x.qty_total - x.qty_used : 0)), coupons, redemptions } };
  },
};
export function createCoupon(c, b, { kind, title, day, qty, by }) {
  c.db.run("INSERT INTO coupons VALUES(?,?,?,?,?,?,?,0,'active',?,?)", newId(c, 'cp'), b.hotel_id, b.id, kind, title, day, qty, by, c.now());
}
export { closeCouponAccess };
