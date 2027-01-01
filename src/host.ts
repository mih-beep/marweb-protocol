/**
 * Starts the local interface, the API and the daily refresh on 127.0.0.1.
 * One way of starting for `npm run app`, the desktop application and the
 * Android application: they differ in where the data lives and who opens the page.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createServer } from './server.js';
import { PEER_PORT, Service, type ServiceOptions } from './service.js';

export const DEFAULT_PORT = 6279;

export interface HostOptions {
  /** Where the copies, the keys and the settings live. */
  dir: string;
  /** The files of the interface. */
  appDir: string;
  port?: number;
  /** Take a free port when `port` is taken, instead of failing. */
  anyPort?: boolean;
  peerPort?: number;
  /**
   * For a device where other programs can reach 127.0.0.1 and must not read
   * anything: the page, the API and MCP all need the token.
   */
  private?: boolean;
  network?: ServiceOptions['network'];
}

export interface Host {
  /** The address to open. In private mode it carries the token. */
  url: string;
  port: number;
  close(): Promise<void>;
}

/** The secret that lets the interface change things, made once per data folder. */
export function readToken(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'token');
  try {
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return readFileSync(file, 'utf8').trim();
}

export async function startLocal(options: HostOptions): Promise<Host> {
  const token = readToken(options.dir);
  // The second port is opened only when a site is shared.
  const service = new Service({ dir: options.dir, network: options.network, peer: { port: options.peerPort ?? PEER_PORT } });
  const server = createServer({ service, token, appDir: options.appDir, private: options.private });
  const listen = (port: number): Promise<void> =>
    new Promise((done, fail) => {
      server.once('error', fail);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', fail);
        done();
      });
    });
  try {
    await listen(options.port ?? DEFAULT_PORT);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || !options.anyPort) throw error;
    await listen(0);
  }
  // Only one instance may crawl a folder: the port is taken first.
  service.start();
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/${options.private ? `?k=${token}` : ''}`,
    port,
    async close() {
      server.close();
      server.closeAllConnections();
      await service.close();
    },
  };
}
