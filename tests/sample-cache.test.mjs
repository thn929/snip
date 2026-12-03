import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const asset = (await readdir('web/assets')).find(name => /^sample-feed\.[0-9a-f]{12}\.png$/.test(name));

test('sample URL matches its content fingerprint and all packaged references', async () => {
  assert.ok(asset);
  const hash = createHash('sha256').update(await readFile(`web/assets/${asset}`)).digest('hex').slice(0, 12);
  assert.equal(asset, `sample-feed.${hash}.png`);
  for (const path of ['web/platform/browser.mjs', 'app/src/main/java/com/snip/MainActivity.java'])
    assert.ok((await readFile(path, 'utf8')).includes(`assets/${asset}`), path);
  const headers = await readFile('deploy/_headers', 'utf8');
  // Cloudflare joins overlapping header rules; avoid conflicting max-age values.
  const cacheRules = headers.split(/\n\n+/).filter(rule => rule.includes('Cache-Control:'));
  assert.deepEqual(cacheRules.map(rule => rule.split('\n')[0]), [
    '/downloads/android-update.json',
    `/assets/${asset}`,
  ]);
  assert.ok(headers.includes(`/assets/${asset}\n  Cache-Control: public, max-age=31536000, immutable`));
});

test('private server caches only fingerprinted samples and supports revalidation', async t => {
  const python = `
import importlib.util
from http.server import ThreadingHTTPServer
spec = importlib.util.spec_from_file_location('preview', 'scripts/serve-private.py')
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)
server = ThreadingHTTPServer(('127.0.0.1', 0), preview.Handler)
print(server.server_port, flush=True)
server.serve_forever()
`;
  const server = spawn('python3', ['-u', '-c', python], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => server.kill());
  const [output] = await once(server.stdout, 'data');
  const origin = `http://127.0.0.1:${Number(output.toString().trim())}`;
  const response = await fetch(`${origin}/assets/${asset}`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, max-age=31536000, immutable');
  await response.arrayBuffer();
  const unchanged = await fetch(`${origin}/assets/${asset}`, {
    headers: { 'If-Modified-Since': response.headers.get('last-modified') },
  });
  assert.equal(unchanged.status, 304);
  for (const path of ['/app.mjs', '/assets/sample-feed.png']) {
    const other = await fetch(origin + path);
    assert.equal(other.headers.get('cache-control'), 'no-store');
    await other.arrayBuffer();
  }
});
