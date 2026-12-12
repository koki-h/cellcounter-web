import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';
import runtime from '@techstark/opencv-js';
import '../app/processor.js';
const reference = JSON.parse(readFileSync(new URL('./reference-counts.json', import.meta.url)));
const bytes = readFileSync(new URL('./fixtures/reference.png', import.meta.url));
assert.equal(createHash('sha256').update(bytes).digest('hex'), reference.fixtureSha256);
const decoded = PNG.sync.read(bytes);
assert.equal(createHash('sha256').update(decoded.data).digest('hex'), reference.rgbaSha256);
const { cv } = await new Promise(resolve => runtime.Mat ? resolve({ cv: runtime }) : runtime.then(cv => resolve({ cv })));
const processor = globalThis.CellCounterProcessor.createProcessor(cv);
after(() => processor.dispose());
for (const entry of reference.cases) {
  test(`native OpenCV ${reference.nativeOpenCV} parity: ${entry.name}`, () => {
    const result = processor.process({ data: new Uint8ClampedArray(decoded.data), width: decoded.width, height: decoded.height }, entry.settings);
    assert.equal(result.count, entry.count);
    assert.equal(result.threshold, entry.threshold);
  });
}
