export class AppError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const fail = (status, code, message) => { throw new AppError(status, code, message); };
export const notFound = (what = 'ข้อมูล') => fail(404, 'not_found', `ไม่พบ${what}`);

// ---- input validation: values are read one by one, unknown fields are ignored ----
const bad = (label) => fail(400, 'invalid_input', `ข้อมูลไม่ถูกต้อง: ${label}`);
export const str = (v, label, { min = 1, max = 200, optional = false } = {}) => {
  if (v === undefined || v === null || v === '') { if (optional) return ''; bad(label); }
  if (typeof v !== 'string') bad(label);
  const s = v.trim();
  if (s.length < min || s.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s)) bad(label);
  return s;
};
export const int = (v, label, min, max) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) bad(label);
  return v;
};
export const oneOf = (v, label, list) => (list.includes(v) ? v : bad(label));
export const email = (v) => {
  const s = str(v, 'อีเมล', { max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) bad('อีเมล');
  return s;
};
export const date = (v, label) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) bad(label);
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) bad(label);
  return v;
};

// ---- dates: all hotels operate on Asia/Bangkok (UTC+7, no DST) ----
export const today = (now) => new Date(now + 7 * 3600e3).toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const eachNight = (a, b) => Array.from({ length: diffDays(a, b) }, (_, i) => addDays(a, i));
export const stayRange = (inn, out, now) => {
  date(inn, 'วันเช็กอิน'); date(out, 'วันเช็กเอาต์');
  if (inn < today(now)) fail(400, 'past_date', 'วันเช็กอินต้องไม่ใช่วันที่ผ่านมาแล้ว');
  const n = diffDays(inn, out);
  if (n < 1) fail(400, 'bad_range', 'วันเช็กเอาต์ต้องอยู่หลังวันเช็กอิน');
  if (n > 30) fail(400, 'too_long', 'จองได้สูงสุด 30 คืนต่อครั้ง');
  if (diffDays(today(now), inn) > 365) fail(400, 'too_far', 'จองล่วงหน้าได้ไม่เกิน 1 ปี');
};
export const baht = (satang) => (satang / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
