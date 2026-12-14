export const AREA_LIMIT = 9000;
// Bound canvas and WASM memory on mobile; use all available pixels below this limit.
export const MAX_ANALYSIS_EDGE = 1920;
export const DEFAULTS = Object.freeze({
  auto: true, lightness: 128, areaMin: 0, areaMax: AREA_LIMIT,
  edgeColor: '#30df9c', edgeOpacity: 1, countColor: '#ffffff', countOpacity: 1,
});
export const SETTINGS_KEY = 'cellcounter-web:camera-test:settings:v1';
const clamp = (value, fallback, min, max) => typeof value === 'number' && Number.isFinite(value)
  ? Math.min(max, Math.max(min, value)) : fallback;
const color = (value, fallback) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;

export function normalizeSettings(value = {}) {
  if (!value || typeof value !== 'object') value = {};
  const result = {
    auto: typeof value.auto === 'boolean' ? value.auto : DEFAULTS.auto,
    lightness: Math.round(clamp(value.lightness, DEFAULTS.lightness, 0, 255)),
    areaMin: Math.round(clamp(value.areaMin, DEFAULTS.areaMin, 0, AREA_LIMIT)),
    areaMax: Math.round(clamp(value.areaMax, DEFAULTS.areaMax, 0, AREA_LIMIT)),
    edgeColor: color(value.edgeColor, DEFAULTS.edgeColor),
    edgeOpacity: clamp(value.edgeOpacity, DEFAULTS.edgeOpacity, 0, 1),
    countColor: color(value.countColor, DEFAULTS.countColor),
    countOpacity: clamp(value.countOpacity, DEFAULTS.countOpacity, 0, 1),
  };
  if (result.areaMin > result.areaMax) [result.areaMin, result.areaMax] = [result.areaMax, result.areaMin];
  return result;
}

export function readSettings(storage) {
  try { return normalizeSettings(JSON.parse(storage.getItem(SETTINGS_KEY) || '{}')); }
  catch { return { ...DEFAULTS }; }
}

export function writeSettings(storage, settings) {
  try { storage.setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(settings))); return true; }
  catch { return false; }
}

export function frameDimensions(width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error('画像サイズを取得できません。');
  }
  const ratio = Math.min(1, MAX_ANALYSIS_EDGE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}
