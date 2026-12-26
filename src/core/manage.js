// Hotel structure: who works here, what each role may do, room types, rooms and hotel information.
// The hotel is always the one in the staff session. Rank rule: super admin and owner manage every hotel role, manager manages the four departments.
import { fail, notFound, str, int, oneOf, email } from './util.js';
import { newId, newCode, audit, limit } from './shared.js';
import { requireStaff, isSuper } from './auth.js';
import { ROLES, PERMISSIONS, SUPER, can } from './permissions.js';
import { DEMO_ACCOUNTS } from './seed.js';

const UNDER = { [SUPER]: Object.keys(ROLES), owner: Object.keys(ROLES), manager: ['front_desk', 'housekeeping', 'kitchen', 'accounting'] };
const outranks = (role, other) => !!UNDER[role]?.includes(other);
const PERM_LABEL = {
  'dashboard.view': 'ดูภาพรวม', 'revenue.view': 'ดูรายได้', 'rooms.view': 'ดูปฏิทินห้อง', 'rooms.clean': 'เปลี่ยนสถานะความสะอาด', 'rooms.block': 'ปิดและเปิดห้อง', 'rates.manage': 'ตั้งราคา',
  'bookings.view': 'ดูการจอง', 'bookings.manage': 'เช็กอิน เช็กเอาต์ จัดการการจอง', 'queue.housekeeping': 'คิวงานแม่บ้าน', 'queue.kitchen': 'คิวงานครัว', 'coupons.issue': 'ออกและยกเลิกคูปอง', 'coupons.redeem': 'สแกนใช้คูปอง',
  'coupons.report': 'รายงานคูปอง', 'billing.view': 'ดูบัญชี', 'billing.payment': 'รับชำระ', 'billing.adjust': 'ปรับยอด', 'audit.view': 'ดูประวัติระบบ', 'structure.manage': 'จัดการทีมงานและห้องพัก', 'hotel.manage': 'แก้ข้อมูลโรงแรม และเพิ่มโรงแรม',
};
const isDemo = (c, mail) => c.demo && DEMO_ACCOUNTS.some((a) => a.email === mail);
export const tempPassword = (c) => newCode(c, 12).match(/.{4}/g).join('-');
const list = (v, label, max = 24) => { if (!Array.isArray(v) || v.length > max) fail(400, 'invalid_input', `ข้อมูลไม่ถูกต้อง: ${label}`); return v.map((x) => str(x, label, { max: 80 })); };
const hhmm = (v, label) => { const s = str(v, label, { max: 5 }); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) fail(400, 'invalid_input', `ข้อมูลไม่ถูกต้อง: ${label}`); return s; };
const amenities = (v) => {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length > 12) fail(400, 'invalid_input', 'ข้อมูลไม่ถูกต้อง: สิ่งอำนวยความสะดวก');
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [str(k, 'หมวดสิ่งอำนวยความสะดวก', { max: 60 }), list(x, 'สิ่งอำนวยความสะดวก')]));
};
const member = (c, s, id) => c.db.get(`SELECT st.id,st.name,st.email,m.role FROM staff st JOIN staff_memberships m ON m.staff_id=st.id
  WHERE st.id=? AND m.hotel_id=?`, id, s.hotelId) ?? notFound('พนักงาน');
const target = (c, s, id) => {
  const t = member(c, s, id);
  if (t.id === s.id) fail(403, 'self', 'แก้บทบาทหรือนำบัญชีของตัวเองออกไม่ได้');
  if (!outranks(s.role, t.role)) fail(403, 'forbidden', 'บทบาทของคุณจัดการพนักงานคนนี้ไม่ได้');
  return t;
};
const roleFor = (s, v) => { const r = oneOf(v, 'บทบาท', Object.keys(ROLES)); if (!outranks(s.role, r)) fail(403, 'forbidden', 'บทบาทของคุณกำหนดตำแหน่งนี้ไม่ได้'); return r; };
const type = (c, s, id) => c.db.get('SELECT * FROM room_types WHERE id=? AND hotel_id=?', id, s.hotelId) ?? notFound('ประเภทห้อง');
const room = (c, s, id) => c.db.get('SELECT * FROM rooms WHERE id=? AND hotel_id=?', id, s.hotelId) ?? notFound('ห้อง');
const typeInput = (x) => ({ name: str(x.name, 'ชื่อประเภทห้อง', { max: 60 }), description: str(x.description, 'คำอธิบาย', { max: 400 }), capacity: int(x.capacity, 'จำนวนผู้เข้าพัก', 1, 6), beds: str(x.beds, 'เตียง', { max: 80 }),
  size: int(x.size_sqm, 'ขนาดห้อง', 5, 1000), price: int(x.base_price, 'ราคา', 100, 1e8), layout: str(x.layout, 'แบ่งพื้นที่', { max: 120, optional: true }), bathroom: str(x.bathroom, 'ห้องน้ำ', { max: 120, optional: true }), amenities: amenities(x.amenities) });
const numberOf = (v) => { const s = str(v, 'เลขห้อง', { max: 8 }); if (!/^[0-9A-Za-zก-๙-]+$/.test(s)) fail(400, 'invalid_input', 'เลขห้องใช้ได้เฉพาะตัวเลข ตัวอักษร และขีด'); return s; };
const taken = (c, s, number, except = '') => { if (c.db.get('SELECT 1 x FROM rooms WHERE hotel_id=? AND number=? AND id<>?', s.hotelId, number, except)) fail(409, 'room_exists', `มีห้อง ${number} อยู่แล้ว`); };

export const makeHotel = (c, name, area) => { const id = newId(c, 'ho'); c.db.run('INSERT INTO hotels VALUES(?,?,?,?,?,?,?,?,0,?)', id, `h${newCode(c, 6).toLowerCase()}`, name, area, 'ยังไม่มีคำอธิบาย', 'river', 2, 0, JSON.stringify({ check_in: '14:00', check_out: '12:00', view: '', facilities: [] })); return id; };

export const manageRoutes = {
  'GET /api/hotel/structure': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); const h = c.db.get('SELECT * FROM hotels WHERE id=?', s.hotelId);
    return { body: { me: s.id, assignable: UNDER[s.role], can_edit_hotel: can(s.role, 'hotel.manage'),
      hotel: { name: h.name, area: h.area, description: h.description, scene: h.scene, active: !!h.active, free_cancel_days: h.free_cancel_days, breakfast_price: h.breakfast_price, ...JSON.parse(h.details) },
      roles: Object.entries(ROLES).map(([id, label]) => ({ id, label })),
      staff: c.db.all('SELECT st.id,st.name,st.email,m.role FROM staff st JOIN staff_memberships m ON m.staff_id=st.id WHERE m.hotel_id=? ORDER BY st.name', s.hotelId)
        .map((x) => ({ ...x, manageable: x.id !== s.id && outranks(s.role, x.role) })),
      permissions: Object.entries(PERMISSIONS).map(([id, roles]) => ({ id, label: PERM_LABEL[id], roles })),
      types: c.db.all('SELECT * FROM room_types WHERE hotel_id=? ORDER BY base_price', s.hotelId).map(({ details, hotel_id, ...t }) => ({ ...JSON.parse(details), ...t,
        rooms: c.db.all('SELECT id,number,floor FROM rooms WHERE room_type_id=? ORDER BY floor,number', t.id) })) } };
  },
  'POST /api/hotel/staff': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); limit(c, `staff:${s.id}`, 60, 36e5);
    const mail = email(req.body.email); const name = str(req.body.name, 'ชื่อ', { min: 2, max: 80 }); const role = roleFor(s, req.body.role);
    const pw = tempPassword(c); const hash = c.crypto.hashPassword(pw);
    return c.db.tx(() => {
      const u = c.db.get('SELECT id,name FROM staff WHERE email=?', mail); const hotels = u ? c.db.all('SELECT hotel_id FROM staff_memberships WHERE staff_id=?', u.id).map((x) => x.hotel_id) : [];
      if (u && isSuper(c, u.id)) fail(409, 'email_taken', 'อีเมลนี้มีบัญชีพนักงานอยู่แล้ว');
      let id = u?.id; let password = pw;
      if (!u) { id = newId(c, 'st'); c.db.run('INSERT INTO staff VALUES(?,?,?,?,1)', id, mail, name, hash); }
      else if (!hotels.length && !isDemo(c, mail)) c.db.run('UPDATE staff SET name=?,password_hash=?,active=1 WHERE id=?', name, hash, id);
      else {
        // Someone who already works elsewhere: only an owner of that other hotel may add them, and their password stays as it is.
        const mine = c.db.all("SELECT hotel_id FROM staff_memberships WHERE staff_id=? AND role='owner'", s.id).map((x) => x.hotel_id);
        if (hotels.includes(s.hotelId) || (hotels.length && !(s.role === SUPER || (s.role === 'owner' && hotels.some((x) => mine.includes(x)))))) fail(409, 'email_taken', 'อีเมลนี้มีบัญชีพนักงานอยู่แล้ว');
        password = null;
      }
      c.db.run('INSERT INTO staff_memberships VALUES(?,?,?)', id, s.hotelId, role);
      audit(c, s, s.hotelId, 'staff.added', password ? name : u.name, ROLES[role]); return { status: 201, body: { id, name: password ? name : u.name, email: mail, password } };
    });
  },
  'POST /api/hotel/staff/:id/role': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); const role = roleFor(s, req.body.role);
    return c.db.tx(() => { const t = target(c, s, req.params.id); c.db.run('UPDATE staff_memberships SET role=? WHERE staff_id=? AND hotel_id=?', role, t.id, s.hotelId);
      audit(c, s, s.hotelId, 'staff.role', t.name, `${ROLES[t.role]} เป็น ${ROLES[role]}`); return { body: { ok: true } }; });
  },
  'POST /api/hotel/staff/:id/remove': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage');
    return c.db.tx(() => { const t = target(c, s, req.params.id); c.db.run('DELETE FROM staff_memberships WHERE staff_id=? AND hotel_id=?', t.id, s.hotelId);
      c.db.run("DELETE FROM sessions WHERE kind='staff' AND user_id=? AND hotel_id=?", t.id, s.hotelId); audit(c, s, s.hotelId, 'staff.removed', t.name, ROLES[t.role]); return { body: { ok: true } }; });
  },
  'POST /api/hotel/staff/:id/reset-password': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); const pw = tempPassword(c); const hash = c.crypto.hashPassword(pw);
    return c.db.tx(() => { const t = target(c, s, req.params.id); if (isDemo(c, t.email)) fail(403, 'demo_account', 'บัญชีตัวอย่างใช้รหัสผ่านร่วมกัน จึงเปลี่ยนไม่ได้');
      if (s.role !== SUPER) for (const m of c.db.all('SELECT hotel_id,role FROM staff_memberships WHERE staff_id=?', t.id)) { // the password opens every hotel this person works at
        const mine = c.db.get('SELECT role FROM staff_memberships WHERE staff_id=? AND hotel_id=?', s.id, m.hotel_id); if (!mine || !outranks(mine.role, m.role)) fail(403, 'forbidden', 'พนักงานคนนี้ทำงานที่โรงแรมอื่นด้วย คุณจึงตั้งรหัสผ่านใหม่ให้ไม่ได้'); }
      c.db.run('UPDATE staff SET password_hash=? WHERE id=?', hash, t.id); c.db.run("DELETE FROM sessions WHERE kind='staff' AND user_id=?", t.id);
      audit(c, s, s.hotelId, 'staff.password_reset', t.name); return { body: { name: t.name, email: t.email, password: pw } }; });
  },
  'POST /api/staff/password': (c, req) => {
    const s = requireStaff(c, req); const u = c.db.get('SELECT email,password_hash FROM staff WHERE id=?', s.id); limit(c, `password:${s.id}`, 8, 5 * 60e3);
    if (isDemo(c, u.email)) fail(403, 'demo_account', 'บัญชีตัวอย่างใช้รหัสผ่านร่วมกัน จึงเปลี่ยนไม่ได้');
    const next = str(req.body.next, 'รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)', { min: 8, max: 200 });
    if (!c.crypto.verifyPassword(str(req.body.current, 'รหัสผ่านปัจจุบัน', { max: 200 }), u.password_hash)) fail(400, 'bad_password', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
    c.db.run('UPDATE staff SET password_hash=? WHERE id=?', c.crypto.hashPassword(next), s.id);
    c.db.run("DELETE FROM sessions WHERE kind='staff' AND user_id=? AND token_hash<>?", s.id, c.crypto.sha256(req.cookies.kubh_staff)); return { body: { ok: true } };
  },

  'POST /api/hotel/room-types': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); const x = typeInput(req.body); const id = `rt_${newId(c, 't').slice(2)}`;
    return c.db.tx(() => { c.db.run('INSERT INTO room_types VALUES(?,?,?,?,?,?,?,?,?)', id, s.hotelId, x.name, x.description, x.capacity, x.beds, x.size, x.price, JSON.stringify({ layout: x.layout, bathroom: x.bathroom, smoking: false, photos: [], amenities: x.amenities }));
      audit(c, s, s.hotelId, 'room_type.created', x.name); return { status: 201, body: { id } }; });
  },
  'POST /api/hotel/room-types/:id': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); const x = typeInput(req.body);
    return c.db.tx(() => { const t = type(c, s, req.params.id); const d = { ...JSON.parse(t.details), layout: x.layout, bathroom: x.bathroom, amenities: x.amenities }; if (x.description !== t.description) delete d.long;
      c.db.run('UPDATE room_types SET name=?,description=?,capacity=?,beds=?,size_sqm=?,base_price=?,details=? WHERE id=?', x.name, x.description, x.capacity, x.beds, x.size, x.price, JSON.stringify(d), t.id);
      audit(c, s, s.hotelId, 'room_type.updated', x.name); return { body: { ok: true } }; });
  },
  'POST /api/hotel/rooms': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); const floor = int(req.body.floor, 'ชั้น', 0, 200); const nums = [...new Set(list(req.body.numbers, 'เลขห้อง', 40).map(numberOf))]; if (!nums.length) fail(400, 'invalid_input', 'ใส่เลขห้องอย่างน้อย 1 ห้อง');
    return c.db.tx(() => { const t = type(c, s, req.body.room_type_id);
      for (const n of nums) { taken(c, s, n); c.db.run("INSERT INTO rooms VALUES(?,?,?,?,?,'clean')", newId(c, 'rm'), s.hotelId, t.id, n, floor); }
      audit(c, s, s.hotelId, 'room.added', `ห้อง ${nums.join(', ')}`, t.name); return { status: 201, body: { added: nums.length } }; });
  },
  'POST /api/hotel/rooms/:id': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage'); const n = numberOf(req.body.number); const floor = int(req.body.floor, 'ชั้น', 0, 200);
    return c.db.tx(() => { const r = room(c, s, req.params.id); taken(c, s, n, r.id); c.db.run('UPDATE rooms SET number=?,floor=? WHERE id=?', n, floor, r.id); audit(c, s, s.hotelId, 'room.updated', `ห้อง ${r.number}`, `ห้อง ${n} ชั้น ${floor}`); return { body: { ok: true } }; });
  },
  'POST /api/hotel/rooms/:id/remove': (c, req) => {
    const s = requireStaff(c, req, 'structure.manage');
    return c.db.tx(() => { const r = room(c, s, req.params.id);
      if (['bookings', 'room_nights', 'service_requests'].some((t) => c.db.get(`SELECT 1 x FROM ${t} WHERE room_id=? LIMIT 1`, r.id))) fail(409, 'room_in_use', 'ห้องนี้มีประวัติการจองหรือถูกปิดอยู่ จึงลบไม่ได้ ใช้ “ปิดห้อง” ในหน้าห้องและราคาแทน');
      c.db.run('DELETE FROM rooms WHERE id=?', r.id); audit(c, s, s.hotelId, 'room.removed', `ห้อง ${r.number}`); return { body: { ok: true } }; });
  },

  'POST /api/hotel/info': (c, req) => {
    const s = requireStaff(c, req, 'hotel.manage'); const x = req.body; if (typeof x.active !== 'boolean') fail(400, 'invalid_input', 'ข้อมูลไม่ถูกต้อง: เปิดรับจอง');
    const v = [str(x.name, 'ชื่อโรงแรม', { max: 80 }), str(x.area, 'จังหวัดหรือพื้นที่', { max: 60 }), str(x.description, 'คำอธิบาย', { max: 300 }), oneOf(x.scene, 'บรรยากาศ', ['river', 'mountain', 'sea']), int(x.free_cancel_days, 'วันยกเลิกฟรี', 0, 30), int(x.breakfast_price, 'ราคาอาหารเช้า', 0, 1e6), x.active ? 1 : 0];
    const d = { check_in: hhmm(x.check_in, 'เวลาเช็กอิน'), check_out: hhmm(x.check_out, 'เวลาเช็กเอาต์'), view: str(x.view, 'วิว', { max: 60, optional: true }), facilities: list(x.facilities, 'สิ่งอำนวยความสะดวก') };
    return c.db.tx(() => { if (x.active && !c.db.get('SELECT 1 x FROM rooms WHERE hotel_id=?', s.hotelId)) fail(409, 'no_rooms', 'เพิ่มห้องพักอย่างน้อย 1 ห้องก่อนเปิดรับจอง');
      const old = JSON.parse(c.db.get('SELECT details FROM hotels WHERE id=?', s.hotelId).details);
      c.db.run('UPDATE hotels SET name=?,area=?,description=?,scene=?,free_cancel_days=?,breakfast_price=?,active=?,details=? WHERE id=?', ...v, JSON.stringify({ ...old, ...d }), s.hotelId);
      audit(c, s, s.hotelId, 'hotel.updated', v[0], x.active ? 'เปิดรับจอง' : 'ปิดรับจอง'); return { body: { ok: true } }; });
  },
  // A new hotel starts closed, owned by the person who made it (a super admin appoints an owner later), with a copy of the current hotel's service menu.
  'POST /api/hotels': (c, req) => {
    const s = requireStaff(c, req, 'hotel.manage'); limit(c, `hotel:${s.id}`, 10, 864e5); const name = str(req.body.name, 'ชื่อโรงแรม', { max: 80 }); const area = str(req.body.area, 'จังหวัดหรือพื้นที่', { max: 60 });
    return c.db.tx(() => { const id = makeHotel(c, name, area);
      if (s.role !== SUPER) c.db.run("INSERT INTO staff_memberships VALUES(?,?,'owner')", s.id, id);
      for (const i of c.db.all('SELECT * FROM service_items WHERE hotel_id=? AND active=1', s.hotelId)) c.db.run('INSERT INTO service_items VALUES(?,?,?,?,?,?,?,1)', newId(c, 'si'), id, i.category, i.dept, i.name, i.price, i.max_qty);
      audit(c, s, id, 'hotel.created', name); return { status: 201, body: { id } }; });
  },
};
