/**
 * The door peers knock on. It is the only part of MARWEB that listens beyond
 * this machine, and only while a site is shared or invitations are on. It
 * exchanges announcements, serves a shared copy to a peer that shares the same
 * site, takes sealed messages from invited peers, and writes no log of who
 * asked what (docs/ANONYMITY.md, docs/PEERING.md).
 */
import { readFileSync } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { PRIVATE_PATH, type Friends } from './friends.js';
import { ANNOUNCEMENT_HEADER, PEER_PATH, type Swarm } from './swarm.js';

const BODY_BYTES = 512 * 1024;
const PER_MINUTE = 300;
const COPIES_AT_ONCE = 3;
const SITE = new RegExp(`^${PEER_PATH}/sites/([0-9a-f]{64})/(index|page|copy)$`);

/** An IP address as written in front of a port. */
const hostOf = (ip: string): string => {
  const plain = ip.replace(/^::ffff:/, '');
  return plain.includes(':') ? `[${plain}]` : plain;
};

function send(response: ServerResponse, status: number, body?: object): void {
  if (body) response.setHeader('content-type', 'application/json');
  response.writeHead(status);
  response.end(body ? JSON.stringify(body) : undefined);
}

async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createPeerServer(
  swarm: Swarm,
  options: { friends?: Friends; public?: () => boolean } = {},
): http.Server {
  const calls = new Map<string, number>();
  let minute = 0;
  let copies = 0;

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const from = request.socket.remoteAddress ?? '';
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) {
      minute = now;
      calls.clear();
    }
    calls.set(from, (calls.get(from) ?? 0) + 1);
    if (calls.get(from)! > PER_MINUTE) return send(response, 429);

    const url = new URL(request.url ?? '/', 'http://peer');
    if (url.pathname === PRIVATE_PATH) {
      if (request.method !== 'POST') return send(response, 405);
      const body = await readBody(request);
      if (body === null) return send(response, 413);
      let envelope: unknown;
      try {
        envelope = JSON.parse(body);
      } catch {
        return send(response, 400);
      }
      const answer = await options.friends?.receive(envelope, hostOf(from));
      // A message that is not for this machine is answered as if nothing were here.
      if (!answer) return send(response, 404);
      response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': answer.length });
      response.end(answer);
      return;
    }
    // Open only for invitations: the public network sees nothing.
    if (options.public && !options.public()) return send(response, 404);
    if (url.pathname === `${PEER_PATH}/gossip`) {
      if (request.method !== 'POST') return send(response, 405);
      const body = await readBody(request);
      if (body === null) return send(response, 413);
      swarm.reachedAt(hostOf(request.socket.localAddress ?? ''));
      try {
        swarm.receive((JSON.parse(body) as { announcements?: unknown }).announcements);
      } catch {
        return send(response, 400);
      }
      return send(response, 200, { announcements: swarm.reply(), seenAs: hostOf(from) });
    }

    const [, siteId, what] = SITE.exec(url.pathname) ?? [];
    if (!siteId || request.method !== 'GET') return send(response, 404);
    const asked = swarm.serve(siteId, String(request.headers[ANNOUNCEMENT_HEADER] ?? ''));
    if (typeof asked === 'number') return send(response, asked);

    if (what === 'index') {
      const { manifest, history } = await asked.holder().index();
      return send(response, 200, {
        manifest: Buffer.from(manifest).toString('base64'),
        history: Buffer.from(history).toString('base64'),
      });
    }
    if (what === 'page') {
      const page = await asked.holder().page(url.searchParams.get('url') ?? '');
      if (!page) return send(response, 404);
      return send(response, 200, { page: Buffer.from(page.bytes).toString('base64'), proof: page.proof });
    }
    if (copies >= COPIES_AT_ONCE) return send(response, 503);
    copies++;
    response.once('close', () => copies--);
    // Read in one go: the file may be replaced by a new reading while it is being sent.
    const bytes = readFileSync(asked.file);
    response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length });
    response.end(bytes);
  }

  const server = http.createServer((request, response) => {
    route(request, response).catch(() => {
      if (response.headersSent) response.destroy();
      else send(response, 500);
    });
  });
  server.maxConnections = 64;
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  server.setTimeout(60_000);
  return server;
}
