/** `npm run app`: the local interface, the API and the daily refresh. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from './server.js';
import { PEER_PORT, Service } from './service.js';
import { dataDir } from './store.js';

export const DEFAULT_PORT = 6279;

const french = /^fr/i.test(process.env['LC_ALL'] || process.env['LANG'] || Intl.DateTimeFormat().resolvedOptions().locale);
const t = (fr: string, en: string): string => (french ? fr : en);

function readToken(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'token');
  try {
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return readFileSync(file, 'utf8').trim();
}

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
const dir = dataDir();
// The second port is opened only when a site is shared.
const service = new Service({ dir, peer: { port: Number(values['peer-port'] ?? PEER_PORT) } });
const server = createServer({ service, token: readToken(dir), appDir: fileURLToPath(new URL('../app/', import.meta.url)) });

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? t(`Le port ${port} est pris : MARWEB tourne peut-être déjà. Sinon : npm run app -- --port 6280`, `Port ${port} is taken: MARWEB may already be running. Otherwise: npm run app -- --port 6280`)
      : error.message,
  );
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  // Only one instance may crawl: the port is taken first.
  service.start();
  const url = `http://127.0.0.1:${port}/`;
  console.log(t(`MARWEB : ${url}  (Ctrl-C pour arrêter)`, `MARWEB: ${url}  (Ctrl-C to stop)`));
  if (!values['no-open']) openBrowser(url);
});

const stop = (): void => {
  server.close();
  server.closeAllConnections();
  void service.close().then(() => process.exit(0));
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
