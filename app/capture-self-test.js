import { createWebGLFrameReader } from './camera-webgl.js';

const $ = (id) => document.getElementById(id);
const levels = [0, 1, 2, 3, 8, 16, 25, 28, 64, 128, 180, 220, 254, 255];

function fixture(width = 17, height = 11) {
  const frame = new ImageData(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (y === 0 && x < levels.length) frame.data.set([levels[x], levels[x], levels[x], 255], i);
    else frame.data.set([(x * 37 + y * 13) % 256, (x * 17 + y * 61) % 256, (x * 71 + y * 29) % 256, 255], i);
  }
  return frame;
}

function canvasFor(frame) {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  canvas.getContext('2d').putImageData(frame, 0, 0);
  return canvas;
}

function compare(actual, expected, tolerance = 1) {
  if (actual.width !== expected.width || actual.height !== expected.height) throw new Error('出力寸法が一致しません。');
  let maxDifference = 0;
  for (let i = 0; i < expected.data.length; i++) {
    const difference = Math.abs(actual.data[i] - expected.data[i]);
    maxDifference = Math.max(maxDifference, difference);
    if (difference > (i % 4 === 3 ? 0 : tolerance)) {
      const pixel = Math.floor(i / 4);
      throw new Error(`画素 (${pixel % actual.width}, ${Math.floor(pixel / actual.width)}) ${'RGBA'[i % 4]}: 期待 ${expected.data[i]}, 結果 ${actual.data[i]}`);
    }
  }
  return `最大差 ${maxDifference}/255、${actual.width} × ${actual.height} px`;
}

function report(label, state, detail) {
  const tr = document.createElement('tr');
  for (const text of [label, state, detail]) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.append(td);
  }
  tr.children[1].className = state.toLowerCase();
  $('results').append(tr);
}

async function run() {
  $('run').disabled = true;
  $('results').replaceChildren();
  $('details').textContent = '';
  $('summary').textContent = '実行中…';
  const reader = createWebGLFrameReader();
  let passed = 0, failed = 0, skipped = 0;
  const test = async (label, callback) => {
    try { report(label, 'PASS', await callback()); passed++; }
    catch (error) { report(label, 'FAIL', error.message); failed++; }
  };
  try {
    const expected = fixture();
    const input = $('input');
    input.getContext('2d').putImageData(expected, 0, 0);
    let first;
    await test('Canvas: 上下・左右・RGB・暗い階調', () => {
      first = reader.read(input, expected.width, expected.height);
      $('output').getContext('2d').putImageData(first, 0, 0);
      $('details').textContent = '暗い階調を含む1行目 (入力 → RGB):\n' + levels.map((level, x) => `${level} → ${Array.from(first.data.subarray(x * 4, x * 4 + 3)).join(', ')}`).join('\n');
      return compare(first, expected);
    });
    await test('Image: 画像要素からの読み戻し', async () => {
      const image = new Image();
      image.src = input.toDataURL('image/png');
      await image.decode();
      return compare(reader.read(image, expected.width, expected.height), expected);
    });
    await test('縮小: 16 × 16 → 8 × 8', () => {
      const source = new ImageData(16, 16);
      const target = new ImageData(8, 8);
      const colors = [[250, 0, 0, 255], [0, 200, 0, 255], [0, 0, 150, 255], [90, 90, 0, 255]];
      for (const frame of [source, target]) {
        for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) {
          frame.data.set(colors[(x >= frame.width / 2 ? 1 : 0) + (y >= frame.height / 2 ? 2 : 0)], (y * frame.width + x) * 4);
        }
      }
      return compare(reader.read(canvasFor(source), 8, 8), target);
    });
    await test('サイズ変更と繰り返し: 過去の結果を保持', () => {
      const resized = fixture(300, 150);
      const result = compare(reader.read(canvasFor(resized), resized.width, resized.height), resized);
      if (!first) throw new Error('最初の読み戻しに失敗したため確認できません。');
      compare(first, expected);
      compare(reader.read(input, expected.width, expected.height), expected);
      return result + '、以前の出力も変化なし';
    });
    await test('ワーカーへの転送後も次のフレームを取得', () => {
      const transferable = reader.read(input, expected.width, expected.height);
      const received = structuredClone(transferable.data, { transfer: [transferable.data.buffer] });
      if (transferable.data.byteLength !== 0) throw new Error('テストの入力バッファーが転送されませんでした。');
      compare(new ImageData(received, expected.width, expected.height), expected);
      return compare(reader.read(input, expected.width, expected.height), expected);
    });
    if (typeof input.captureStream !== 'function') {
      report('Video: テスト映像からの読み戻し', 'SKIP', 'このブラウザーは Canvas.captureStream に対応していません。'); skipped++;
    } else {
      await test('Video: テスト映像からの読み戻し', async () => {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        // Capture streams may use chroma subsampling. Sample the interiors of
        // large color patches instead of requiring arbitrary adjacent RGB
        // pixels to survive that upstream conversion byte-for-byte.
        const videoFrame = new ImageData(96, 64);
        const colors = [[240, 30, 40, 255], [28, 28, 28, 255], [30, 200, 40, 255], [30, 40, 220, 255], [128, 128, 128, 255], [220, 190, 30, 255]];
        for (let y = 0; y < videoFrame.height; y++) for (let x = 0; x < videoFrame.width; x++) {
          const patch = Math.floor(x / 32) + Math.floor(y / 32) * 3;
          videoFrame.data.set(colors[patch], (y * videoFrame.width + x) * 4);
        }
        const videoCanvas = canvasFor(videoFrame);
        const stream = videoCanvas.captureStream(10);
        video.srcObject = stream;
        document.body.append(video);
        let interval, timer;
        try {
          // Generate frames continuously so a new video element receives one.
          interval = setInterval(() => videoCanvas.getContext('2d').putImageData(videoFrame, 0, 0), 100);
          await Promise.race([
            (async () => {
              await video.play();
              if (video.readyState < 2) await new Promise((resolve) => video.addEventListener('loadeddata', resolve, { once: true }));
            })(),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('テスト映像の開始がタイムアウトしました。')), 8000); }),
          ]);
          const actual = reader.read(video, videoFrame.width, videoFrame.height);
          let maximum = 0;
          const samples = [];
          for (let patch = 0; patch < colors.length; patch++) {
            const x = (patch % 3) * 32 + 16;
            const y = Math.floor(patch / 3) * 32 + 16;
            const index = (y * actual.width + x) * 4;
            const color = Array.from(actual.data.subarray(index, index + 4));
            for (let channel = 0; channel < 4; channel++) {
              const difference = Math.abs(color[channel] - colors[patch][channel]);
              maximum = Math.max(maximum, difference);
              if (difference > (channel === 3 ? 0 : 4)) throw new Error(`パッチ ${patch + 1}: 期待 ${colors[patch].slice(0, 3)}, 結果 ${color.slice(0, 3)}。映像生成時の色変換も含む結果です。`);
            }
            samples.push(`${colors[patch].slice(0, 3).join(',')} → ${color.slice(0, 3).join(',')}`);
          }
          $('details').textContent += '\n\nテスト映像のパッチ中心 (入力 → RGB):\n' + samples.join('\n');
          return `6パッチの位置・色を確認、最大差 ${maximum}/255 (映像生成時の変換を含む許容差 4)`;
        } finally {
          clearInterval(interval); clearTimeout(timer);
          stream.getTracks().forEach((track) => track.stop());
          video.srcObject = null; video.remove();
        }
      });
    }
    await test('終了後の読み込みを拒否', () => {
      reader.dispose(); reader.dispose();
      try { reader.read(input, expected.width, expected.height); }
      catch (error) { if (error.message.includes('終了済み')) return '終了済みとして拒否'; throw error; }
      throw new Error('終了後も読み込みが継続しています。');
    });
  } finally {
    reader.dispose();
    $('summary').textContent = `完了: PASS ${passed} / FAIL ${failed} / SKIP ${skipped}`;
    $('run').disabled = false;
    document.documentElement.dataset.result = failed ? 'fail' : 'pass';
  }
}

$('run').addEventListener('click', run);
run();
