export const AREA_LIMIT = 9000;
export const DEFAULTS = Object.freeze({
  auto: true, lightness: 128, areaMin: 0, areaMax: AREA_LIMIT,
  edgeColor: '#30df9c', edgeOpacity: 1, countColor: '#ffffff', countOpacity: 1,
  resolution: '1280',
});
export const SETTINGS_KEY = 'cellcounter-web:settings:v1';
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
    resolution: ['native', '1920', '1280', '960'].includes(value.resolution) ? value.resolution : DEFAULTS.resolution,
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

export function frameDimensions(width, height, resolution) {
  if (!(width > 0 && height > 0) || !Number.isFinite(width + height)) throw new Error('画像サイズを取得できません。');
  const limit = resolution === 'native' ? Infinity : Number(resolution);
  const ratio = Math.min(1, limit / Math.max(width, height));
  const result = { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
  if (result.width * result.height > 12000000) throw new Error('画像が大きすぎます。「解析サイズ」を1920px以下にしてください。');
  return result;
}
