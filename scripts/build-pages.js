// Builds the two Cloudflare Pages sites into online/<site>/dist. Each gets only its own page and scripts.
import { copyFileSync, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
const at = (p) => new URL(p, new URL('../', import.meta.url));
const SITES = { booking: ['index.html', 'guest.js'], management: ['management.html', 'hotel.js'] };
const wanted = process.argv[2] ? [process.argv[2]] : Object.keys(SITES);
for (const site of wanted) {
  if (!SITES[site]) throw new Error(`unknown site: ${site}`);
  const [html, script] = SITES[site]; const out = `online/${site}/dist/`;
  rmSync(at(out), { recursive: true, force: true }); mkdirSync(at(`${out}js/`), { recursive: true }); mkdirSync(at(`${out}vendor/`));
  copyFileSync(at(`public/${html}`), at(`${out}index.html`)); copyFileSync(at('public/app.css'), at(`${out}app.css`));
  for (const d of ['assets', 'fonts']) cpSync(at(`public/${d}/`), at(`${out}${d}/`), { recursive: true });
  for (const f of ['api.js', 'ui.js', 'main.js', 'login.js', script]) copyFileSync(at(`public/js/${f}`), at(`${out}js/${f}`));
  for (const f of ['jsQR.js', 'qrcode.js', 'LICENSES.txt']) copyFileSync(at(`public/vendor/${f}`), at(`${out}vendor/${f}`));
  copyFileSync(at('online/site.js'), at(`${out}_worker.js`));
  // Everything goes through _worker.js except plain files, which hold no data. 404.html stops Pages from answering unknown files with the app page.
  writeFileSync(at(`${out}_routes.json`), JSON.stringify({ version: 1, include: ['/*'], exclude: ['/app.css', '/assets/*', '/fonts/*', '/js/*', '/vendor/*'] }));
  writeFileSync(at(`${out}404.html`), '<!DOCTYPE html><meta charset="utf-8"><title>Not found</title>Not found');
  writeFileSync(at(`${out}_headers`), '/*\n  X-Content-Type-Options: nosniff\n  X-Robots-Tag: noindex, nofollow\n  X-Frame-Options: DENY\n  Referrer-Policy: same-origin\n');
  console.log(`online/${site}/dist ready`);
}
