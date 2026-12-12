import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, normalizeSettings, readSettings, writeSettings, frameDimensions } from '../app/settings.js';
test('corrupt persisted values cannot cause invalid OpenCV parameters', () => {
  assert.deepEqual(normalizeSettings(null), { ...DEFAULTS });
  const clean = normalizeSettings({ areaMin: 500, areaMax: 20, lightness: 999, edgeColor: 'red', edgeOpacity: -1, auto: 'false', resolution: '0' });
  assert.equal(clean.areaMin, 20); assert.equal(clean.areaMax, 500);
  assert.equal(clean.lightness, 255); assert.equal(clean.edgeColor, DEFAULTS.edgeColor);
  assert.equal(clean.edgeOpacity, 0); assert.equal(clean.auto, true); assert.equal(clean.resolution, '1280');
});
test('unavailable browser storage never prevents operation', () => {
  const storage = { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Quota'); } };
  assert.deepEqual(readSettings(storage), { ...DEFAULTS });
  assert.equal(writeSettings(storage, DEFAULTS), false);
});
test('analysis sizing preserves the whole image and aspect ratio without upscaling', () => {
  assert.deepEqual(frameDimensions(1200, 1600, '1280'), { width: 960, height: 1280 });
  assert.deepEqual(frameDimensions(320, 240, '1280'), { width: 320, height: 240 });
  assert.deepEqual(frameDimensions(1200, 1600, 'native'), { width: 1200, height: 1600 });
  assert.throws(() => frameDimensions(0, 1600, '1280'));
  assert.throws(() => frameDimensions(10000, 10000, 'native'));
});
