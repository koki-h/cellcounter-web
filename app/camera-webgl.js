// Experimental camera readback. This changes only the path from a DOM image
// source to RGBA bytes; it does not adjust contrast, exposure, or thresholds.
const MAX_PIXELS = 16_000_000;

export function createWebGLFrameReader() {
  let canvas, gl, program, vertices, texture;
  let disposed = false;
  let lost = false;
  let row = new Uint8Array(0);

  const fail = (message) => new Error(`WebGL入力: ${message}`);

  function checkError(step) {
    if (lost || gl.isContextLost()) throw fail('描画コンテキストが失われました。');
    const error = gl.getError();
    if (error !== gl.NO_ERROR) throw fail(`${step}に失敗しました (0x${error.toString(16)})。`);
  }

  function compile(type, source) {
    const shader = gl.createShader(type);
    if (!shader) throw fail('シェーダーを作成できません。');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      throw fail('シェーダーをコンパイルできません。');
    }
    return shader;
  }

  function initialize() {
    canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
    });
    gl = canvas.getContext('webgl', {
      alpha: false, premultipliedAlpha: false, antialias: false,
      depth: false, stencil: false, preserveDrawingBuffer: false,
    });
    if (!gl) throw fail('この端末では利用できません。');
    let vertexShader, fragmentShader;
    try {
      const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ? 'highp' : 'mediump';
      vertexShader = compile(gl.VERTEX_SHADER, `
        attribute vec2 position;
        varying ${precision} vec2 uv;
        void main() {
          uv = (position + 1.0) * 0.5;
          gl_Position = vec4(position, 0.0, 1.0);
        }
      `);
      fragmentShader = compile(gl.FRAGMENT_SHADER, `
        precision ${precision} float;
        uniform sampler2D inputFrame;
        varying ${precision} vec2 uv;
        void main() { gl_FragColor = vec4(texture2D(inputFrame, uv).rgb, 1.0); }
      `);
      program = gl.createProgram();
      if (!program) throw fail('描画プログラムを作成できません。');
      gl.attachShader(program, vertexShader);
      gl.attachShader(program, fragmentShader);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw fail('描画プログラムを準備できません。');
      gl.useProgram(program);
      vertices = gl.createBuffer();
      texture = gl.createTexture();
      if (!vertices || !texture) throw fail('描画バッファーを作成できません。');
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const position = gl.getAttribLocation(program, 'position');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(gl.getUniformLocation(program, 'inputFrame'), 0);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      // Keep the browser's normal source color conversion. Disabling it would
      // be a different experiment, not a neutral change of readback route.
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
      if ('unpackColorSpace' in gl) gl.unpackColorSpace = 'srgb';
      if ('drawingBufferColorSpace' in gl) gl.drawingBufferColorSpace = 'srgb';
      gl.disable(gl.DITHER);
      gl.disable(gl.BLEND);
      checkError('初期化');
    } catch (error) {
      dispose();
      throw error;
    } finally {
      if (vertexShader) gl.deleteShader(vertexShader);
      if (fragmentShader) gl.deleteShader(fragmentShader);
    }
  }

  // Supports opaque HTMLVideoElement, HTMLImageElement, and HTMLCanvasElement
  // sources. ImageBitmap's distinct orientation rules are deliberately unused.
  function read(source, width, height) {
    if (disposed) throw fail('終了済みです。');
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > MAX_PIXELS) {
      throw fail('解析サイズが無効です。');
    }
    if (!source) throw fail('入力画像がありません。');
    if (!gl) initialize();
    checkError('読み込み');
    if (canvas.width !== width || canvas.height !== height || row.length !== width * 4) {
      const limit = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
      if (width > limit[0] || height > limit[1]) throw fail('この端末の描画サイズの上限を超えています。');
      canvas.width = width;
      canvas.height = height;
      if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) throw fail('指定したサイズの描画バッファーを作成できません。');
      gl.viewport(0, 0, width, height);
      row = new Uint8Array(width * 4);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // Each return value owns its buffer: the caller can transfer it to a worker.
    const frame = new ImageData(width, height);
    const bytes = new Uint8Array(frame.data.buffer);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    checkError('画素の取得');
    // WebGL rows start at the bottom. ImageData rows start at the top.
    const stride = width * 4;
    for (let y = 0; y < Math.floor(height / 2); y++) {
      const top = y * stride;
      const bottom = (height - 1 - y) * stride;
      row.set(bytes.subarray(top, top + stride));
      bytes.copyWithin(top, bottom, bottom + stride);
      bytes.set(row, bottom);
    }
    return frame;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (gl) {
      if (texture) gl.deleteTexture(texture);
      if (vertices) gl.deleteBuffer(vertices);
      if (program) gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    row = new Uint8Array(0);
  }

  return { read, dispose };
}
