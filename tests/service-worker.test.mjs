import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

test('production worker serves only its own entry and never intercepts experiment navigation', async () => {
  const listeners = new Map();
  const base = 'https://example.test/cellcounter-web/';
  const template = await readFile(new URL('../scripts/sw-template.js', import.meta.url), 'utf8');
  vm.runInNewContext(template.replace('__BUILD_ID__', '"test"').replace('__PRECACHE__', '[]'), {
    URL,
    self: { location: { href: base + 'sw.js' }, addEventListener: (name, callback) => listeners.set(name, callback) },
    caches: { open: async () => ({ match: async url => url === base + 'index.html' ? 'production' : undefined }) },
    fetch: async () => 'network',
  });
  async function navigate(path) {
    let response;
    listeners.get('fetch')({ request: { method: 'GET', mode: 'navigate', url: base + path }, respondWith: v => { response = v; } });
    return response;
  }
  assert.equal(await navigate(''), 'production');
  assert.equal(await navigate('index.html?refresh=1'), 'production');
  assert.equal(await navigate('test/'), undefined);
  assert.equal(await navigate('test/index.html'), undefined);
  assert.equal(await navigate('test/app/capture-self-test.html'), undefined);
});
