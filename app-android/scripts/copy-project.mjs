// Puts the Node project next to the bundled engine, where the plugin reads it.
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../nodejs/', import.meta.url));
cpSync(from, fileURLToPath(new URL('../www/nodejs/', import.meta.url)), { recursive: true });
