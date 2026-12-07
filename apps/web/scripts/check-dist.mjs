import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const DEV_ONLY = /Simulated receiver|ignores writes|96 c3 12 01 10 10 00 01 8d|simulatedHid/;
const dir = process.argv[2] ?? 'dist';

const entries = await readdir(dir, { recursive: true, withFileTypes: true });
const hits = [];
for (const entry of entries) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  if (DEV_ONLY.test(await readFile(path, 'utf8'))) hits.push(path);
}
if (hits.length) {
  console.error(`Development-only code reached the build:\n${hits.join('\n')}`);
  process.exit(1);
}
