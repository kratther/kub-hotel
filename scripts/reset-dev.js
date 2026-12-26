// Deletes only this project's own data/dev.sqlite.
import { rmSync } from 'node:fs';
for (const s of ['', '-wal', '-shm']) rmSync(new URL(`../data/dev.sqlite${s}`, import.meta.url), { force: true });
console.log('Removed data/dev.sqlite. It is created again with sample data on the next start.');
