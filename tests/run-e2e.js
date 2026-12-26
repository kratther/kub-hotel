// Independent browser suites, each with its own server, port and temporary database, run side by side.
import { spawn } from 'node:child_process';
import './../scripts/build-preview.js';
const run = (file, part) => new Promise((ok) => {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', file], { env: { ...process.env, ...(part && { E2E_PART: part }) } });
  let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('exit', (code) => { console.log(`--- ${part ?? 'preview'}\n${out.trim()}`); ok(code); });
});
const codes = await Promise.all([run('tests/e2e.js', 'flow'), run('tests/e2e.js', 'extra'), run('tests/e2e.js', 'sizes'), run('tests/preview.js')]);
process.exit(codes.some(Boolean) ? 1 : 0);
