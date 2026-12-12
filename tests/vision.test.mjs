import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import runtime from '@techstark/opencv-js';
import '../app/processor.js';

// OpenCV 4.12 has a thenable resolving to itself. Resolve a wrapper, not cv.
const { cv } = await new Promise((resolve) => {
  if (runtime.Mat) resolve({ cv: runtime });
  else runtime.then((loaded) => resolve({ cv: loaded }));
});
const processor = globalThis.CellCounterProcessor.createProcessor(cv);
after(() => processor.dispose());

function image(width = 128, height = 128) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 3; index < data.length; index += 4) data[index] = 255;
  return { width, height, data };
}

function rectangle(frame, x, y, width, height, color = [255, 255, 255, 255]) {
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      frame.data.set(color, (row * frame.width + column) * 4);
    }
  }
  return frame;
}

const manual = { auto: false, lightness: 128, areaMin: 0, areaMax: 9000, edgeColor: '#00ff00', edgeOpacity: 1 };
function pixel(frame, x, y) { return [...frame.data.slice((y * frame.width + x) * 4, (y * frame.width + x) * 4 + 4)]; }

test('counts separated objects and preserves the unmodified source image', () => {
  const source = rectangle(rectangle(rectangle(image(), 10, 10, 10, 10), 40, 10, 20, 20), 80, 70, 30, 30);
  const original = new Uint8ClampedArray(source.data);
  const result = processor.process(source, manual);
  assert.equal(result.count, 3);
  assert.equal(result.threshold, 128);
  assert.deepEqual(source.data, original);
  assert.equal(result.width, 128);
  assert.equal(result.height, 128);
  assert.ok(result.elapsedMs >= 0);
});

test('Area uses inclusive contour area limits in pixel squared units', () => {
  // The contours surround coordinate ranges 9 x 9, 19 x 19, and 29 x 29.
  const source = rectangle(rectangle(rectangle(image(), 10, 10, 10, 10), 40, 10, 20, 20), 80, 70, 30, 30);
  assert.equal(processor.process(source, { ...manual, areaMin: 81, areaMax: 361 }).count, 2);
  assert.equal(processor.process(source, { ...manual, areaMin: 82, areaMax: 360 }).count, 0);
});

test('Auto recomputes an Otsu threshold rather than using the slider value', () => {
  const source = rectangle(rectangle(image(), 20, 20, 16, 16, [100, 100, 100, 255]), 75, 75, 16, 16, [100, 100, 100, 255]);
  const auto = processor.process(source, { ...manual, auto: true, lightness: 255 });
  assert.equal(auto.count, 2);
  assert.ok(auto.threshold > 0 && auto.threshold < 100);
  assert.equal(processor.process(source, { ...manual, lightness: 255 }).count, 0);
  const brighter = rectangle(rectangle(image(), 20, 20, 16, 16, [200, 200, 200, 255]), 75, 75, 16, 16, [200, 200, 200, 255]);
  assert.equal(processor.process(brighter, { ...manual, auto: true }).count, 2);
});

test('Canvas RGBA channel order treats red as brighter than blue', () => {
  const source = rectangle(rectangle(image(), 16, 16, 16, 16, [255, 0, 0, 255]), 72, 16, 16, 16, [0, 0, 255, 255]);
  const result = processor.process(source, { ...manual, lightness: 55 });
  assert.equal(result.count, 1);
  assert.deepEqual(pixel(result, 16, 16), [0, 255, 0, 255]);
  assert.deepEqual(pixel(result, 72, 16), [0, 0, 255, 255]);
});

test('draws a single accepted contour and blends its opacity', () => {
  const source = rectangle(image(), 20, 20, 20, 20);
  const opaque = processor.process(source, { ...manual, edgeColor: '#ff0000' });
  assert.equal(opaque.count, 1);
  assert.deepEqual(pixel(opaque, 20, 20), [255, 0, 0, 255]);
  const translucent = processor.process(source, { ...manual, edgeColor: '#ff0000', edgeOpacity: 0.5 });
  assert.deepEqual(pixel(translucent, 20, 20), [255, 128, 128, 255]);
  const invisible = processor.process(source, { ...manual, edgeOpacity: 0 });
  assert.equal(invisible.count, 1);
  assert.deepEqual(invisible.data, source.data);
});

test('zero contours returns the input pixels intact', () => {
  const source = image();
  const result = processor.process(source, manual);
  assert.equal(result.count, 0);
  assert.deepEqual(result.data, source.data);
});

test('RETR_LIST keeps the interior boundary of a hollow region', () => {
  const source = rectangle(rectangle(image(), 20, 20, 60, 60), 35, 35, 30, 30, [0, 0, 0, 255]);
  assert.equal(processor.process(source, manual).count, 2);
});

test('repeated frames and dimension changes do not retain contours', () => {
  for (let index = 0; index < 60; index += 1) {
    const source = image(index % 2 ? 128 : 96, index % 2 ? 128 : 96);
    if (index % 3) rectangle(source, 20, 20, 16, 16);
    assert.equal(processor.process(source, manual).count, index % 3 ? 1 : 0);
  }
});

test('rejects invalid buffers and invalid Area limits', () => {
  assert.throws(() => processor.process({ width: 10, height: 10, data: new Uint8Array(3) }, manual), /RGBA/);
  assert.throws(() => processor.process(image(), { ...manual, areaMin: 20, areaMax: 10 }), /Area/);
  assert.throws(() => processor.process(image(), { ...manual, edgeColor: 'red' }), /color/);
  const disposable = globalThis.CellCounterProcessor.createProcessor(cv);
  disposable.dispose();
  disposable.dispose();
  assert.throws(() => disposable.process(image(), manual), /disposed/);
});
