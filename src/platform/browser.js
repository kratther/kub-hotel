// Used only by the static preview. Same interface as node.js, but it runs in the visitor's own page,
// so it demonstrates behaviour and is NOT a security boundary. The Node server is.
export function openSqlJs(SQL) {
  const raw = new SQL.Database();
  raw.run('PRAGMA foreign_keys=ON');
  const cache = new Map();
  const st = (q) => { let s = cache.get(q); if (!s) cache.set(q, s = raw.prepare(q)); return s; };
  const all = (q, ...p) => {
    const s = st(q); const out = [];
    try { s.bind(p); while (s.step()) out.push(s.getAsObject()); } finally { s.reset(); }
    return out;
  };
  return {
    all,
    get: (q, ...p) => all(q, ...p)[0],
    run(q, ...p) { const s = st(q); try { s.run(p); } finally { s.reset(); } return raw.getRowsModified(); },
    exec: (q) => { raw.exec(q); },
    tx(fn) {
      raw.run('BEGIN');
      try { const r = fn(); raw.run('COMMIT'); return r; } catch (e) { raw.run('ROLLBACK'); throw e; }
    },
  };
}

// Synchronous SHA-256 (the core is synchronous; WebCrypto is not).
const K = [];
for (let n = 2; K.length < 64; n++) {
  let prime = true;
  for (let i = 2; i * i <= n; i++) if (n % i === 0) { prime = false; break; }
  if (prime) K.push((((n ** (1 / 3)) % 1) * 2 ** 32) | 0);
}
const rot = (x, n) => (x >>> n) | (x << (32 - n));
export function sha256(text) {
  const b = new TextEncoder().encode(text);
  const len = (((b.length + 8) >> 6) + 1) * 64;
  const m = new Uint8Array(len); m.set(b); m[b.length] = 128;
  const dv = new DataView(m.buffer); dv.setUint32(len - 4, b.length * 8);
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Int32Array(64);
  for (let o = 0; o < len; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getInt32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      w[i] = (w[i - 16] + (rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + w[i - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10))) | 0;
    }
    let [a, b2, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b2) ^ (a & c) ^ (b2 & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b2; b2 = a; a = (t1 + t2) | 0;
    }
    [a, b2, c, d, e, f, g, h].forEach((x, i) => { H[i] = (H[i] + x) | 0; });
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
const stretch = (pw, salt) => { let h = salt + pw; for (let i = 0; i < 500; i++) h = sha256(h); return h; };
const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
export const browserCrypto = {
  bytes, sha256,
  hashPassword(pw) { const s = sha256(String(bytes(16))); return `demo$${s}$${stretch(pw, s)}`; },
  verifyPassword(pw, x) { const [, s, h] = x.split('$'); return stretch(pw, s) === h; },
};
