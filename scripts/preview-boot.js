// Boots the real application core inside the page, on an in-memory database with sample data.
import { openSqlJs, browserCrypto } from '../core-src/platform/browser.js';
import { openSchema } from '../core-src/core/schema.js';
import { createApp } from '../core-src/core/app.js';
import { seed } from '../core-src/core/seed.js';
import { DemoPayment } from '../core-src/adapters/payment.js';
import { DisabledEnterprise } from '../core-src/adapters/enterprise.js';
import { setTransport } from './api.js';
import { start } from './main.js';

const db = openSqlJs(await window.initSqlJs());
const ctx = {
  db, now: () => Date.now(), crypto: browserCrypto, demo: true, preview: true, setupCode: 'DEMO-SETUP',
  payment: new DemoPayment(), enterprise: new DisabledEnterprise(), log: (e) => console.error(e),
};
openSchema(db);
seed(ctx);
const app = createApp(ctx);
const cookies = {}; // stands in for the browser's HttpOnly cookie jar
const copy = (x) => JSON.parse(JSON.stringify(x));
setTransport(async (method, url, body) => {
  const [path, qs] = url.split('?');
  const r = await app({ site: 'both', method, path, query: Object.fromEntries(new URLSearchParams(qs)), body: body ? copy(body) : {}, cookies, ip: 'preview' });
  if (r.cookie?.value) cookies[r.cookie.name] = r.cookie.value;
  else if (r.cookie) delete cookies[r.cookie.name];
  return { status: r.status, body: copy(r.body) };
});
await start();
