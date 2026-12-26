// Super admins: above every hotel. The first one is created in a one-time setup window that needs a setup code
// known only to whoever runs the server; after that, only a super admin can add another.
import { fail, notFound, str, email } from './util.js';
import { newId, audit, limit } from './shared.js';
import { requireStaff, startSession, staffView } from './auth.js';
import { tempPassword, makeHotel } from './manage.js';
import { SUPER } from './permissions.js';

const clean = (s) => String(s).toUpperCase().replace(/[\s-]/g, '');
const exists = (c) => !!c.db.get('SELECT 1 x FROM platform_admins LIMIT 1');
const noHotel = (c) => !c.db.get('SELECT 1 x FROM hotels LIMIT 1');
/** null once a super admin exists. "ready" is false while the server has no setup code. */
export const setupState = (c) => (exists(c) ? null : { ready: clean(c.setupCode ?? '').length >= 8, hotel: noHotel(c), ...(c.preview && { code: c.setupCode }) });
const requireSuper = (c, req) => { const s = requireStaff(c, req); if (s.role !== SUPER) fail(403, 'forbidden', 'เฉพาะ Super Admin เท่านั้น'); return s; };
/** A new sign-in, or the reuse of a switched-off account that belongs to no hotel. Never takes over a working account. */
function makeAdmin(c, mail, name, hash) {
  const u = c.db.get('SELECT id,active FROM staff WHERE email=?', mail);
  if (u && (u.active || c.db.get('SELECT 1 x FROM staff_memberships WHERE staff_id=?', u.id))) fail(409, 'email_taken', 'อีเมลนี้มีบัญชีพนักงานอยู่แล้ว ใช้อีเมลอื่น');
  const id = u?.id ?? newId(c, 'st');
  if (u) c.db.run('UPDATE staff SET name=?,password_hash=?,active=1 WHERE id=?', name, hash, id); else c.db.run('INSERT INTO staff VALUES(?,?,?,?,1)', id, mail, name, hash);
  c.db.run('INSERT INTO platform_admins VALUES(?,?)', id, c.now());
  return id;
}

export const adminRoutes = {
  'POST /api/staff/setup': (c, req) => {
    const st = setupState(c); if (!st) fail(409, 'setup_done', 'มี Super Admin แล้ว ให้ Super Admin คนเดิมเพิ่มให้');
    if (!st.ready) fail(503, 'setup_off', 'ยังไม่ได้ตั้งรหัสตั้งค่าระบบบนเซิร์ฟเวอร์');
    limit(c, `setup:${req.ip}`, 5, 15 * 60e3); limit(c, 'setup', 30, 36e5);
    const code = str(req.body.code, 'รหัสตั้งค่าระบบ', { max: 80 });
    if (c.crypto.sha256(clean(code)) !== c.crypto.sha256(clean(c.setupCode))) fail(403, 'bad_setup_code', 'รหัสตั้งค่าระบบไม่ถูกต้อง');
    const mail = email(req.body.email); const name = str(req.body.name, 'ชื่อ', { min: 2, max: 80 }); const hash = c.crypto.hashPassword(str(req.body.password, 'รหัสผ่าน (อย่างน้อย 12 ตัว)', { min: 12, max: 200 }));
    const hotel = st.hotel ? [str(req.body.hotel_name, 'ชื่อโรงแรม', { max: 80 }), str(req.body.hotel_area, 'จังหวัดหรือพื้นที่', { max: 60 })] : null;
    return c.db.tx(() => {
      if (exists(c)) fail(409, 'setup_done', 'มี Super Admin แล้ว ให้ Super Admin คนเดิมเพิ่มให้');
      const hotelId = hotel ? makeHotel(c, ...hotel) : c.db.get('SELECT id FROM hotels ORDER BY name LIMIT 1').id;
      const id = makeAdmin(c, mail, name, hash); const u = { kind: 'staff', id, name, role: SUPER, hotelId };
      audit(c, u, hotelId, 'admin.created', name, 'คนแรกของระบบ');
      return { status: 201, body: staffView(c, u), cookie: startSession(c, 'staff', id, hotelId) };
    });
  },
  'GET /api/staff/admins': (c, req) => { const s = requireSuper(c, req); return { body: { me: s.id, admins: c.db.all('SELECT st.id,st.name,st.email FROM platform_admins p JOIN staff st ON st.id=p.staff_id ORDER BY p.created_at,st.name') } }; },
  'POST /api/staff/admins': (c, req) => {
    const s = requireSuper(c, req); limit(c, `admin:${s.id}`, 20, 36e5);
    const mail = email(req.body.email); const name = str(req.body.name, 'ชื่อ', { min: 2, max: 80 }); const password = tempPassword(c); const hash = c.crypto.hashPassword(password);
    return c.db.tx(() => { const id = makeAdmin(c, mail, name, hash); audit(c, s, s.hotelId, 'admin.created', name); return { status: 201, body: { id, name, email: mail, password } }; });
  },
  'POST /api/staff/admins/:id/remove': (c, req) => {
    const s = requireSuper(c, req); if (req.params.id === s.id) fail(403, 'self', 'นำสิทธิ์ของตัวเองออกไม่ได้ ให้ Super Admin คนอื่นทำแทน');
    return c.db.tx(() => { const t = c.db.get('SELECT st.id,st.name FROM platform_admins p JOIN staff st ON st.id=p.staff_id WHERE st.id=?', req.params.id) ?? notFound('Super Admin');
      c.db.run('DELETE FROM platform_admins WHERE staff_id=?', t.id); c.db.run('UPDATE staff SET active=0 WHERE id=?', t.id); c.db.run("DELETE FROM sessions WHERE kind='staff' AND user_id=?", t.id);
      audit(c, s, s.hotelId, 'admin.removed', t.name); return { body: { ok: true } }; });
  },
};
