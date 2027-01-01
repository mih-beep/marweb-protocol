// Runs in Electron's utility process: the same server as `npm run app`.
import { fileURLToPath } from 'node:url';
import { startLocal } from './engine/dist/host.js';

try {
  const host = await startLocal({
    dir: process.env.MARWEB_HOME,
    appDir: fileURLToPath(new URL('./engine/app/', import.meta.url)),
    // The usual port if it is free: local AI applications are set up with it.
    anyPort: true,
  });
  process.parentPort.on('message', () => void host.close().then(() => process.exit(0)));
  process.parentPort.postMessage({ url: host.url });
} catch (error) {
  process.parentPort.postMessage({ error: error.message });
}
