import { fail, today } from './util.js';

const HEX = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I L O U
export const newId = (c, prefix) => `${prefix}_${HEX(c.crypto.bytes(10))}`;
export const newSecret = (c) => HEX(c.crypto.bytes(32));
export const newCode = (c, len) => Array.from(c.crypto.bytes(len), (x) => ALPHA[x % 32]).join('');
export const normalizeCode = (s) => s.toUpperCase().replace(/^KUBH[GS]1\./, '').replace(/[\s-]/g, '')
  .replace(/O/g, '0').replace(/[IL]/g, '1');

const nextSeq = (c, table) => (c.db.get(`SELECT COALESCE(MAX(seq),0)+1 n FROM ${table}`).n);

export function audit(c, actor, hotelId, action, entity, detail = '') {
  c.db.run('INSERT INTO audit_log VALUES(?,?,?,?,?,?,?,?,?,?)', newId(c, 'au'), nextSeq(c, 'audit_log'),
    hotelId, actor.kind, actor.id ?? null, actor.name, action, entity, detail, c.now());
}
export function post(c, b, type, category, description, amount, by, providerRef = null) {
  c.db.run('INSERT INTO ledger VALUES(?,?,?,?,?,?,?,?,?,?,?)', newId(c, 'le'), nextSeq(c, 'ledger'), b.hotel_id, b.id,
    type, category, description, amount, providerRef, by, c.now());
}
export const balance = (c, bookingId) => c.db.get('SELECT COALESCE(SUM(amount),0) n FROM ledger WHERE booking_id=?', bookingId).n;
export const emit = (c, hotelId, topic, payload) =>
  c.db.run('INSERT INTO integration_outbox(id,hotel_id,topic,payload,created_at) VALUES(?,?,?,?,?)',
    newId(c, 'ob'), hotelId, topic, JSON.stringify(payload), c.now());

export function limit(c, key, max, windowMs) {
  const now = c.now();
  const r = c.db.get('SELECT * FROM rate_limits WHERE key=?', key);
  if (!r || r.reset_at <= now) {
    c.db.run('INSERT OR REPLACE INTO rate_limits VALUES(?,1,?)', key, now + windowMs);
  } else {
    if (r.count >= max) fail(429, 'rate_limited', 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่');
    c.db.run('UPDATE rate_limits SET count=count+1 WHERE key=?', key);
  }
}
export const todayOf = (c) => today(c.now());

export function closeCouponAccess(c, bookingId) {
  c.db.run('UPDATE coupon_qr SET revoked_at=? WHERE booking_id=? AND used_at IS NULL AND revoked_at IS NULL', c.now(), bookingId);
  c.db.run("UPDATE coupon_claims SET status='rejected' WHERE booking_id=? AND status='pending'", bookingId);
}
