import { fail, str, email, oneOf } from './util.js';
import { newId, newSecret, limit, audit } from './shared.js';
import { can, permsOf, roleLabel, SUPER } from './permissions.js';

const TTL = { guest: 7 * 864e5, staff: 12 * 36e5 };
export const COOKIE = { guest: 'kubh_guest', staff: 'kubh_staff' };

export function startSession(c, kind, userId, hotelId) {
  const token = newSecret(c);
  c.db.run('DELETE FROM sessions WHERE expires_at<=?', c.now());
  c.db.run('INSERT INTO sessions VALUES(?,?,?,?,?,?)', c.crypto.sha256(token), kind, userId, hotelId, c.now(), c.now() + TTL[kind]);
  return { name: COOKIE[kind], value: token, maxAge: TTL[kind] / 1000 };
}
const session = (c, req, kind) => {
  const t = req.cookies[COOKIE[kind]];
  if (!t) return null;
  return c.db.get('SELECT * FROM sessions WHERE token_hash=? AND kind=? AND expires_at>?', c.crypto.sha256(t), kind, c.now()) ?? null;
};

export function requireGuest(c, req) {
  const s = session(c, req, 'guest');
  const g = s && c.db.get('SELECT id,email,name,phone FROM guests WHERE id=?', s.user_id);
  if (!g) fail(401, 'guest_login_required', 'กรุณาเข้าสู่ระบบ');
  return { kind: 'guest', ...g };
}
// Tenant and role come only from the session + membership row, never from the request.
export function requireStaff(c, req, perm) {
  const s = session(c, req, 'staff');
  const u = s && (c.db.get(`SELECT st.id,st.name,'${SUPER}' role,h.id hotel_id FROM platform_admins p JOIN staff st ON st.id=p.staff_id JOIN hotels h ON h.id=?
    WHERE st.id=? AND st.active=1`, s.hotel_id, s.user_id)
    ?? c.db.get(`SELECT st.id,st.name,m.role,m.hotel_id FROM staff st JOIN staff_memberships m ON m.staff_id=st.id
    WHERE st.id=? AND m.hotel_id=? AND st.active=1`, s.user_id, s.hotel_id));
  if (!u) fail(401, 'staff_login_required', 'กรุณาเข้าสู่ระบบพนักงาน');
  if (perm && !can(u.role, perm)) fail(403, 'forbidden', 'บทบาทของคุณไม่มีสิทธิ์ทำรายการนี้');
  return { kind: 'staff', ...u, hotelId: u.hotel_id };
}

const checkLogin = (c, req, table) => {
  const mail = email(req.body.email); const pw = str(req.body.password, 'รหัสผ่าน', { max: 200 });
  limit(c, `login:${table}:${mail}:${req.ip}`, 8, 5 * 60e3);
  const u = c.db.get(`SELECT * FROM ${table} WHERE email=?`, mail);
  c.dummyHash ??= c.crypto.hashPassword('not-a-password');
  const ok = c.crypto.verifyPassword(pw, u?.password_hash ?? c.dummyHash); // same cost whether or not the user exists
  if (!u || !ok || u.active === 0) fail(401, 'bad_login', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  c.db.run('DELETE FROM rate_limits WHERE key=?', `login:${table}:${mail}:${req.ip}`);
  return u;
};
const drop = (c, req, kind) => {
  const t = req.cookies[COOKIE[kind]];
  if (t) c.db.run('DELETE FROM sessions WHERE token_hash=?', c.crypto.sha256(t));
  return { body: { ok: true }, cookie: { name: COOKIE[kind], value: '', maxAge: 0 } };
};
const guestView = (g) => ({ id: g.id, email: g.email, name: g.name, phone: g.phone });

export const isSuper = (c, id) => !!c.db.get('SELECT 1 x FROM platform_admins WHERE staff_id=?', id);
export function staffView(c, u) {
  const hotels = u.role === SUPER ? c.db.all('SELECT id,name FROM hotels ORDER BY name').map((h) => ({ ...h, role: SUPER })) : c.db.all(`SELECT h.id,h.name,m.role FROM staff_memberships m JOIN hotels h ON h.id=m.hotel_id
    WHERE m.staff_id=? ORDER BY h.name`, u.id);
  return { id: u.id, name: u.name, role: u.role, role_label: roleLabel(u.role), hotel_id: u.hotelId,
    hotel_name: hotels.find((h) => h.id === u.hotelId).name, hotels, permissions: permsOf(u.role) };
}

export const authRoutes = {
  'POST /api/guest/register': (c, req) => {
    limit(c, `register:${req.ip}`, c.registerPerHour ?? 20, 36e5);
    const mail = email(req.body.email); const name = str(req.body.name, 'ชื่อ', { min: 2, max: 80 });
    const phone = str(req.body.phone, 'เบอร์โทร', { max: 20, optional: true });
    if (phone && !/^[0-9+\- ]{8,20}$/.test(phone)) fail(400, 'invalid_input', 'ข้อมูลไม่ถูกต้อง: เบอร์โทร');
    const pw = str(req.body.password, 'รหัสผ่าน (อย่างน้อย 8 ตัว)', { min: 8, max: 200 });
    if (c.db.get('SELECT 1 x FROM guests WHERE email=?', mail)) fail(409, 'email_taken', 'อีเมลนี้มีบัญชีแล้ว กรุณาเข้าสู่ระบบ');
    const id = newId(c, 'gu');
    c.db.run('INSERT INTO guests VALUES(?,?,?,?,?,?)', id, mail, name, phone, c.crypto.hashPassword(pw), c.now());
    return { status: 201, body: guestView({ id, email: mail, name, phone }), cookie: startSession(c, 'guest', id, null) };
  },
  'POST /api/guest/login': (c, req) => {
    const g = checkLogin(c, req, 'guests');
    return { body: guestView(g), cookie: startSession(c, 'guest', g.id, null) };
  },
  'POST /api/guest/logout': (c, req) => drop(c, req, 'guest'),
  'GET /api/guest/me': (c, req) => ({ body: guestView(requireGuest(c, req)) }),

  'POST /api/staff/login': (c, req) => {
    const u = checkLogin(c, req, 'staff');
    const m = isSuper(c, u.id) ? c.db.get(`SELECT id hotel_id,'${SUPER}' role FROM hotels ORDER BY name LIMIT 1`) : c.db.get('SELECT * FROM staff_memberships WHERE staff_id=? ORDER BY hotel_id LIMIT 1', u.id);
    if (!m) fail(403, 'no_hotel', 'บัญชีนี้ยังไม่ผูกกับโรงแรม');
    c.db.tx(() => audit(c, { kind: 'staff', id: u.id, name: u.name }, m.hotel_id, 'staff.login', 'session'));
    return { body: staffView(c, { ...u, role: m.role, hotelId: m.hotel_id }), cookie: startSession(c, 'staff', u.id, m.hotel_id) };
  },
  'POST /api/staff/logout': (c, req) => drop(c, req, 'staff'),
  'GET /api/staff/me': (c, req) => ({ body: staffView(c, requireStaff(c, req)) }),
  'POST /api/staff/switch-hotel': (c, req) => {
    const u = requireStaff(c, req);
    const ids = staffView(c, u).hotels.map((h) => h.id);
    if (!ids.includes(req.body.hotel_id)) fail(403, 'forbidden', 'คุณไม่มีสิทธิ์ในโรงแรมนี้');
    const hotelId = oneOf(req.body.hotel_id, 'โรงแรม', ids);
    c.db.run('UPDATE sessions SET hotel_id=? WHERE token_hash=?', hotelId, c.crypto.sha256(req.cookies[COOKIE.staff]));
    return { body: staffView(c, requireStaff(c, req)) };
  },
};
