import { fail, notFound, str, int, oneOf } from './util.js';
import { newId, post, balance, audit, todayOf, limit } from './shared.js';
import { requireGuest } from './auth.js';
import { expireClaims } from './coupons.js';

export const REQ_STATUS = { new: 'รอรับเรื่อง', accepted: 'รับเรื่องแล้ว', in_progress: 'กำลังดำเนินการ', done: 'เสร็จแล้ว', cancelled: 'ยกเลิก' };
export const CATEGORY = { housekeeping: 'แม่บ้าน', towel: 'ผ้าเช็ดตัว', amenity: 'ของใช้ในห้อง', breakfast: 'อาหารเช้าที่ห้อง', room_service: 'Room service', cleaning: 'ทำความสะอาดหลังเช็กเอาต์' };

export const requestView = (c, r) => ({
  id: r.id, dept: r.dept, category: r.category, category_label: CATEGORY[r.category], note: r.note, total: r.total, status: r.status,
  status_label: REQ_STATUS[r.status], created_at: r.created_at, updated_at: r.updated_at,
  items: c.db.all('SELECT name,qty,price FROM service_request_items WHERE request_id=?', r.id),
});

export const stayRoutes = {
  'GET /api/stay': (c, req) => {
    const g = requireGuest(c, req); c.db.tx(() => expireClaims(c));
    const stays = c.db.all("SELECT * FROM bookings WHERE guest_id=? AND status='checked_in' ORDER BY checked_in_at", g.id).map((b) => {
      const h = c.db.get('SELECT id,name,area,scene FROM hotels WHERE id=?', b.hotel_id);
      const r = c.db.get('SELECT r.number,r.floor,t.name type FROM rooms r JOIN room_types t ON t.id=r.room_type_id WHERE r.id=?', b.room_id);
      return {
        id: b.id, ref: b.ref, hotel: h, room: r, check_in: b.check_in, check_out: b.check_out, guests: b.guests,
        balance: balance(c, b.id),
        folio: c.db.all('SELECT type,category,description,amount,created_at FROM ledger WHERE booking_id=? ORDER BY seq', b.id),
        items: c.db.all('SELECT id,category,name,price,max_qty FROM service_items WHERE hotel_id=? AND active=1 ORDER BY category,price,name', b.hotel_id),
        requests: c.db.all('SELECT * FROM service_requests WHERE booking_id=? ORDER BY created_at DESC', b.id).map((x) => requestView(c, x)),
        coupons: c.db.all('SELECT id,kind,title,valid_date,qty_total,qty_used,status FROM coupons WHERE booking_id=? ORDER BY valid_date,title', b.id)
          .map((x) => ({ ...x, pending_claim: !!c.db.get("SELECT 1 x FROM coupon_claims WHERE coupon_id=? AND status='pending'", x.id) })),
      };
    });
    const upcoming = c.db.get("SELECT count(*) n FROM bookings WHERE guest_id=? AND status IN('pending','confirmed')", g.id).n;
    return { body: { today: todayOf(c), stays, upcoming } };
  },
  'POST /api/stay/:id/requests': (c, req) => {
    const g = requireGuest(c, req); limit(c, `req:${g.id}`, 20, 60e3);
    const cat = oneOf(req.body.category, 'ประเภทบริการ', ['housekeeping', 'towel', 'amenity', 'breakfast', 'room_service']);
    const note = str(req.body.note, 'หมายเหตุ', { optional: true, max: 300 });
    const lines = req.body.items;
    if (!Array.isArray(lines) || lines.length < 1 || lines.length > 20) fail(400, 'invalid_input', 'กรุณาเลือกรายการอย่างน้อย 1 รายการ');
    return c.db.tx(() => {
      const b = c.db.get('SELECT * FROM bookings WHERE id=? AND guest_id=?', req.params.id, g.id) ?? notFound('การเข้าพัก');
      if (b.status !== 'checked_in') fail(409, 'not_in_house', 'สั่งบริการได้หลัง Front Desk เช็กอินให้แล้วเท่านั้น');
      const seen = new Set();
      const items = lines.map((l) => {
        const it = c.db.get('SELECT * FROM service_items WHERE id=? AND hotel_id=? AND category=? AND active=1', str(l?.item_id, 'รายการ'), b.hotel_id, cat) ?? notFound('รายการบริการ');
        if (seen.has(it.id)) fail(400, 'invalid_input', 'มีรายการซ้ำ'); seen.add(it.id);
        return { it, qty: int(l.qty, 'จำนวน', 1, it.max_qty) };
      });
      const id = newId(c, 'sr'); const total = items.reduce((a, x) => a + x.it.price * x.qty, 0);
      c.db.run("INSERT INTO service_requests VALUES(?,?,?,?,?,?,?,?,'new',?,?,NULL)", id, b.hotel_id, b.id, b.room_id, items[0].it.dept, cat, note, total, c.now(), c.now());
      for (const x of items) c.db.run('INSERT INTO service_request_items VALUES(?,?,?,?)', id, x.it.name, x.qty, x.it.price);
      audit(c, g, b.hotel_id, 'request.created', b.ref, CATEGORY[cat]);
      return { status: 201, body: requestView(c, c.db.get('SELECT * FROM service_requests WHERE id=?', id)) };
    });
  },
  'POST /api/stay/requests/:id/cancel': (c, req) => {
    const g = requireGuest(c, req);
    return c.db.tx(() => {
      const r = c.db.get('SELECT r.*,b.ref FROM service_requests r JOIN bookings b ON b.id=r.booking_id WHERE r.id=? AND b.guest_id=?', req.params.id, g.id) ?? notFound('คำขอ');
      if (r.status !== 'new') fail(409, 'bad_status', 'โรงแรมรับเรื่องแล้ว กรุณาติดต่อ Front Desk');
      c.db.run("UPDATE service_requests SET status='cancelled',updated_at=? WHERE id=?", c.now(), r.id);
      audit(c, g, r.hotel_id, 'request.cancelled', r.ref, CATEGORY[r.category]);
      return { body: { ok: true } };
    });
  },
  'GET /api/receipts': (c, req) => {
    const g = requireGuest(c, req);
    return { body: { receipts: c.db.all(`SELECT r.id,r.number,r.snapshot,r.created_at FROM receipts r JOIN bookings b ON b.id=r.booking_id
      WHERE b.guest_id=? ORDER BY r.created_at DESC`, g.id).map((r) => ({ id: r.id, number: r.number, created_at: r.created_at, ...JSON.parse(r.snapshot) })) } };
  },
};
/** Food and paid items are charged once, when staff mark the request as delivered. */
export function chargeRequest(c, r, staffId) {
  if (r.total > 0 && r.booking_id) {
    const b = c.db.get('SELECT * FROM bookings WHERE id=?', r.booking_id);
    post(c, b, 'charge', r.category, `${CATEGORY[r.category]}: ` + c.db.all('SELECT name,qty FROM service_request_items WHERE request_id=?', r.id).map((i) => `${i.name} x${i.qty}`).join(', '), r.total, staffId);
  }
}
