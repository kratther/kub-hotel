import { AppError } from './util.js';
import { authRoutes } from './auth.js';
import { bookingRoutes } from './booking.js';
import { stayRoutes } from './stay.js';
import { couponRoutes } from './coupons.js';
import { manageRoutes } from './manage.js';
import { hotelRoutes } from './hotel.js';
import { adminRoutes, setupState } from './admin.js';
import { todayOf } from './shared.js';
import { DEMO_ACCOUNTS } from './seed.js';

const metaRoutes = {
  'GET /api/meta': (c, req) => ({ body: { today: todayOf(c), demo: c.demo, preview: !!c.preview, accounts: c.demo ? DEMO_ACCOUNTS.filter((a) => req.site === 'both' || (a.kind === 'staff') === (req.site === 'management')) : [], ...(req.site !== 'booking' && { setup: setupState(c) }) } }),
};
const table = Object.entries({ ...metaRoutes, ...authRoutes, ...bookingRoutes, ...stayRoutes, ...couponRoutes, ...hotelRoutes, ...manageRoutes, ...adminRoutes }).map(([k, handler]) => {
  const [method, path] = k.split(' ');
  const parts = path.split('/');
  return { method, parts, handler, fixed: !path.includes(':'), site: parts[2] === 'meta' ? null : ['staff', 'hotel', 'hotels'].includes(parts[2]) ? 'management' : 'booking' };
}).sort((a, b) => b.fixed - a.fixed);

/**
 * Transport-neutral entry point: the Node server and the in-browser preview both call this.
 * req = { site, method, path, query, body, cookies, ip } -> { status, body, cookie? }
 * site is set by the server, never by the client: 'booking' and 'management' each reach only their own API.
 * 'both' is for the preview page and the API tests. A missing site reaches nothing.
 */
export function createApp(c) {
  return async (req) => {
    if (!['booking', 'management', 'both'].includes(req.site)) return { status: 404, body: { error: 'not_found', message: 'ไม่พบหน้าที่เรียก' } };
    const parts = req.path.split('/');
    for (const r of table) {
      if (r.method !== req.method || r.parts.length !== parts.length) continue;
      if (r.site && req.site !== 'both' && r.site !== req.site) continue;
      const params = {};
      if (!r.parts.every((p, i) => (p[0] === ':' ? (params[p.slice(1)] = parts[i]) : p === parts[i]))) continue;
      try {
        return { status: 200, ...(await r.handler(c, { ...req, params })) };
      } catch (e) {
        if (e instanceof AppError) return { status: e.status, body: { error: e.code, message: e.message } };
        // Last line of defence: a constraint fired that the service code did not anticipate.
        if (/UNIQUE constraint failed/.test(e.message)) return { status: 409, body: { error: 'conflict', message: 'มีรายการอื่นทำพร้อมกัน กรุณาลองใหม่' } };
        c.log?.(e);
        return { status: 500, body: { error: 'server_error', message: 'ระบบขัดข้อง กรุณาลองใหม่' } };
      }
    }
    return { status: 404, body: { error: 'not_found', message: 'ไม่พบหน้าที่เรียก' } };
  };
}
