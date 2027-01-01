// Copies the built engine and the interface into an application folder.
// The engine has no dependency outside Node, so this is all it takes.
// Usage (after `npm run build` at the root): node scripts/bundle-engine.mjs <folder>
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = process.argv[2];
if (!target) throw new Error('usage: node scripts/bundle-engine.mjs <folder>');
if (!existsSync(join(root, 'dist', 'host.js'))) throw new Error('dist/ is missing: run `npm run build` at the root first');

const out = resolve(target);
// Only the parts written here are replaced.
for (const part of ['dist', 'app']) {
  rmSync(join(out, part), { recursive: true, force: true });
  mkdirSync(join(out, part), { recursive: true });
  cpSync(join(root, part), join(out, part), { recursive: true, filter: (file) => !file.endsWith('.d.ts') });
}
for (const file of ['LICENSE', 'NOTICE']) cpSync(join(root, file), join(out, file));
writeFileSync(join(out, 'dist', 'package.json'), `${JSON.stringify({ type: 'module' })}\n`);
