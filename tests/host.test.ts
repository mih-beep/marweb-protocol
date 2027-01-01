import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { startLocal } from '../src/index.js';

const appDir = fileURLToPath(new URL('../app/', import.meta.url));
const folder = (): string => mkdtempSync(join(tmpdir(), 'marweb-host-'));
const tokenIn = (page: string): string => /name="marweb-token" content="([0-9a-f]{64})"/.exec(page)![1]!;

test('private mode: nothing is served to a program that does not hold the token', async () => {
  const dir = folder();
  const host = await startLocal({ dir, appDir, port: 0, private: true });
  const base = `http://127.0.0.1:${host.port}`;
  try {
    assert.equal((await fetch(`${base}/`)).status, 401);
    assert.equal((await fetch(`${base}/?k=${'0'.repeat(64)}`)).status, 401);
    for (const path of ['sites', 'settings', 'search?q=x', 'files']) {
      assert.equal((await fetch(`${base}/marweb/v1/${path}`)).status, 401, path);
    }
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', body: '{}' })).status, 401);

    const page = await (await fetch(host.url)).text();
    assert.match(page, /name="marweb-private" content="1"/);
    const token = tokenIn(page);
    assert.equal((await fetch(`${base}/marweb/v1/sites`, { headers: { 'x-marweb-token': token } })).status, 200);
    assert.equal((await fetch(`${base}/marweb/v1/sites`, { headers: { authorization: `Bearer ${token}` } })).status, 200);
    // The script and the style hold no secret and load without it.
    assert.equal((await fetch(`${base}/app.js`)).status, 200);
  } finally {
    await host.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a taken port fails, unless a free one may be used instead', async () => {
  const [first, second] = [folder(), folder()];
  const host = await startLocal({ dir: first, appDir, port: 0 });
  try {
    await assert.rejects(startLocal({ dir: second, appDir, port: host.port }), { code: 'EADDRINUSE' });
    const other = await startLocal({ dir: second, appDir, port: host.port, anyPort: true });
    try {
      assert.notEqual(other.port, host.port);
      const page = await (await fetch(other.url)).text();
      assert.match(page, /name="marweb-private" content=""/);
      const files = await (await fetch(`http://127.0.0.1:${other.port}/marweb/v1/files`, { headers: { 'x-marweb-token': tokenIn(page) } })).json();
      assert.deepEqual(files, { dir: second, sites: {} });
    } finally {
      await other.close();
    }
  } finally {
    await host.close();
    for (const dir of [first, second]) rmSync(dir, { recursive: true, force: true });
  }
});
