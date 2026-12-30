import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createServer, SearchIndex, Service } from '../src/index.js';
import { html, startSite, urlset, type Route, type Site } from './site.js';

const TOKEN = 'a'.repeat(64);
const article = (title: string, body: string): Route =>
  html(`<article><h1>${title}</h1><p>${body}</p></article>`, `<meta property="article:published_time" content="2026-12-28T10:00:00Z">`);

let site: Site;
let dir: string;
let service: Service;
let server: http.Server;
let port: number;

before(async () => {
  site = await startSite((origin) => ({
    '/sitemap.xml': urlset(origin, [['/retraites', '2026-12-28'], ['/meteo', '2026-12-27']]),
    '/retraites': article('La réforme des retraites', 'Les députés examinent la réforme des retraites cette semaine.'),
    '/meteo': article('Météo', 'Des élections locales et de la pluie sur la côte.'),
  }));
  dir = mkdtempSync(join(tmpdir(), 'marweb-server-'));
  service = new Service({ dir, network: site.options.network });
  service.start();
  server = createServer({ service, token: TOKEN, appDir: fileURLToPath(new URL('../app/', import.meta.url)) });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await service.close();
  await site.close();
  rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  json: any;
}

/** node:http, so that Host and Origin can be anything. */
const call = (method: string, path: string, options: { headers?: Record<string, string>; body?: unknown } = {}): Promise<Answer> =>
  new Promise((done, fail) => {
    const request = http.request({ host: '127.0.0.1', port, method, path, headers: options.headers }, (response) => {
      let text = '';
      response.on('data', (chunk) => (text += chunk));
      response.on('end', () =>
        done({
          status: response.statusCode!,
          headers: response.headers,
          text,
          json: /json/.test(response.headers['content-type'] ?? '') ? JSON.parse(text) : null,
        }),
      );
    });
    request.on('error', fail);
    request.end(options.body === undefined ? undefined : typeof options.body === 'string' ? options.body : JSON.stringify(options.body));
  });

const write = { 'x-marweb-token': TOKEN, 'content-type': 'application/json' };

test('what was asked for and not followed is for the interface only', async () => {
  await call('GET', '/marweb/v1/search?q=budget&site=ailleurs.test');
  assert.equal((await call('GET', '/marweb/v1/asked')).status, 401);
  const listed = await call('GET', '/marweb/v1/asked', { headers: { 'x-marweb-token': TOKEN } });
  assert.deepEqual(listed.json.asked, [{ site: 'ailleurs.test', times: 1 }]);
});

test('adding a site reads it, and it can be searched', async () => {
  const added = await call('POST', '/marweb/v1/sites', { headers: write, body: { url: site.origin } });
  assert.equal(added.status, 201);
  assert.equal(added.json.status, 'queued');
  await service.idle();
  const [listed] = (await call('GET', '/marweb/v1/sites')).json.sites;
  assert.equal(listed.status, 'ready');
  assert.equal(listed.pages, 2);

  const found = (await call('GET', '/marweb/v1/search?q=retraite')).json;
  assert.equal(found.found, true);
  assert.equal(found.sources[0].url, `${site.origin}/retraites`);
  assert.equal(found.sources[0].dateKind, 'published');
  assert.match(found.sources[0].signedBy, /^[0-9a-f]{64}$/);
  assert.match(found.sources[0].passage, /députés/);
  assert.equal((await call('GET', '/marweb/v1/search?q=election')).json.sources[0].title, 'Météo');
  const whole = await call('GET', `/marweb/v1/page?hash=${found.sources[0].hash}`);
  assert.equal(whole.json.title, 'La réforme des retraites');

  assert.equal((await call('GET', '/marweb/v1/search?q=volcan')).json.reason, 'no_match');
  assert.equal((await call('GET', '/marweb/v1/search?q=retraite&site=absent.test')).json.reason, 'site_not_followed');
  assert.equal((await call('GET', '/marweb/v1/search?sort=date&site=news.test')).json.sources.length, 2);
  assert.equal((await call('GET', '/marweb/v1/search')).status, 400);
  assert.equal((await call('GET', '/marweb/v1/search?q=%22%29+OR+*&limit=20')).status, 200, 'a query is words, not FTS syntax');
});

test('another name, another origin or no token is turned away', async () => {
  assert.equal((await call('GET', '/marweb/v1/sites', { headers: { host: `attacker.test:${port}` } })).status, 421);
  const evil = { origin: 'https://attacker.test' };
  assert.equal((await call('GET', '/marweb/v1/sites', { headers: evil })).status, 403);
  assert.equal((await call('GET', '/', { headers: evil })).status, 403);
  assert.equal((await call('POST', '/mcp', { headers: evil, body: {} })).status, 403);
  assert.equal((await call('POST', '/marweb/v1/sites', { headers: { 'content-type': 'application/json' }, body: {} })).status, 401);
  assert.equal((await call('POST', '/marweb/v1/sites', { headers: { 'x-marweb-token': TOKEN, 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await call('POST', '/marweb/v1/sites', { headers: write, body: 'x'.repeat(70_000) })).status, 413);
  const page = await call('GET', '/');
  assert.ok(page.text.includes(TOKEN));
  assert.match(String(page.headers['content-security-policy']), /default-src 'self'/);
  assert.equal((await call('GET', '/../package.json')).status, 404);
});

test('an allowed application may search from the browser, never change anything', async () => {
  const origin = 'http://127.0.0.1:8080';
  assert.equal((await call('PATCH', '/marweb/v1/settings', { headers: write, body: { origins: ['*'] } })).status, 400);
  assert.equal((await call('PATCH', '/marweb/v1/settings', { headers: write, body: { origins: [origin] } })).status, 200);
  const read = await call('GET', '/marweb/v1/search?q=pluie', { headers: { origin } });
  assert.equal(read.headers['access-control-allow-origin'], origin);
  assert.equal((await call('OPTIONS', '/mcp', { headers: { origin } })).status, 204);
  assert.equal((await call('POST', '/marweb/v1/sites', { headers: { ...write, origin }, body: { url: 'x.test' } })).status, 403);
  assert.equal((await call('GET', '/', { headers: { origin } })).status, 403, 'the page holds the token');
});

const rpc = (method: string, params: object = {}, headers: Record<string, string> = {}, id: number | null = 1) =>
  call('POST', '/mcp', {
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: { jsonrpc: '2.0', method, params, ...(id === null ? {} : { id }) },
  });

test('MCP with the initialize handshake', async () => {
  const hello = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'c', version: '1' } });
  assert.equal(hello.json.result.protocolVersion, '2025-06-18');
  assert.equal((await rpc('notifications/initialized', {}, {}, null)).status, 202);
  const later = { 'mcp-protocol-version': '2025-06-18' };
  const tools = (await rpc('tools/list', {}, later)).json.result.tools;
  assert.deepEqual(tools.map((t: { name: string }) => t.name), ['marweb_search', 'marweb_read', 'marweb_sites']);
  const searched = (await rpc('tools/call', { name: 'marweb_search', arguments: { q: 'retraites' } }, later)).json.result;
  assert.equal(searched.isError, false);
  assert.equal(searched.structuredContent.found, true);
  assert.equal(JSON.parse(searched.content[0].text).found, true);
  assert.equal((await rpc('tools/call', { name: 'marweb_search', arguments: {} }, later)).json.result.isError, true);
  assert.equal((await rpc('tools/call', { name: 'nope' }, later)).json.error.code, -32602);
  assert.equal((await call('GET', '/mcp')).status, 405);
});

test('MCP, stateless revision 2026-07-28', async () => {
  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  const headers = (method: string, extra = {}) => ({ 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...extra });
  const discovered = (await rpc('server/discover', { _meta }, headers('server/discover'))).json.result;
  assert.equal(discovered.resultType, 'complete');
  assert.ok(discovered.supportedVersions.includes('2026-07-28'));
  const listed = (await rpc('tools/list', { _meta }, headers('tools/list'))).json.result;
  assert.equal(listed.cacheScope, 'private');
  assert.equal(typeof listed.ttlMs, 'number');
  const params = { name: 'marweb_sites', arguments: {}, _meta };
  const ran = await rpc('tools/call', params, headers('tools/call', { 'mcp-name': 'marweb_sites' }));
  assert.equal(ran.json.result.structuredContent.sites.length, 1);
  const mismatch = await rpc('tools/call', params, headers('tools/call', { 'mcp-name': 'other' }));
  assert.deepEqual([mismatch.status, mismatch.json.error.code], [400, -32020]);
  const old = { ..._meta, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' };
  const unsupported = await rpc('tools/list', { _meta: old }, { 'mcp-protocol-version': '1900-01-01', 'mcp-method': 'tools/list' });
  assert.deepEqual([unsupported.status, unsupported.json.error.code], [400, -32022]);
  const unknown = await rpc('resources/list', { _meta }, headers('resources/list'));
  assert.deepEqual([unknown.status, unknown.json.error.code], [404, -32601]);
});

test('a restart keeps the sites; a site that withdraws is erased', async () => {
  const again = new Service({ dir, network: site.options.network });
  again.start();
  assert.equal(again.search({ q: 'pluie' }).found, true);
  const [followed] = again.sites();
  site.routes.set('/robots.txt', { body: 'User-agent: MARWEB\nDisallow: /\n' });
  again.refresh(followed!.id);
  await again.idle();
  assert.equal(again.sites()[0]!.status, 'refused');
  assert.equal(again.sites()[0]!.problem, 'robots');
  assert.equal(readdirSync(join(dir, 'sites')).length, 0);
  assert.equal(again.search({ q: 'pluie' }).found, false);
  assert.equal((again.search({ q: 'pluie' }) as { reason: string }).reason, 'site_refused');
  again.remove(followed!.id);
  assert.equal(again.sites().length, 0);
  await again.close();
});

test('ten sites at most, and addresses must be web addresses', async () => {
  const other = mkdtempSync(join(tmpdir(), 'marweb-limit-'));
  const full = new Service({ dir: other, network: { ...site.options.network, resolve: async () => [] } });
  full.start();
  assert.throws(() => full.add('not an address'), { code: 'bad_address' });
  assert.throws(() => full.add('file:///etc/passwd'), { code: 'bad_address' });
  for (let i = 0; i < 10; i++) full.add(`site${i}.test`);
  assert.throws(() => full.add('one-more.test'), { code: 'site_limit' });
  await full.close();
  assert.ok(existsSync(join(other, 'state.json')));
  rmSync(other, { recursive: true, force: true });
});

test('passages show where the words are', () => {
  const index = new SearchIndex();
  const blocks: [ 'h1' | 'p', string ][] = [['h1', 'Titre'], ...Array.from({ length: 30 }, (_, i): ['p', string] => ['p', `Paragraphe ${i}. ${'mot '.repeat(60)}`])];
  blocks.splice(20, 0, ['p', 'Le volcan s’est réveillé cette nuit.']);
  index.put('https://example.org/sitemap.xml', { url: 'https://example.org/a', title: 'T', lang: 'fr', blocks, fetchedAt: '2026-12-29T00:00:00Z' });
  const [first] = index.search({ q: 'volcans' });
  assert.match(first!.passage, /^Le volcan/);
  assert.ok(first!.passage.length <= 800);
  assert.equal(first!.dateKind, 'fetched');
  index.close();
});
