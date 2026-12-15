const PROFILE_KEY = 'cellcounter-web:camera-test:capture-profile:v1';
export const DEFAULT_CAMERA_PROFILE = '4:3-15';
export const CAMERA_PROFILES = Object.freeze([
  { id: '4:3-15', label: '4:3・15fps（試験）', width: 1920, height: 1440, frameRate: 15, aspectRatio: 4 / 3, aspectLabel: '4:3' },
  { id: '16:9-30', label: '16:9・30fps（従来）', width: 1920, height: 1080, frameRate: 30, aspectRatio: 16 / 9, aspectLabel: '16:9' },
  { id: '16:9-15', label: '16:9・15fps', width: 1920, height: 1080, frameRate: 15, aspectRatio: 16 / 9, aspectLabel: '16:9' },
  { id: '4:3-30', label: '4:3・30fps', width: 1920, height: 1440, frameRate: 30, aspectRatio: 4 / 3, aspectLabel: '4:3' },
].map(Object.freeze));

export function cameraProfile(id) {
  return CAMERA_PROFILES.find(profile => profile.id === id) || CAMERA_PROFILES[0];
}

export function readCameraProfile(storage) {
  try { return cameraProfile(storage.getItem(PROFILE_KEY)).id; }
  catch { return DEFAULT_CAMERA_PROFILE; }
}

export function writeCameraProfile(storage, id) {
  try { storage.setItem(PROFILE_KEY, cameraProfile(id).id); return true; }
  catch { return false; }
}

export function cameraConstraints(id, deviceId) {
  const profile = cameraProfile(id);
  // Mobile constraints use the camera's primary (landscape) orientation.
  // Returned settings/video dimensions can be portrait. Both maxima keep the
  // delivered frame within the direct reader's 1920 px analysis limit.
  return {
    audio: false,
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
      width: { ideal: profile.width, max: 1920 },
      height: { ideal: profile.height, max: 1920 },
      aspectRatio: { ideal: profile.aspectRatio },
      frameRate: { ideal: profile.frameRate, max: profile.frameRate },
    },
  };
}

const positiveNumber = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const normalizedRatio = value => value >= 1 ? value : 1 / value;
const ratioMatches = (actual, target) => Math.abs(actual / target - 1) <= 0.01;
const formatNumber = value => String(Math.round(value * 100) / 100);
function aspectLabel(ratio) {
  if (!ratio) return '縦横比不明';
  if (ratioMatches(ratio, 4 / 3)) return '4:3';
  if (ratioMatches(ratio, 16 / 9)) return '16:9';
  return `${formatNumber(ratio)}:1`;
}

export function captureProfileStatus(id, settings) {
  const profile = cameraProfile(id);
  const actual = settings || {};
  const dimensionsKnown = Number.isSafeInteger(actual.width) && actual.width > 0 &&
    Number.isSafeInteger(actual.height) && actual.height > 0;
  const frameRateKnown = positiveNumber(actual.frameRate);
  const dimensionsRatio = dimensionsKnown ? normalizedRatio(actual.width / actual.height) : null;
  const reportedRatio = positiveNumber(actual.aspectRatio) ? normalizedRatio(actual.aspectRatio) : null;
  const ratio = dimensionsRatio || reportedRatio;
  const issues = [];
  let mismatch = false;

  if (ratio && !ratioMatches(ratio, profile.aspectRatio)) {
    mismatch = true;
    issues.push(`${profile.aspectLabel}を要求しましたが、取得した縦横比は${aspectLabel(ratio)}です。`);
  }
  if (dimensionsRatio && reportedRatio && !ratioMatches(dimensionsRatio, reportedRatio)) {
    mismatch = true;
    issues.push('取得サイズとブラウザが報告した縦横比が一致していません。');
  }
  if (frameRateKnown && Math.abs(actual.frameRate - profile.frameRate) > 0.5) {
    mismatch = true;
    issues.push(`${profile.frameRate}fpsを要求しましたが、取得した設定は${formatNumber(actual.frameRate)}fpsです。`);
  }
  if (!dimensionsKnown) issues.push('取得サイズを確認できません。');
  if (!frameRateKnown) issues.push('フレームレートを確認できません。');

  const sizeText = dimensionsKnown ? `${actual.width} × ${actual.height} px` : 'サイズ不明';
  const fpsText = frameRateKnown ? `${formatNumber(actual.frameRate)} fps` : 'fps不明';
  return {
    matches: mismatch ? false : dimensionsKnown && frameRateKnown ? true : null,
    text: `実際の取得: ${sizeText} · ${fpsText} · ${aspectLabel(ratio)}`,
    issues,
  };
}
