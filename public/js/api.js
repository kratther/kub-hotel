// All traffic goes through one function. The preview build swaps the transport; the screens do not change.
let transport = async (method, path, body) => {
  const res = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
};
export const setTransport = (t) => { transport = t; };
export class ApiError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
async function call(method, path, body) {
  let r;
  try { r = await transport(method, path, body); } catch { throw new ApiError(0, 'offline', 'เชื่อมต่อระบบไม่ได้ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่'); }
  if (r.status >= 400) throw new ApiError(r.status, r.body.error, r.body.message);
  return r.body;
}
export const get = (p, q) => call('GET', p + (q ? '?' + new URLSearchParams(q) : ''));
export const post = (p, b = {}) => call('POST', p, b);
