/*
 * CellCounter's image-processing pipeline, adapted from koki-h/CellCounter.
 * This file is intentionally a classic script so it works in a Worker and Node.
 * OpenCV's objects live in the WASM heap and must be explicitly deleted.
 */
(function (root) {
  'use strict';

  const DEFAULTS = Object.freeze({
    auto: true,
    lightness: 128,
    areaMin: 0,
    areaMax: 9000,
    edgeColor: '#00ff00',
    edgeOpacity: 1,
  });

  function settingsFor(input = {}) {
    const result = { ...DEFAULTS, ...input };
    for (const key of ['lightness', 'areaMin', 'areaMax', 'edgeOpacity']) {
      if (!Number.isFinite(result[key])) throw new TypeError(`Invalid ${key}`);
    }
    if (result.areaMin < 0 || result.areaMax < result.areaMin) {
      throw new RangeError('Area limits must satisfy 0 <= minimum <= maximum');
    }
    result.lightness = Math.trunc(Math.max(0, Math.min(255, result.lightness)));
    result.edgeOpacity = Math.max(0, Math.min(1, result.edgeOpacity));
    result.auto = result.auto !== false;
    if (!/^#[0-9a-f]{6}$/i.test(result.edgeColor)) throw new TypeError('Invalid edge color');
    return result;
  }

  function createProcessor(cv) {
    if (typeof cv?.Mat !== 'function' || typeof cv?.CLAHE !== 'function') {
      throw new Error('OpenCV with CLAHE support is required');
    }
    // The original iOS implementation uses these exact CLAHE parameters.
    const clahe = new cv.CLAHE(2, new cv.Size(8, 8));
    let buffers = null;
    let disposed = false;

    function releaseBuffers() {
      if (!buffers) return;
      for (const value of Object.values(buffers)) {
        if (value && typeof value.delete === 'function') value.delete();
      }
      buffers = null;
    }

    function ensureBuffers(width, height) {
      if (buffers?.width === width && buffers?.height === height) return;
      releaseBuffers();
      buffers = { width, height };
      try {
        buffers.source = new cv.Mat(height, width, cv.CV_8UC4);
        buffers.gray = new cv.Mat(height, width, cv.CV_8UC1);
        buffers.enhanced = new cv.Mat(height, width, cv.CV_8UC1);
        buffers.binary = new cv.Mat(height, width, cv.CV_8UC1);
        buffers.mask = new cv.Mat(height, width, cv.CV_8UC1);
        buffers.hierarchy = new cv.Mat();
      } catch (error) {
        releaseBuffers();
        throw error;
      }
    }

    function process(frame, inputSettings) {
      if (disposed) throw new Error('Image processor has been disposed');
      const started = performance.now();
      const { width, height } = frame;
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
          width * height > 16_777_216) {
        throw new RangeError('Invalid image dimensions (maximum 16 megapixels)');
      }
      const pixels = frame.data instanceof ArrayBuffer
        ? new Uint8ClampedArray(frame.data)
        : frame.data;
      if (!(pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray) ||
          pixels.byteLength !== width * height * 4) {
        throw new TypeError('Expected one RGBA byte array for the complete image');
      }
      const settings = settingsFor(inputSettings);
      ensureBuffers(width, height);
      const { source, gray, enhanced, binary, mask, hierarchy } = buffers;
      let contours;
      let selected;

      try {
        source.data.set(pixels);
        // Canvas supplies RGBA, whereas the original native camera supplied BGR.
        cv.cvtColor(source, gray, cv.COLOR_RGBA2GRAY);
        clahe.apply(gray, enhanced);
        const threshold = cv.threshold(
          enhanced, binary, settings.auto ? 0 : settings.lightness, 255,
          cv.THRESH_BINARY | (settings.auto ? cv.THRESH_OTSU : 0),
        );
        contours = new cv.MatVector();
        selected = new cv.MatVector();
        cv.findContours(binary, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_NONE);
        for (let index = 0; index < contours.size(); index += 1) {
          const contour = contours.get(index);
          try {
            const area = cv.contourArea(contour);
            if (settings.areaMin <= area && area <= settings.areaMax) selected.push_back(contour);
          } finally {
            contour.delete();
          }
        }
        const count = selected.size();
        const output = new Uint8ClampedArray(source.data);
        if (count > 0 && settings.edgeOpacity > 0) {
          mask.setTo(new cv.Scalar(0));
          // Draw even one accepted contour (the iOS code accidentally required > 1).
          cv.drawContours(mask, selected, -1, new cv.Scalar(255), 2, cv.LINE_8);
          const edge = [1, 3, 5].map((offset) => parseInt(settings.edgeColor.slice(offset, offset + 2), 16));
          const opacity = settings.edgeOpacity;
          const coverage = mask.data;
          for (let index = 0; index < coverage.length; index += 1) {
            if (!coverage[index]) continue;
            const offset = index * 4;
            const sourceAlpha = output[offset + 3] / 255;
            const alpha = opacity + sourceAlpha * (1 - opacity);
            for (let channel = 0; channel < 3; channel += 1) {
              output[offset + channel] = Math.round(
                (edge[channel] * opacity + output[offset + channel] * sourceAlpha * (1 - opacity)) / alpha,
              );
            }
            output[offset + 3] = Math.round(alpha * 255);
          }
        }
        return { count, threshold, width, height, data: output, elapsedMs: performance.now() - started };
      } finally {
        if (selected) selected.delete();
        if (contours) contours.delete();
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      releaseBuffers();
      clahe.delete();
    }

    return Object.freeze({ process, dispose });
  }

  root.CellCounterProcessor = Object.freeze({ createProcessor });
})(globalThis);
