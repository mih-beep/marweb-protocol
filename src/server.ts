/**
 * The local HTTP server: the web interface, the REST API and the MCP endpoint,
 * on 127.0.0.1 only. Listening locally is not enough, since any web page open in
 * a browser can reach a local port: the Host and Origin headers are checked, and
 * every change needs the token. Requests are not logged. See docs/TOOL.md, § 8.
 */
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { FriendError } from './friends.js';
import { handleMcp } from './mcp.js';
import { ServiceError, type Service } from './service.js';
import { BadArgument, functionDefinition, parseQuery } from './tools.js';

const MAX_BODY_BYTES = 64 * 1024;
/** A selection of pages to export is a long list of addresses. */
const MAX_SELECTION_BYTES = 2 * 1024 * 1024;
const CSP = "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const STATUS: Record<ServiceError['code'] | FriendError['code'], number> = {
  bad_address: 400, bad_settings: 400, bad_export: 400, unknown_site: 404, site_limit: 409, share_limit: 409, cannot_share: 409,
  bad_identifier: 400, own_identifier: 400, unknown_peer: 404,
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = code,
  ) {
    super(message);
  }
}

async function readBody(request: IncomingMessage, limit = MAX_BODY_BYTES): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(response: ServerResponse, status: number, body?: object): void {
  if (body !== undefined) response.setHeader('content-type', 'application/json; charset=utf-8');
  response.writeHead(status);
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

export function createServer(options: { service: Service; token: string; appDir: string; private?: boolean }): http.Server {
  const { service, appDir } = options;
  const token = Buffer.from(options.token);
  const isToken = (value: string): boolean => {
    const given = Buffer.from(value);
    return given.length === token.length && timingSafeEqual(given, token);
  };
  const hasToken = (request: IncomingMessage): boolean =>
    isToken(String(request.headers['x-marweb-token'] ?? '')) ||
    isToken(/^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1] ?? '');

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { port } = server.address() as AddressInfo;
    const local = [`127.0.0.1:${port}`, `localhost:${port}`];
    // A name that was made to point here ("DNS rebinding") does not pass.
    if (!local.includes(request.headers.host ?? '')) throw new HttpError(421, 'bad_host');
    const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
    const method = request.method ?? 'GET';
    const origin = request.headers.origin;
    const foreign = origin !== undefined && !local.some((host) => origin === `http://${host}`);
    const api = url.pathname === '/mcp' || url.pathname.startsWith('/marweb/v1/');

    if (foreign) {
      // Another origin only reaches the API, only if the user allowed it, and never to change anything.
      if (!api || !service.settings().origins.includes(origin)) throw new HttpError(403, 'bad_origin');
      if (url.pathname !== '/mcp' && method !== 'GET' && method !== 'OPTIONS') throw new HttpError(403, 'bad_origin');
      response.setHeader('access-control-allow-origin', origin);
      response.setHeader('vary', 'Origin');
    }
    if (method === 'OPTIONS') {
      response.setHeader('access-control-allow-methods', 'GET, POST');
      response.setHeader('access-control-allow-headers', 'content-type, accept, authorization, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id');
      return send(response, 204);
    }

    const file = FILES[url.pathname];
    if (file && method === 'GET') {
      let content: string | Buffer = readFileSync(join(appDir, file[0]));
      if (file[0] === 'index.html') {
        // The page carries the token: in private mode only who already has it gets the page.
        if (options.private && !isToken(url.searchParams.get('k') ?? '')) throw new HttpError(401, 'bad_token');
        // The interface receives the token with its page: the user never sees it.
        content = content.toString('utf8').replace('{{TOKEN}}', options.token).replace('{{PRIVATE}}', options.private ? '1' : '');
      }
      response.setHeader('content-type', file[1]);
      response.setHeader('content-security-policy', CSP);
      response.writeHead(200);
      response.end(content);
      return;
    }

    // A download is a plain navigation, which carries no header: the ticket, good once, is the proof.
    const ticket = /^\/marweb\/v1\/download\/([0-9a-f]{48})$/.exec(url.pathname)?.[1];
    if (ticket && method === 'GET') {
      const file = service.download(ticket);
      if (!file) throw new HttpError(404, 'not_found');
      response.setHeader('content-type', file.type);
      response.setHeader('content-disposition', `attachment; filename="${file.name.replace(/[^A-Za-z0-9._-]/g, '_')}"`);
      response.writeHead(200);
      response.end(file.bytes);
      return;
    }

    if (options.private && !hasToken(request)) throw new HttpError(401, 'bad_token');

    if (url.pathname === '/mcp') {
      if (method !== 'POST') return send(response, 405);
      const reply = handleMcp(service, request.headers, await readBody(request));
      return send(response, reply.status, reply.body);
    }

    const path = url.pathname.replace(/^\/marweb\/v1\//, '');
    if (path === url.pathname) throw new HttpError(404, 'not_found');

    // The rest of what is read says something about the user or this machine: the interface only.
    const mine = (): void => {
      if (!hasToken(request)) throw new HttpError(401, 'bad_token');
    };

    if (method === 'GET') {
      const pagesOfSite = /^sites\/([0-9a-f]{8})\/pages$/.exec(path)?.[1];
      if (pagesOfSite) {
        mine();
        return send(response, 200, { pages: service.pages(pagesOfSite) });
      }
      if (path === 'search') return send(response, 200, service.search(parseQuery(Object.fromEntries(url.searchParams))));
      if (path === 'sites') return send(response, 200, { sites: service.sites(), max: service.limits().sites });
      if (path === 'asked') {
        // What was asked for is more telling than what is followed.
        mine();
        return send(response, 200, { asked: service.asked() });
      }
      if (path === 'files') {
        // Local paths name the user's account.
        mine();
        return send(response, 200, service.files());
      }
      if (path === 'peers') {
        mine();
        return send(response, 200, service.peering());
      }
      if (path === 'usage') {
        mine();
        return send(response, 200, service.usage());
      }
      if (path === 'blocked') {
        mine();
        return send(response, 200, { blocked: service.blocked() });
      }
      if (path === 'trusted') {
        mine();
        return send(response, 200, await service.trusted());
      }
      if (path === 'settings') return send(response, 200, service.settings());
      if (path === 'tool') return send(response, 200, functionDefinition);
      if (path === 'page') {
        const page = service.page(url.searchParams.get('hash') ?? '');
        if (!page) throw new HttpError(404, 'not_found');
        return send(response, 200, page);
      }
      throw new HttpError(404, 'not_found');
    }

    // Everything below changes something.
    mine();
    const site = /^sites\/([0-9a-f]{8})(\/refresh|\/stop|\/share|\/unshare|\/export)?$/.exec(path);
    const peer = /^trusted\/([0-9a-f]{16})(\/accept|\/refuse|\/revoke|\/follow)?$/.exec(path);
    const entry = /^blocked\/([A-Za-z0-9.%_-]{1,300})$/.exec(path);
    // The register is keyed by host name, as the address bar writes it.
    const blockedHost = (): string => {
      try {
        return decodeURIComponent(entry![1]!);
      } catch {
        throw new HttpError(404, 'not_found');
      }
    };
    if (method === 'DELETE') {
      if (site && !site[2]) service.remove(site[1]!);
      else if (peer && !peer[2]) service.answer(peer[1]!, 'forget');
      else if (entry && path !== 'blocked/export') service.unblock(blockedHost());
      else throw new HttpError(404, 'not_found');
      return send(response, 204);
    }
    if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) throw new HttpError(415, 'json_only');
    let body: Record<string, unknown>;
    try {
      const limit = site?.[2] === '/export' ? MAX_SELECTION_BYTES : MAX_BODY_BYTES;
      body = JSON.parse((await readBody(request, limit)) || '{}') as Record<string, unknown>;
      if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('not an object');
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, 'bad_json');
    }
    if (method === 'POST' && path === 'sites') {
      return send(response, 201, service.add(String(body.url ?? ''), body.share === true));
    }
    if (method === 'POST' && (site?.[2] === '/share' || site?.[2] === '/unshare')) {
      await service.share(site[1]!, site[2] === '/share');
      return send(response, 204);
    }
    if (method === 'POST' && site?.[2] === '/refresh') {
      service.refresh(site[1]!);
      return send(response, 204);
    }
    if (method === 'POST' && site?.[2] === '/stop') {
      service.stop(site[1]!);
      return send(response, 204);
    }
    if (method === 'PATCH' && path === 'settings') return send(response, 200, service.updateSettings(body));
    if (method === 'PATCH' && site && !site[2]) {
      service.setRhythm(site[1]!, body.every);
      return send(response, 204);
    }
    const prepared = (file: { ticket: string; name: string }): void =>
      send(response, 201, { download: `/marweb/v1/download/${file.ticket}`, name: file.name });
    if (method === 'POST' && site?.[2] === '/export') return prepared(service.export(site[1]!, body.format, body.urls));
    if (method === 'POST' && path === 'blocked/export') return prepared(service.exportBlocked());
    if (method === 'PATCH' && entry) {
      if (typeof body.declaredFree !== 'boolean') throw new HttpError(400, 'bad_argument', 'declaredFree: true or false');
      service.declareFree(blockedHost(), body.declaredFree);
      return send(response, 204);
    }
    if (method === 'POST' && path === 'trusted/sync') {
      await service.meetPeers();
      return send(response, 204);
    }
    if (method === 'POST' && path === 'trusted') {
      await service.invite(String(body.identifier ?? ''), String(body.label ?? ''));
      return send(response, 204);
    }
    if (method === 'POST' && peer?.[2] === '/follow') {
      service.followFromPeer(peer[1]!, String(body.url ?? ''));
      return send(response, 204);
    }
    if (method === 'POST' && peer?.[2]) {
      service.answer(peer[1]!, peer[2].slice(1) as 'accept' | 'refuse' | 'revoke');
      return send(response, 204);
    }
    if (method === 'PATCH' && peer && !peer[2]) {
      service.updatePeer(peer[1]!, body);
      return send(response, 204);
    }
    throw new HttpError(404, 'not_found');
  }

  const server = http.createServer((request, response) => {
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('referrer-policy', 'no-referrer');
    response.setHeader('cache-control', 'no-store');
    route(request, response).catch((error: unknown) => {
      const [status, code, message] =
        error instanceof HttpError
          ? [error.status, error.code, error.message]
          : error instanceof ServiceError || error instanceof FriendError
            ? [STATUS[error.code], error.code, error.message]
            : error instanceof BadArgument
              ? [400, 'bad_argument', error.message]
              : [500, 'internal', 'internal error'];
      if (status === 500) console.error(error);
      if (response.headersSent) response.end();
      else send(response, status, { error: { code, message } });
    });
  });
  return server;
}
