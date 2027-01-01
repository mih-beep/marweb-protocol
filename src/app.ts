/** `npm run app`: the local interface, the API and the daily refresh. */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_PORT, startLocal } from './host.js';
import { dataDir } from './store.js';

const french = /^fr/i.test(process.env['LC_ALL'] || process.env['LANG'] || Intl.DateTimeFormat().resolvedOptions().locale);
const t = (fr: string, en: string): string => (french ? fr : en);

function openBrowser(url: string): void {
  const [command, args]: [string, string[]] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  child.on('error', () => {}); // the address is printed anyway
  child.unref();
}

const { values } = parseArgs({
  options: { port: { type: 'string' }, 'peer-port': { type: 'string' }, 'no-open': { type: 'boolean' } },
});
const port = Number(values.port ?? DEFAULT_PORT);

const host = await startLocal({
  dir: dataDir(),
  appDir: fileURLToPath(new URL('../app/', import.meta.url)),
  port,
  peerPort: values['peer-port'] === undefined ? undefined : Number(values['peer-port']),
}).catch((error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? t(`Le port ${port} est pris : MARWEB tourne peut-être déjà. Sinon : npm run app -- --port 6280`, `Port ${port} is taken: MARWEB may already be running. Otherwise: npm run app -- --port 6280`)
      : error.message,
  );
  process.exit(1);
});

console.log(t(`MARWEB : ${host.url}  (Ctrl-C pour arrêter)`, `MARWEB: ${host.url}  (Ctrl-C to stop)`));
if (!values['no-open']) openBrowser(host.url);

const stop = (): void => {
  void host.close().then(() => process.exit(0));
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
