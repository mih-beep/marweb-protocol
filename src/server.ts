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
import { handleMcp } from './mcp.js';
import { MAX_SITES, ServiceError, type Service } from './service.js';
import { BadArgument, functionDefinition, parseQuery } from './tools.js';

const MAX_BODY_BYTES = 64 * 1024;
const CSP = "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
const FILES: Record<string, [file: string, type: string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const STATUS: Record<ServiceError['code'], number> = { bad_address: 400, bad_settings: 400, unknown_site: 404, site_limit: 409 };

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message = code,
  ) {
    super(message);
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'too_large');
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

    if (options.private && !hasToken(request)) throw new HttpError(401, 'bad_token');

    if (url.pathname === '/mcp') {
      if (method !== 'POST') return send(response, 405);
      const reply = handleMcp(service, request.headers, await readBody(request));
      return send(response, reply.status, reply.body);
    }

    const path = url.pathname.replace(/^\/marweb\/v1\//, '');
    if (path === url.pathname) throw new HttpError(404, 'not_found');

    if (method === 'GET') {
      if (path === 'search') return send(response, 200, service.search(parseQuery(Object.fromEntries(url.searchParams))));
      if (path === 'sites') return send(response, 200, { sites: service.sites(), max: MAX_SITES });
      if (path === 'asked') {
        // What was asked for is more telling than what is followed: the interface only.
        if (!hasToken(request)) throw new HttpError(401, 'bad_token');
        return send(response, 200, { asked: service.asked() });
      }
      if (path === 'files') {
        // Local paths name the user's account: the interface only.
        if (!hasToken(request)) throw new HttpError(401, 'bad_token');
        return send(response, 200, service.files());
      }
      if (path === 'peers') {
        if (!hasToken(request)) throw new HttpError(401, 'bad_token');
        return send(response, 200, service.peering());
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
    if (!hasToken(request)) throw new HttpError(401, 'bad_token');
    const site = /^sites\/([0-9a-f]{8})(\/refresh|\/stop|\/share|\/unshare)?$/.exec(path);
    if (method === 'DELETE' && site && !site[2]) {
      service.remove(site[1]!);
      return send(response, 204);
    }
    if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) throw new HttpError(415, 'json_only');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse((await readBody(request)) || '{}') as Record<string, unknown>;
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
          : error instanceof ServiceError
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
