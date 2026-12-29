/** A fake website on 127.0.0.1, reached under the name news.test. */
import http, { type OutgoingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CrawlOptions } from '../src/index.js';

export type Route = { status?: number; type?: string; headers?: OutgoingHttpHeaders; body?: string | Buffer };

export interface Site {
  origin: string;
  /** Paths requested, in order. */
  hits: string[];
  routes: Map<string, Route>;
  options: CrawlOptions;
  close(): Promise<void>;
}

export const html = (body: string, head = ''): Route => ({
  type: 'text/html; charset=utf-8',
  body: `<!doctype html><html lang="fr"><head>${head}</head><body>${body}</body></html>`,
});

export async function startSite(routes: (origin: string) => Record<string, Route>): Promise<Site> {
  const hits: string[] = [];
  const table = new Map<string, Route>();
  const server = http.createServer((request, response) => {
    hits.push(request.url!);
    const route = table.get(request.url!) ?? { status: 404, type: 'text/html', body: '<p>not found</p>' };
    response.writeHead(route.status ?? 200, { 'content-type': route.type ?? 'text/plain', ...route.headers });
    response.end(route.body ?? '');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://news.test:${(server.address() as AddressInfo).port}`;
  for (const [path, route] of Object.entries(routes(origin))) table.set(path, route);
  return {
    origin,
    hits,
    routes: table,
    options: {
      network: { minDelayMs: 0, retryDelayMs: 1, resolve: async () => ['127.0.0.1'], allowAddress: () => true },
    },
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}

export const urlset = (origin: string, entries: [path: string, lastmod?: string][]): Route => ({
  type: 'application/xml',
  body: `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries
    .map(([path, lastmod]) => `<url><loc>${origin}${path}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`)
    .join('')}</urlset>`,
});
