// Static preview: public/ + the same src/core, with SQLite compiled to JavaScript in place of the Node server.
// Files are copied over the previous build; nothing is deleted.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const at = (p) => new URL(p, new URL('../', import.meta.url));
const out = 'dist/preview/';
mkdirSync(at(`${out}core-src/platform/`), { recursive: true });
cpSync(at('public/'), at(out), { recursive: true });
for (const d of ['core', 'adapters']) cpSync(at(`src/${d}/`), at(`${out}core-src/${d}/`), { recursive: true });
cpSync(at('src/platform/browser.js'), at(`${out}core-src/platform/browser.js`));
cpSync(at('scripts/preview-boot.js'), at(`${out}js/preview-boot.js`));
const page = readFileSync(at('public/index.html'), 'utf8').replace(
  '<script type="module" src="js/main.js"></script>',
  '<script>window.KUB_PREVIEW = true</script>\n<script src="vendor/sql-asm.js"></script>\n<script type="module" src="js/preview-boot.js"></script>');
if (!page.includes('KUB_PREVIEW')) throw new Error('index.html changed: preview script was not inserted');
writeFileSync(at(`${out}index.html`), page);
console.log('dist/preview ready');
