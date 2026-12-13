import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, normalizeSettings, readSettings, writeSettings, frameDimensions } from '../app/settings.js';
test('corrupt persisted values cannot cause invalid OpenCV parameters', () => {
  assert.deepEqual(normalizeSettings(null), { ...DEFAULTS });
  const clean = normalizeSettings({ areaMin: 500, areaMax: 20, lightness: 999, edgeColor: 'red', edgeOpacity: -1, auto: 'false', resolution: '0' });
  assert.equal(clean.areaMin, 20); assert.equal(clean.areaMax, 500);
  assert.equal(clean.lightness, 255); assert.equal(clean.edgeColor, DEFAULTS.edgeColor);
  assert.equal(clean.edgeOpacity, 0); assert.equal(clean.auto, true); assert.equal('resolution' in clean, false);
});
test('unavailable browser storage never prevents operation', () => {
  const storage = { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Quota'); } };
  assert.deepEqual(readSettings(storage), { ...DEFAULTS });
  assert.equal(writeSettings(storage, DEFAULTS), false);
});
test('old resolution preferences are ignored without losing other settings', () => {
  for (const resolution of ['native', '1920', '1280', '960']) {
    const settings = readSettings({ getItem: () => JSON.stringify({ resolution, areaMin: 240 }) });
    assert.equal('resolution' in settings, false);
    assert.equal(settings.areaMin, 240);
  }
});
test('analysis sizing preserves native resolution when safe, without upscaling', () => {
  assert.deepEqual(frameDimensions(1200, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(frameDimensions(320, 240), { width: 320, height: 240 });
  assert.deepEqual(frameDimensions(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(frameDimensions(1080, 1920), { width: 1080, height: 1920 });
});
test('large photos are downscaled instead of rejected, including 12MP and 48MP photos', () => {
  assert.deepEqual(frameDimensions(4032, 3024), { width: 1920, height: 1440 });
  assert.deepEqual(frameDimensions(3024, 4032), { width: 1440, height: 1920 });
  assert.deepEqual(frameDimensions(8064, 6048), { width: 1920, height: 1440 });
  assert.deepEqual(frameDimensions(10000, 10000), { width: 1920, height: 1920 });
  assert.deepEqual(frameDimensions(1, 100000), { width: 1, height: 1920 });
});
test('invalid dimensions are rejected', () => {
  for (const width of [0, -1, NaN, Infinity, 1.5]) assert.throws(() => frameDimensions(width, 1600));
  assert.throws(() => frameDimensions(1600, 0));
});
