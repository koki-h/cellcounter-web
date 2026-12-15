import { AREA_LIMIT, DEFAULTS, normalizeSettings, readSettings, writeSettings, frameDimensions } from './settings.js';
import { createViewfinder } from './viewfinder.js';
import { setupSharing } from './share.js';
import { createWebGLFrameReader } from './camera-webgl.js';
import { readVideoFrame, supportsVideoFrame, resetVideoFrameOrientation } from './camera-videoframe.js';
import { CAMERA_PROFILES, cameraProfile, readCameraProfile, writeCameraProfile, cameraConstraints, captureProfileStatus } from './camera-profiles.js';

const $ = id => document.getElementById(id);
const ROOT = new URL('../', import.meta.url);
let storage;
try { storage = window.localStorage; } catch { storage = null; }
let settings = readSettings(storage);
let selectedCameraProfile = readCameraProfile(storage);
const video = $('video');
const output = $('output');
const outputContext = output.getContext('2d');
const capture = document.createElement('canvas');
const captureContext = capture.getContext('2d', { willReadFrequently: true });
const frozen = document.createElement('canvas');
let source = null;
let sourceKind = 'none';
let stream = null;
let paused = false;
let busy = false;
let pending = null;
let epoch = 0;
let serial = 0;
let cameraRequest = 0;
let pauseRequest = 0;
let animationFrame = 0;
let lastRequest = 0;
let lastResult = null;
let lastCameraInfo = null;
let activeCameraProfile = null;
let cameraOpening = false;
let cameraProfileError = '';
let inputMode = supportsVideoFrame() ? 'videoframe' : 'webgl';
let lastDirectFrame = null;
let frozenDirect = null;
let webglReader = null;
let frozenInputMode = null;
let captureInputMode = null;
let captureId = null;
let fallbackReason = '';
let engineReady = false;
let engineFailed = false;
let serviceWorkerRegistration;
let deferredInstall;
let applyingUpdate = false;
let imageObjectUrl = null;
const viewfinder = createViewfinder({ onEnter: () => {
  refreshSettings();
  if (settings.auto && lastResult) refreshThreshold(lastResult.threshold);
} });

function refreshThreshold(value) {
  for (const id of ['intensity', 'intensity-value', 'viewfinder-intensity', 'viewfinder-intensity-value']) $(id).value = value;
  $('viewfinder-intensity').style.setProperty('--intensity-fill', `${value / 255 * 100}%`);
}

function say(text) { $('status-message').textContent = text; }
function clearError() { $('error-box').hidden = true; $('error-box').textContent = ''; }
function showError(text) { $('error-box').textContent = text; $('error-box').hidden = false; }
function invalidateCount() {
  $('count-value').textContent = '—';
  $('count-status').textContent = source ? '解析しています' : '画像を選択してください';
  lastResult = null;
  refreshInputMode();
  if ($('diagnostics').open) updateDiagnosticInfo();
}
function refreshSettings() {
  refreshThreshold(settings.lightness);
  $('auto-threshold').setAttribute('aria-checked', String(settings.auto));
  $('viewfinder-auto').setAttribute('aria-pressed', String(settings.auto));
  $('viewfinder-auto').textContent = settings.auto ? 'Auto :ON' : 'Auto :OFF';
  for (const [id, key] of [['area-min', 'areaMin'], ['area-max', 'areaMax']]) {
    $(id).max = AREA_LIMIT;
    $(id).value = settings[key];
    $(id + '-number').value = settings[key];
  }
  for (const [id, key] of [['viewfinder-area-min', 'areaMin'], ['viewfinder-area-max', 'areaMax']]) {
    $(id).max = AREA_LIMIT;
    $(id).value = settings[key];
  }
  $('viewfinder-area-values').value = `${settings.areaMin}–${settings.areaMax}`;
  const range = $('viewfinder-area-range');
  range.style.setProperty('--range-min', `${settings.areaMin / AREA_LIMIT * 100}%`);
  range.style.setProperty('--range-max', `${settings.areaMax / AREA_LIMIT * 100}%`);
  if (settings.areaMin === settings.areaMax) range.dataset.active = settings.areaMin === 0 ? 'max' : 'min';
  $('edge-color').value = settings.edgeColor;
  $('edge-opacity').value = settings.edgeOpacity * 100;
  $('count-color').value = settings.countColor;
  $('count-opacity').value = settings.countOpacity * 100;
  // CSSOM property updates work under a strict style-src policy (no HTML style attributes).
  $('count-value').style.color = settings.countColor;
  $('count-value').style.opacity = settings.countOpacity;
}
function settingsChanged(patch) {
  settings = normalizeSettings({ ...settings, ...patch });
  refreshSettings();
  if (!writeSettings(storage, settings)) say('設定の保存ができません。この画面を開いている間はそのまま使えます。');
  epoch += 1;
  invalidateCount();
  requestAnalysis();
}

const worker = new Worker(new URL('./vision-worker.js', import.meta.url));
worker.addEventListener('message', ({ data: message }) => {
  if (message.type === 'ready') {
    engineReady = true;
    $('engine-status').textContent = '準備完了';
    $('engine-status').dataset.ready = 'true';
    requestAnalysis();
    return;
  }
  if (message.type === 'error') {
    if (message.id && pending?.id !== message.id) return;
    const obsolete = message.id && pending && pending.epoch !== epoch;
    busy = false;
    pending = null;
    if (obsolete) { requestAnalysis(); return; }
    if (!message.id) {
      engineFailed = true;
      $('engine-status').textContent = '準備できませんでした';
      showError('画像処理を読み込めませんでした。通信を確認して、ページを開き直してください。');
    } else {
      showError(message.message || '画像処理に失敗しました。ページを開き直して再試行してください。');
      invalidateCount();
      if (sourceKind === 'camera' && !paused) togglePause();
    }
    return;
  }
  if (message.type !== 'result' || !pending || message.id !== pending.id) return;
  const accepted = pending.epoch === epoch;
  const analyzedInputMode = pending.inputMode;
  const analyzedMetadata = pending.metadata;
  const analyzedCamera = pending.camera;
  busy = false;
  pending = null;
  if (accepted) {
    output.width = message.width;
    output.height = message.height;
    outputContext.putImageData(new ImageData(new Uint8ClampedArray(message.data), message.width, message.height), 0, 0);
    output.hidden = false;
    $('placeholder').hidden = true;
    $('count-value').textContent = message.count.toLocaleString('ja-JP');
    $('count-status').textContent = settings.auto ? '明るさを自動調整' : '明るさを手動調整';
    $('frame-size').textContent = `${message.width} × ${message.height} px`;
    $('processing-time').textContent = `${Math.round(message.elapsedMs)} ms`;
    $('canvas-hint').textContent = '画像の上部をタップで個数、下部をタップで調整を表示・非表示';
    if (settings.auto) {
      refreshThreshold(message.threshold);
    }
    lastResult = { count: message.count, threshold: message.threshold, width: message.width, height: message.height, epoch, id: message.id, inputMode: analyzedInputMode, metadata: analyzedMetadata, camera: analyzedCamera };
    refreshInputMode();
    if ($('diagnostics').open) updateDiagnosticInfo();
  }
  // A setting or source may have changed while the previous frame was running.
  if (!accepted) requestAnalysis();
});
worker.addEventListener('error', () => {
  engineFailed = true;
  busy = false;
  pending = null;
  stopCamera();
  invalidateCount();
  $('engine-status').textContent = '画像処理を停止しました';
  showError('画像処理を続けられませんでした。ページを開き直してお試しください。');
});

// Diagnostic export stays on the device and omits device/group IDs.
function inputModeName(mode) {
  return mode === 'videoframe' ? 'VideoFrame（Y/RGB直接）' : mode === 'webgl' ? 'WebGL（試験）' : mode === 'canvas' ? '従来方式（Canvas 2D）' : '写真（Canvas 2D）';
}
function refreshInputMode() {
  const isFrozen = source === frozen;
  $('capture-mode').value = inputMode;
  $('capture-mode').querySelector('[value="videoframe"]').disabled = !supportsVideoFrame();
  $('capture-mode').disabled = isFrozen;
  $('viewfinder-capture-mode').disabled = isFrozen || sourceKind === 'image';
  const activeMode = isFrozen ? frozenInputMode : sourceKind === 'image' ? 'photo' : inputMode;
  $('capture-mode-status').textContent = isFrozen
    ? `保存された入力: ${inputModeName(activeMode)}。方式を切り替えるにはカメラを再開してください。`
    : sourceKind === 'image'
      ? '写真を解析中です。入力方式の切り替えはライブカメラに適用されます。'
      : `${source === video ? '現在の入力' : 'カメラ開始時の入力'}: ${inputModeName(activeMode)}`;
  $('viewfinder-capture-mode').textContent = `入力: ${activeMode === 'videoframe' ? 'VideoFrame' : activeMode === 'webgl' ? 'WebGL' : activeMode === 'canvas' ? '従来' : '写真'}`;
  $('capture-fallback').hidden = !fallbackReason;
  $('capture-fallback').textContent = fallbackReason;
  refreshCameraProfile();
}
function currentCameraCapture() {
  if (!source || sourceKind === 'image') return null;
  if (lastResult?.epoch === epoch && lastResult.camera) return lastResult.camera;
  return activeCameraProfile && lastCameraInfo ? { profile: activeCameraProfile, settings: lastCameraInfo } : null;
}
function refreshCameraProfile() {
  const selected = cameraProfile(selectedCameraProfile);
  for (const id of ['camera-profile', 'settings-camera-profile']) {
    $(id).value = selected.id;
    $(id).disabled = cameraOpening;
  }
  const captured = currentCameraCapture();
  const report = captured ? captureProfileStatus(captured.profile, captured.settings) : null;
  let text = `次のカメラ開始: ${selected.label}。取得後に実際のサイズとfpsを表示します。`;
  if (cameraOpening) text = `${selected.label}でカメラを起動しています…`;
  else if (captured) {
    const label = cameraProfile(captured.profile).label;
    const detail = report.issues.length ? `。${report.issues.join('')}` : '';
    text = `${source === video ? '要求' : '保存画像の取得条件'}: ${label}。${report.text}${detail}`;
    if (source !== video) text += `。次のカメラ開始: ${selected.label}。`;
  }
  if (cameraProfileError) text = `${cameraProfileError} ${text}`;
  for (const id of ['camera-profile-status', 'settings-camera-profile-status']) {
    $(id).textContent = text;
    $(id).dataset.match = cameraProfileError ? 'false' : cameraOpening || !report || report.matches === null ? 'unknown' : String(report.matches);
  }
  const note = cameraProfileError ? `${selected.label} · 取得できませんでした`
    : sourceKind === 'image' ? '写真を解析中'
    : cameraOpening ? `${selected.label} · 起動中`
      : captured ? `${source === video ? '要求' : '静止画'} ${cameraProfile(captured.profile).label}${report.matches === false ? ' · 取得条件が異なります' : ''}`
        : `${selected.label} · Config.で変更`;
  $('viewfinder-capture-note').textContent = `TEST · ${note}${fallbackReason ? ' · 入力方式を代替中' : ''}`;
}
function changeCameraProfile(id) {
  if (cameraOpening) { refreshCameraProfile(); return; }
  const next = cameraProfile(id).id;
  if (next === selectedCameraProfile) return;
  const deviceId = stream?.getVideoTracks()[0]?.getSettings().deviceId;
  const restart = !!stream;
  selectedCameraProfile = next;
  cameraProfileError = '';
  clearError();
  const saved = writeCameraProfile(storage, next);
  refreshCameraProfile();
  if ($('diagnostics').open) updateDiagnosticInfo();
  if (restart) startCamera(deviceId);
  else say(`次のカメラ開始時に${cameraProfile(next).label}を使います。${saved ? '' : 'この画面を閉じると取得設定は初期値に戻ります。'}`);
}
function changeInputMode(mode) {
  if (source === frozen) return;
  inputMode = mode === 'videoframe' && supportsVideoFrame() ? 'videoframe' : mode === 'canvas' ? 'canvas' : 'webgl';
  lastDirectFrame = null;
  fallbackReason = '';
  epoch += 1;
  invalidateCount();
  requestAnalysis();
  say(`${inputModeName(inputMode)}に切り替えました。カメラとAutoの設定は共通です。`);
}
function readCameraFrame(size) {
  if (inputMode === 'webgl') {
    try {
      webglReader ||= createWebGLFrameReader();
      const frame = webglReader.read(video, size.width, size.height);
      // Save/display these exact bytes; do not convert the video through Canvas 2D again.
      captureContext.putImageData(frame, 0, 0);
      captureInputMode = 'webgl';
      return frame;
    } catch (error) {
      webglReader?.dispose();
      webglReader = null;
      inputMode = 'canvas';
      fallbackReason = (fallbackReason ? fallbackReason+' ' : '')+'WebGL入力を利用できなかったため、従来方式に切り替えました。' + (error.message ? `（${error.message}）` : '');
      refreshInputMode();
    }
  }
  captureContext.clearRect(0, 0, size.width, size.height);
  captureContext.drawImage(video, 0, 0, size.width, size.height);
  captureInputMode = 'canvas';
  return captureContext.getImageData(0, 0, size.width, size.height);
}
function cameraInfo(track) {
  if (!track) return null;
  const s = track.getSettings();
  const result = { label: track.label || 'カメラ' };
  for (const key of ['width','height','frameRate','aspectRatio','facingMode','resizeMode','exposureMode','exposureTime','exposureCompensation','iso','whiteBalanceMode','focusMode','zoom']) {
    if (typeof s[key] === 'number' || typeof s[key] === 'string') result[key] = s[key];
  }
  result.videoWidth = video.videoWidth;
  result.videoHeight = video.videoHeight;
  return result;
}
$('diagnostics').addEventListener('toggle', () => { if ($('diagnostics').open) updateDiagnosticInfo(); });
function updateDiagnosticInfo() {
  const lines = ['build: '+$('test-build').textContent, 'VideoFrame.copyTo: '+(supportsVideoFrame()?'available':'unavailable')];
  lines.push('selectedCameraProfile: '+selectedCameraProfile);
  if (cameraProfileError) lines.push('captureError: '+cameraProfileError);
  if (fallbackReason) lines.push('fallback: '+fallbackReason);
  const captured = currentCameraCapture();
  if (captured) {
    const profile = cameraProfile(captured.profile);
    const report = captureProfileStatus(captured.profile, captured.settings);
    lines.push('requestedProfile: '+profile.id,
      'requestedWidth: '+profile.width, 'requestedHeight: '+profile.height,
      'requestedFrameRate: '+profile.frameRate, 'requestedFrameRateMax: '+profile.frameRate,
      'requestedAspectRatio: '+profile.aspectLabel,
      'captureProfileMatch: '+(report.matches === null ? 'unknown' : report.matches));
    if (report.issues.length) lines.push('captureProfileNotes: '+report.issues.join(' / '));
    lines.push(...Object.entries(captured.settings).map(([k,v]) => k+': '+v));
  }
  if (lastResult && lastResult.epoch === epoch) {
    lines.push('input: '+inputModeName(lastResult.inputMode),
      'analysis: '+lastResult.width+' × '+lastResult.height+' px',
      'Intensity: '+lastResult.threshold+' ('+(settings.auto?'Auto':'Manual')+')',
      'Area: '+settings.areaMin+'–'+settings.areaMax,
      'Count: '+lastResult.count);
    if (lastResult.metadata) lines.push(...Object.entries(lastResult.metadata).map(([k,v])=>k+': '+v));
  }
  const text = lines.join('\n');
  $('diagnostic-info').textContent = text || '解析結果がありません。';
  return text;
}
$('copy-diagnostics').addEventListener('click', async () => {
  const button = $('copy-diagnostics');
  const status = $('diagnostic-copy-status');
  const field = $('diagnostic-copy-text');
  // Keep one snapshot while live analysis continues, including for manual copying.
  const text = updateDiagnosticInfo();
  field.hidden = true;
  status.textContent = '';
  if (!text) {
    status.textContent = 'カメラを開始するか写真を開いてからコピーしてください。';
    return;
  }
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = '解析データをコピーしました。';
  } catch {
    field.value = text;
    field.hidden = false;
    field.focus();
    field.select();
    field.setSelectionRange(0, text.length);
    status.textContent = '自動コピーできなかったため、下の解析データを選択しました。長押し、またはコピー操作でコピーしてください。';
  } finally {
    button.disabled = false;
  }
});
$('save-input-png').addEventListener('click', () => {
  // Stationary source: the completed analysis input cannot be overwritten by a live frame.
  if (!source || source === video || busy || !lastResult || lastResult.epoch !== epoch) {
    say('カメラを一時停止するか写真を開き、解析が終わってから保存してください。');
    return;
  }
  if (captureId !== lastResult.id || capture.width !== lastResult.width || capture.height !== lastResult.height) {
    say('解析結果が更新されてから保存してください。');
    return;
  }
  try {
    const profileName = lastResult.camera ? `-${lastResult.camera.profile.replace(':', 'x')}` : '';
    const downloadName = `cellcounter-input-${lastResult.inputMode}${profileName}-t${lastResult.threshold}-${new Date().toISOString().replace(/[:.]/g,'-')}.png`;
    capture.toBlob(blob => {
      if (!blob) { say('PNGの保存に失敗しました。'); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      say('解析前PNGの保存を開始しました。画像は端末外に送信していません。');
    },'image/png');
  } catch { say('このブラウザではPNGを保存できませんでした。'); }
});
function sourceSize() {
  if (source === video) return { width: video.videoWidth, height: video.videoHeight };
  return { width: source?.naturalWidth || source?.width || 0, height: source?.naturalHeight || source?.height || 0 };
}
async function requestAnalysis() {
  if (!source || busy || !engineReady || engineFailed) return;
  if (source === video && (paused || video.readyState < 2 || document.hidden)) return;
  const readEpoch = epoch;
  const readSource = source;
  const readCamera = source === video
    ? { profile: activeCameraProfile, settings: cameraInfo(stream?.getVideoTracks()[0]) }
    : source === frozen ? (frozenDirect?.camera || currentCameraCapture()) : null;
  try {
    const original = sourceSize();
    if (!original.width || !original.height) return;
    const size = frameDimensions(original.width, original.height);
    if (capture.width !== size.width || capture.height !== size.height) {
      capture.width = size.width;
      capture.height = size.height;
    }
    captureId = null;
    let frame, metadata = null;
    if (source === video && inputMode === 'videoframe') {
      busy = true; // copyTo is asynchronous: never queue multiple camera reads.
      lastRequest = performance.now();
      let direct, failure;
      try { direct = await readVideoFrame(video, size); }
      catch (error) { failure = error; }
      if (readEpoch !== epoch || readSource !== source || engineFailed || document.hidden) {
        busy = false;
        requestAnalysis();
        return;
      }
      if (failure) {
        inputMode = 'webgl';
        fallbackReason = 'VideoFrame入力を利用できなかったためWebGLを試します。（'+failure.message+'）';
        refreshInputMode();
        frame = readCameraFrame(size);
      } else {
        metadata = direct.metadata;
        frame = new ImageData(direct.data, size.width, size.height);
        captureContext.putImageData(frame, 0, 0); // export only, not the analysis input
        captureInputMode = 'videoframe';
        lastDirectFrame = { ...direct, data: new Uint8ClampedArray(direct.data), epoch, camera: readCamera };
      }
    } else if (source === video) frame = readCameraFrame(size);
    else if (source === frozen && frozenDirect) {
      frame = new ImageData(new Uint8ClampedArray(frozenDirect.data), size.width, size.height);
      captureContext.putImageData(frame, 0, 0);
      metadata = frozenDirect.metadata;
      captureInputMode = 'videoframe';
    } else {
      captureContext.clearRect(0, 0, size.width, size.height);
      captureContext.drawImage(source, 0, 0, size.width, size.height);
      frame = captureContext.getImageData(0, 0, size.width, size.height);
      captureInputMode = source === frozen ? frozenInputMode : 'photo';
    }
    const id = ++serial;
    captureId = id;
    pending = { id, epoch, inputMode: captureInputMode, metadata, camera: readCamera };
    busy = true;
    lastRequest = performance.now();
    worker.postMessage({ type: 'process', id, data: frame.data.buffer, width: size.width, height: size.height, settings: { ...settings } }, [frame.data.buffer]);
  } catch (error) {
    busy = false;
    pending = null;
    invalidateCount();
    showError(error.message || '画像を読み取れませんでした。');
    if (sourceKind === 'camera' && !paused) stopCamera({ preserve: false });
  }
}
function cameraLoop(now) {
  if (sourceKind !== 'camera' || paused || !stream) return;
  if (now - lastRequest > 120) requestAnalysis();
  animationFrame = requestAnimationFrame(cameraLoop);
}
function preserveFrame() {
  if (source === frozen) return true;
  if (sourceKind !== 'camera' || !video.videoWidth || video.readyState < 2) return false;
  const size = frameDimensions(video.videoWidth, video.videoHeight);
  try {
    capture.width = size.width;
    capture.height = size.height;
    captureId = null;
    let frame;
    frozenDirect = null;
    if (inputMode === 'videoframe') {
      if (!lastDirectFrame || lastDirectFrame.epoch !== epoch || lastDirectFrame.width !== size.width || lastDirectFrame.height !== size.height) {
        say('VideoFrameの解析が終わってから一時停止してください。');
        return false;
      }
      frozenDirect = lastDirectFrame;
      frame = new ImageData(new Uint8ClampedArray(frozenDirect.data), size.width, size.height);
      captureInputMode = 'videoframe';
    } else frame = readCameraFrame(size);
    frozen.width = size.width;
    frozen.height = size.height;
    frozen.getContext('2d').putImageData(frame, 0, 0);
    frozenInputMode = captureInputMode;
    lastCameraInfo = frozenDirect?.camera?.settings || cameraInfo(stream?.getVideoTracks()[0]);
    source = frozen;
    return true;
  } catch (error) {
    showError(error.message || 'カメラ画像を一時停止できませんでした。');
    return false;
  }
}
function stopTracks() {
  const previous = stream;
  stream = null;
  if (previous) previous.getTracks().forEach(track => track.stop());
  video.pause();
  video.srcObject = null;
  resetVideoFrameOrientation(video);
  lastDirectFrame = null;
}
function cameraButtons(running) {
  $('start-camera').hidden = running;
  $('pause-camera').hidden = !running;
  $('stop-camera').hidden = !running;
  $('viewfinder-start').hidden = running;
  $('viewfinder-pause').hidden = !running;
  if (!running) $('camera-select-wrap').hidden = true;
}
function stopCamera({ preserve = true, announce = false } = {}) {
  cameraRequest += 1;
  if (preserve && sourceKind === 'camera') preserveFrame();
  cancelAnimationFrame(animationFrame);
  stopTracks();
  if (sourceKind === 'camera') {
    sourceKind = source === frozen ? 'snapshot' : 'none';
    if (sourceKind === 'none') source = null;
    $('source-label').textContent = source ? 'カメラの静止画' : '入力待ち';
  }
  paused = false;
  cameraOpening = false;
  if (!source) { lastCameraInfo = null; activeCameraProfile = null; }
  cameraButtons(false);
  $('start-camera').disabled = false;
  $('viewfinder-start').disabled = false;
  $('pause-camera').textContent = '一時停止';
  $('viewfinder-pause').textContent = '一時停止';
  $('camera-state').textContent = source ? '静止画' : '待機中';
  epoch += 1;
  invalidateCount();
  if (announce) say('カメラを停止しました。静止画の設定は引き続き調整できます。');
  if (source) requestAnalysis();
}
function cameraError(error) {
  const descriptions = {
    NotAllowedError: 'カメラの使用が許可されていません。ブラウザのサイト設定でカメラを許可して、もう一度お試しください。',
    NotFoundError: '利用できるカメラが見つかりません。「写真を開く」またはサンプル画像をお使いください。',
    NotReadableError: 'カメラを開けませんでした。他のアプリでカメラを使っている場合は終了してお試しください。',
    OverconstrainedError: '指定したカメラを利用できません。別のカメラを選ぶか、もう一度開始してください。',
    SecurityError: 'この環境ではカメラを利用できません。HTTPSのURLをSafariまたはChromeで開いてください。',
  };
  return descriptions[error.name] || 'カメラを開始できませんでした。SafariまたはChromeで開くか、写真を選択してください。';
}
async function startCamera(deviceId) {
  clearError();
  cameraProfileError = '';
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    showError('カメラを使うにはHTTPSのURLをSafariまたはChromeで開いてください。写真とサンプル画像は引き続き使えます。');
    return;
  }
  stopCamera();
  const request = ++cameraRequest;
  const requestedProfile = selectedCameraProfile;
  cameraOpening = true;
  refreshCameraProfile();
  $('start-camera').disabled = true;
  $('viewfinder-start').disabled = true;
  $('camera-state').textContent = 'カメラを起動中';
  let acquired;
  try {
    acquired = await navigator.mediaDevices.getUserMedia(cameraConstraints(requestedProfile, deviceId));
    if (request !== cameraRequest || document.hidden) { acquired.getTracks().forEach(track => track.stop()); return; }
    stream = acquired;
    video.srcObject = stream;
    await video.play();
    if (request !== cameraRequest) { acquired.getTracks().forEach(track => track.stop()); return; }
    releaseImageUrl();
    lastCameraInfo = cameraInfo(acquired.getVideoTracks()[0]);
    activeCameraProfile = requestedProfile;
    cameraOpening = false;
    lastDirectFrame = null;
    frozenDirect = null;
    source = video;
    sourceKind = 'camera';
    paused = false;
    epoch += 1;
    invalidateCount();
    cameraButtons(true);
    $('camera-state').textContent = 'LIVE';
    $('source-label').textContent = 'カメラ';
    $('placeholder').hidden = true;
    output.hidden = false;
    outputContext.clearRect(0, 0, output.width, output.height);
    say(`${cameraProfile(requestedProfile).label}で取得を要求しました。実際の取得設定を確認し、露出が落ち着いてから比較してください。`);
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (stream === acquired) { stopCamera(); say('カメラの接続が終了しました。必要なら、もう一度開始してください。'); }
    });
    requestAnalysis();
    cancelAnimationFrame(animationFrame);
    animationFrame = requestAnimationFrame(cameraLoop);
    await populateCameras(stream.getVideoTracks()[0].getSettings().deviceId);
  } catch (error) {
    acquired?.getTracks().forEach(track => track.stop());
    if (request === cameraRequest) {
      stopCamera();
      cameraProfileError = error.name === 'OverconstrainedError'
        ? `${cameraProfile(requestedProfile).label}でカメラを開始できませんでした。「カメラ取得」で別の設定を選んで開始してください。${error.constraint ? `（制約: ${error.constraint}）` : ''}`
        : cameraError(error);
      showError(cameraProfileError);
      refreshCameraProfile();
      if ($('diagnostics').open) updateDiagnosticInfo();
    }
  } finally {
    if (request === cameraRequest) {
      cameraOpening = false;
      $('start-camera').disabled = false;
      $('viewfinder-start').disabled = false;
      refreshCameraProfile();
    }
  }
}
async function populateCameras(selected) {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
    $('camera-select').replaceChildren(...devices.map((device, index) => {
      const option = document.createElement('option');
      option.value = device.deviceId;
      option.textContent = device.label || `カメラ ${index + 1}`;
      option.selected = device.deviceId === selected;
      return option;
    }));
    $('camera-select-wrap').hidden = devices.length < 2 || !stream;
  } catch { $('camera-select-wrap').hidden = true; }
}
async function togglePause() {
  if (!stream || sourceKind !== 'camera') return;
  const pauseOperation = ++pauseRequest;
  if (!paused) {
    if (!preserveFrame()) return;
    paused = true;
    video.pause();
    cancelAnimationFrame(animationFrame);
    epoch += 1;
    invalidateCount();
    $('pause-camera').textContent = '再開';
    $('viewfinder-pause').textContent = '再開';
    $('camera-state').textContent = '一時停止';
    say('静止した画像で設定を調整できます。');
    requestAnalysis();
  } else {
    const resumingStream = stream;
    const request = cameraRequest;
    const stillCurrent = () => pauseOperation === pauseRequest
      && stream === resumingStream && request === cameraRequest
      && sourceKind === 'camera' && paused;
    try {
      await video.play();
      if (!stillCurrent()) return;
      paused = false;
      source = video;
      lastDirectFrame = null;
      frozenDirect = null;
      epoch += 1;
      invalidateCount();
      $('pause-camera').textContent = '一時停止';
      $('viewfinder-pause').textContent = '一時停止';
      $('camera-state').textContent = 'LIVE';
      say('カメラ映像を解析しています。');
      requestAnalysis();
      animationFrame = requestAnimationFrame(cameraLoop);
    } catch (error) { if (stillCurrent()) showError(cameraError(error)); }
  }
}
function releaseImageUrl() { if (imageObjectUrl) { URL.revokeObjectURL(imageObjectUrl); imageObjectUrl = null; } }
async function openImage(url, label, isObjectUrl = false) {
  clearError();
  cameraProfileError = '';
  stopCamera({ preserve: false });
  const request = ++cameraRequest;
  source = null;
  sourceKind = 'none';
  lastCameraInfo = null;
  activeCameraProfile = null;
  epoch += 1;
  invalidateCount();
  $('camera-state').textContent = '読み込み中';
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    if (request !== cameraRequest) { if (isObjectUrl) URL.revokeObjectURL(url); return; }
    const size = frameDimensions(image.naturalWidth, image.naturalHeight);
    const reduced = size.width !== image.naturalWidth || size.height !== image.naturalHeight;
    // Downsample once, rather than repeatedly scaling a large decoded photo.
    let analysisSource = image;
    if (reduced) {
      const resized = document.createElement('canvas');
      resized.width = size.width;
      resized.height = size.height;
      resized.getContext('2d').drawImage(image, 0, 0, size.width, size.height);
      analysisSource = resized;
    }
    releaseImageUrl();
    if (isObjectUrl) {
      if (reduced) URL.revokeObjectURL(url);
      else imageObjectUrl = url;
    }
    source = analysisSource;
    sourceKind = 'image';
    fallbackReason = '';
    refreshInputMode();
    $('source-label').textContent = label;
    $('camera-state').textContent = '静止画';
    $('placeholder').hidden = true;
    output.hidden = false;
    output.width = 1; output.height = 1;
    if (reduced) say(`画像を ${image.naturalWidth} × ${image.naturalHeight} px から ${size.width} × ${size.height} px に自動縮小しました。`);
    else say(label === 'サンプル画像' ? '元のCellCounterのサンプルです。小さなノイズを除くには面積の最小値を上げてください。' : '写真を読み込みました。輪郭を確認しながら設定を調整してください。');
    requestAnalysis();
  } catch (error) {
    if (isObjectUrl) URL.revokeObjectURL(url);
    if (request === cameraRequest) {
      $('camera-state').textContent = '待機中';
      $('source-label').textContent = '入力待ち';
      output.hidden = true;
      $('placeholder').hidden = false;
      showError('この画像を読み込めませんでした。JPEG・PNGなどの写真でお試しください。');
    }
  }
}

$('start-camera').addEventListener('click', () => startCamera());
$('viewfinder-start').addEventListener('click', () => startCamera());
$('viewfinder-pause').addEventListener('click', togglePause);
$('viewfinder-settings').addEventListener('click', () => $('settings-dialog').showModal());
$('stop-camera').addEventListener('click', () => stopCamera({ announce: true }));
$('pause-camera').addEventListener('click', togglePause);
$('camera-select').addEventListener('change', event => startCamera(event.target.value));
$('sample-button').addEventListener('click', () => openImage(new URL('samples/original.jpg', ROOT).href, 'サンプル画像'));
$('image-button').addEventListener('click', () => $('image-input').click());
$('capture-photo-button').addEventListener('click', () => {
  stopCamera();
  $('capture-photo-input').click();
});
for (const inputId of ['image-input', 'capture-photo-input']) $(inputId).addEventListener('change', event => {
  const file = event.target.files?.[0];
  if (file) {
    if (file.size > 30 * 1024 * 1024) showError('30MB以下の画像を選んでください。');
    else openImage(URL.createObjectURL(file), file.name, true);
  }
  event.target.value = '';
});
$('capture-mode').addEventListener('change', event => changeInputMode(event.target.value));
for (const id of ['camera-profile', 'settings-camera-profile']) {
  $(id).replaceChildren(...CAMERA_PROFILES.map(profile => {
    const option = document.createElement('option');
    option.value = profile.id;
    option.textContent = profile.label;
    return option;
  }));
  $(id).addEventListener('change', event => changeCameraProfile(event.target.value));
}
$('viewfinder-capture-mode').addEventListener('click', () => changeInputMode(inputMode === 'videoframe' ? 'webgl' : inputMode === 'webgl' ? 'canvas' : supportsVideoFrame() ? 'videoframe' : 'webgl'));
$('intensity').addEventListener('input', event => settingsChanged({ auto: false, lightness: Number(event.target.value) }));
$('viewfinder-intensity').addEventListener('input', event => settingsChanged({ auto: false, lightness: Number(event.target.value) }));
$('viewfinder-auto').addEventListener('click', () => settingsChanged({ auto: true }));
$('auto-threshold').addEventListener('click', () => settingsChanged({ auto: !settings.auto, lightness: Number($('intensity').value) }));
for (const [id, key] of [['area-min', 'areaMin'], ['area-max', 'areaMax']]) {
  for (const suffix of ['', '-number']) $(id + suffix).addEventListener(suffix ? 'change' : 'input', event => {
    const value = Math.max(0, Math.min(AREA_LIMIT, Number(event.target.value)));
    if (!Number.isFinite(value)) { refreshSettings(); return; }
    const patch = { [key]: value };
    if (key === 'areaMin' && value > settings.areaMax) patch.areaMax = value;
    if (key === 'areaMax' && value < settings.areaMin) patch.areaMin = value;
    settingsChanged(patch);
  });
}
for (const [name, key] of [['min', 'areaMin'], ['max', 'areaMax']]) {
  const input = $('viewfinder-area-' + name);
  const selectHandle = () => { $('viewfinder-area-range').dataset.active = name; };
  input.addEventListener('focus', selectHandle);
  input.addEventListener('pointerdown', selectHandle);
  input.addEventListener('input', event => {
    const value = Number(event.target.value);
    settingsChanged({ [key]: name === 'min' ? Math.min(value, settings.areaMax) : Math.max(value, settings.areaMin) });
  });
}
$('viewfinder-area-range').addEventListener('pointerdown', event => {
  if (event.target instanceof HTMLInputElement) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const value = Math.round(Math.max(0, Math.min(1, (event.clientX - rect.left - 22) / Math.max(1, rect.width - 44))) * AREA_LIMIT);
  const lowerDistance = Math.abs(value - settings.areaMin);
  const upperDistance = Math.abs(value - settings.areaMax);
  const name = lowerDistance === upperDistance ? (value >= settings.areaMax ? 'max' : 'min') : (lowerDistance < upperDistance ? 'min' : 'max');
  const input = $('viewfinder-area-' + name);
  input.focus({ preventScroll: true });
  settingsChanged(name === 'min' ? { areaMin: Math.min(value, settings.areaMax) } : { areaMax: Math.max(value, settings.areaMin) });
});
for (const [id, key] of [['edge-color', 'edgeColor'], ['count-color', 'countColor']]) $(id).addEventListener('input', event => settingsChanged({ [key]: event.target.value }));
for (const [id, key] of [['edge-opacity', 'edgeOpacity'], ['count-opacity', 'countOpacity']]) $(id).addEventListener('input', event => settingsChanged({ [key]: Number(event.target.value) / 100 }));
$('reset-settings').addEventListener('click', () => {
  clearError();
  settingsChanged({ ...DEFAULTS });
  say('明るさ、面積、色を初期値に戻しました。');
});
for (const [button, panel] of [['toggle-count', 'count-panel'], ['toggle-controls', 'controls-panel']]) $(button).addEventListener('click', () => {
  $(panel).hidden = !$(panel).hidden;
  $(button).setAttribute('aria-pressed', String(!$(panel).hidden));
});
$('stage').addEventListener('click', event => {
  if (output.hidden) return;
  const bounds = $('stage').getBoundingClientRect();
  const fraction = (event.clientY - bounds.top) / bounds.height;
  if (viewfinder.active) {
    if (fraction < 0.5) $('toggle-count').click();
    else viewfinder.toggleControls();
  } else {
    if (fraction < 0.28) $('toggle-count').click();
    else if (fraction > 0.75) $('toggle-controls').click();
  }
});
for (const name of ['settings', 'help']) {
  const dialog = $(name + '-dialog');
  $(name + '-button').addEventListener('click', () => dialog.showModal());
  $(name + '-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close(); } });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && (stream || $('start-camera').disabled)) {
    stopCamera();
    say('他の画面へ切り替えたためカメラを停止しました。「カメラを開始」で再開できます。');
  } else if (!document.hidden && navigator.onLine) serviceWorkerRegistration?.update().catch(() => {});
});
window.addEventListener('pagehide', () => { stopCamera({ preserve: false }); });
function cameraOrientationChanged() {
  resetVideoFrameOrientation(video);
  if (source !== video) return;
  lastDirectFrame = null;
  epoch += 1;
  invalidateCount();
  requestAnalysis();
}
if (screen.orientation?.addEventListener) screen.orientation.addEventListener('change', cameraOrientationChanged);
else window.addEventListener('orientationchange', cameraOrientationChanged);

function checkOffline() {
  const active = navigator.serviceWorker?.controller || serviceWorkerRegistration?.active;
  active?.postMessage({ type: 'CHECK_OFFLINE' });
}
async function setupOffline() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    $('offline-status').textContent = 'オフライン対応にはHTTPSで開いてください';
    return;
  }
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'OFFLINE_STATUS') {
      $('offline-status').textContent = event.data.ready ? (navigator.onLine ? 'オフラインで利用できます' : 'オフラインで動作中') : 'オフラインの準備が完了していません';
      $('offline-status').dataset.ready = String(event.data.ready);
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (applyingUpdate) location.reload();
    else checkOffline();
  });
  try {
    const registration = await navigator.serviceWorker.register(new URL('sw.js', ROOT), { scope: ROOT.pathname, updateViaCache: 'none' });
    serviceWorkerRegistration = registration;
    const notifyUpdate = () => { if (registration.waiting && navigator.serviceWorker.controller) $('update-button').hidden = false; };
    notifyUpdate();
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed') {
          notifyUpdate();
          navigator.serviceWorker.ready.then(checkOffline);
        } else if (installing.state === 'redundant') $('offline-status').textContent = '保存を完了できませんでした。通信できる状態で開き直してください';
      });
    });
    navigator.serviceWorker.ready.then(checkOffline);
    setTimeout(() => {
      if ($('offline-status').dataset.ready !== 'true') $('offline-status').textContent = 'オフライン用ファイルを準備中です。初回は通信が必要です';
    }, 15000);
  } catch {
    $('offline-status').textContent = 'オフライン用の保存ができませんでした。オンラインでご利用ください';
  }
}
$('update-button').addEventListener('click', () => {
  if (stream) { say('更新前にカメラを停止してください。設定は保存されます。'); return; }
  const waiting = serviceWorkerRegistration?.waiting;
  if (!waiting) { $('update-button').hidden = true; return; }
  applyingUpdate = true;
  $('update-button').disabled = true;
  waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
});
window.addEventListener('online', () => { checkOffline(); serviceWorkerRegistration?.update().catch(() => {}); });
window.addEventListener('offline', checkOffline);
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault(); deferredInstall = event; $('install-button').hidden = false;
});
$('install-button').addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null; $('install-button').hidden = true;
});
window.addEventListener('appinstalled', () => { deferredInstall = null; $('install-button').hidden = true; });

refreshSettings();
refreshInputMode();
setupSharing();
setupOffline();
