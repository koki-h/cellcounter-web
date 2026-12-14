import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebGLFrameReader } from '../app/camera-webgl.js';

test('invalid readback sizes fail before touching browser or allocating buffers', () => {
  const reader = createWebGLFrameReader();
  for (const [width, height] of [[0, 10], [-1, 10], [1.5, 10], [10, NaN], [Infinity, 10], [100000, 100000]]) {
    assert.throws(() => reader.read({}, width, height), /解析サイズが無効/);
  }
  assert.throws(() => reader.read(null, 10, 10), /入力画像がありません/);
  reader.dispose();
});

test('a disposed reader cannot silently restart capture and dispose is repeatable', () => {
  const reader = createWebGLFrameReader();
  reader.dispose();
  reader.dispose();
  assert.throws(() => reader.read({}, 10, 10), /終了済み/);
});

// Actual pixel orientation, color, resizing, and video-source checks run in
// app/capture-self-test.html with a real browser/WebGL implementation.
