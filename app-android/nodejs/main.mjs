// Runs in the Node.js embedded by @capawesome/capacitor-nodejs: the same server
// as `npm run app`, in private mode since other applications can reach 127.0.0.1.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLocal } from './engine/dist/host.js';

const { app, channel } = createRequire(import.meta.url)('bridge');

try {
  const host = await startLocal({
    dir: join(app.datadir(), 'marweb'),
    appDir: fileURLToPath(new URL('./engine/app/', import.meta.url)),
    anyPort: true,
    private: true,
  });
  channel.on('where', () => channel.post('url', host.url));
  channel.post('url', host.url);
} catch (error) {
  channel.post('failed', error.message);
}
