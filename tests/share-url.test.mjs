import test from 'node:test';
import assert from 'node:assert/strict';
import { appUrlFromModule } from '../app/share-url.js';

test('sharing follows the deployment host and base path', () => {
  const deployments = [
    ['https://koki-h.github.io/cellcounter-web/app/share.js', 'https://koki-h.github.io/cellcounter-web/'],
    ['https://another-user.github.io/counter/app/share.js', 'https://another-user.github.io/counter/'],
    ['https://counter.example.org/app/share.js', 'https://counter.example.org/'],
    ['https://example.org/lab/tools/counter/app/share.js', 'https://example.org/lab/tools/counter/'],
    ['https://example.org/%E7%B4%B0%E8%83%9E/app/share.js', 'https://example.org/%E7%B4%B0%E8%83%9E/'],
    ['http://localhost:4173/cellcounter-web/app/share.js', 'http://localhost:4173/cellcounter-web/']
  ];
  for (const [moduleUrl, expected] of deployments) assert.equal(appUrlFromModule(moduleUrl), expected);
});

test('the shared entry point excludes queries, fragments and credentials', () => {
  assert.equal(appUrlFromModule('https://name:secret@example.org/lab/app/share.js?v=2#workspace'), 'https://example.org/lab/');
});

test('sharing rejects non-web module locations', () => {
  assert.throws(() => appUrlFromModule('file:///app/share.js'), TypeError);
});
