/* Classic Worker: OpenCV's bundled WASM is served from the same origin. */
(function () {
  'use strict';
  let processor = null;

  function reportError(error, id) {
    self.postMessage({ type: 'error', ...(id !== undefined ? { id } : {}), message: error?.message || String(error) });
  }

  self.onmessage = ({ data: message }) => {
    if (message.type === 'dispose') {
      processor?.dispose();
      self.close();
      return;
    }
    if (message.type !== 'process') return;
    if (!processor) {
      reportError(new Error('画像処理エンジンの準備が完了していません。'), message.id);
      return;
    }
    try {
      const result = processor.process({
        data: new Uint8ClampedArray(message.data),
        width: message.width,
        height: message.height,
      }, message.settings);
      const data = result.data.buffer;
      self.postMessage({ type: 'result', id: message.id, ...result, data }, [data]);
    } catch (error) {
      reportError(error, message.id);
    }
  };

  function loadOpenCv() {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => finish(new Error('画像処理エンジンの読み込みがタイムアウトしました。')), 60_000);
      function finish(error, runtime) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) reject(error);
        // Some OpenCV builds expose a self-resolving thenable; wrap it to avoid
        // infinitely assimilating cv when resolving a native Promise.
        else resolve({ cv: runtime });
      }
      function accept(runtime) {
        if (runtime?.Mat) finish(null, runtime);
        else if (typeof runtime?.then === 'function') runtime.then(accept, (error) => finish(error));
        else if (runtime) {
          const previous = runtime.onRuntimeInitialized;
          runtime.onRuntimeInitialized = () => {
            previous?.();
            finish(null, runtime);
          };
          runtime.onAbort = (reason) => finish(new Error(`OpenCV: ${reason}`));
        } else finish(new Error('OpenCVを読み込めませんでした。'));
      }
      try {
        importScripts('../vendor/opencv.js', './processor.js');
        accept(typeof self.cv === 'function' ? self.cv() : self.cv);
      } catch (error) {
        finish(error);
      }
    });
  }

  loadOpenCv().then(({ cv }) => {
    processor = self.CellCounterProcessor.createProcessor(cv);
    self.postMessage({ type: 'ready', version: '4.12.0' });
  }).catch((error) => reportError(error));
})();
