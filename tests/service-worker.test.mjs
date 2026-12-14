import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

async function navigation(path) {
  const listeners = new Map();
  const base = 'https://example.test/counter/';
  const documents = new Map([
    [base + 'index.html', 'application'],
    [base + 'app/capture-self-test.html', 'pixel-test'],
  ]);
  const template = await readFile(new URL('../scripts/sw-template.js', import.meta.url), 'utf8');
  vm.runInNewContext(template.replace('__BUILD_ID__', '"test"').replace('__PRECACHE__', '[]'), {
    URL,
    self: { location: { href: base + 'sw.js' }, addEventListener: (name, callback) => listeners.set(name, callback) },
    caches: { open: async () => ({ match: async url => documents.get(url) }) },
    fetch: async () => 'network',
  });
  let response;
  listeners.get('fetch')({ request: { method: 'GET', mode: 'navigate', url: base + path }, respondWith: value => { response = value; } });
  return response;
}

test('offline document navigation preserves the pixel test page instead of returning the app', async () => {
  assert.equal(await navigation('app/capture-self-test.html'), 'pixel-test');
  assert.equal(await navigation('app/capture-self-test.html?run=1'), 'pixel-test');
  assert.equal(await navigation('missing.html'), 'network');
});

test('the app entry point still opens offline with a query or explicit index', async () => {
  assert.equal(await navigation(''), 'application');
  assert.equal(await navigation('?camera=1'), 'application');
  assert.equal(await navigation('index.html'), 'application');
});
