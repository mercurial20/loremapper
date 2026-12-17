import { formatNumber, t } from '../i18n';

/**
 * Display units. Everything in the model stays in canonical units — km for
 * distances, km² for areas, metres for heights — and is converted only for
 * display and input, so switching units never changes a map.
 */
export type Units = 'metric' | 'imperial';

export const KM_PER_MI = 1.609344;
export const FT_PER_M = 1 / 0.3048;
const MI2_PER_KM2 = 1 / (KM_PER_MI * KM_PER_MI);
const FT2_PER_KM2 = 1e6 * FT_PER_M * FT_PER_M;

const num = formatNumber;

/** A ground distance: m / km, or ft / mi, chosen by magnitude. */
export function formatLength(km: number, u: Units): string {
  if (u === 'imperial') {
    const mi = km / KM_PER_MI;
    // (close up a pixel is a fraction of a foot)
    if (mi < 0.2) return `${num(km * 1000 * FT_PER_M, km * 1000 * FT_PER_M < 1 ? 2 : 0)} ${t('ft')}`;
    if (mi < 10) return `${num(mi, 1)} ${t('mi')}`;
    return `${num(mi)} ${t('mi')}`;
  }
  // (close up a pixel is a fraction of a metre)
  if (km < 0.001) return `${num(km * 1000, 2)} ${t('m')}`;
  if (km < 1) return `${num(km * 1000)} ${t('m')}`;
  if (km < 10) return `${num(km, 1)} ${t('km')}`;
  return `${num(km)} ${t('km')}`;
}

/** An area: km² or mi² (m² / acres-free: small areas still use km² / mi² with decimals). */
export function formatArea(km2: number, u: Units): string {
  const v = u === 'imperial' ? km2 * MI2_PER_KM2 : km2;
  const unit = u === 'imperial' ? t('mi²') : t('km²');
  if (v >= 1e6) return t('{n}M {unit}', { n: num(v / 1e6, v >= 1e7 ? 1 : 2), unit });
  if (v >= 100) return `${num(v)} ${unit}`;
  if (v >= 1) return `${num(v, 1)} ${unit}`;
  // (an islet, a pond: in metres or feet)
  if (km2 < 0.1) return u === 'imperial' ? `${num(km2 * FT2_PER_KM2)} ${t('ft²')}` : `${num(km2 * 1e6)} ${t('m²')}`;
  return `${num(v, 3)} ${unit}`;
}

/** A height or depth: metres or feet. */
export function formatHeight(m: number, u: Units, digits = 0): string {
  return u === 'imperial' ? `${num(m * FT_PER_M, digits)} ${t('ft')}` : `${num(m, digits)} ${t('m')}`;
}

/** A stored volume in cubic metres. Switch to cubic km or miles for large lakes. */
export function formatVolume(m3: number, u: Units): string {
  const v = u === 'imperial' ? m3 / (KM_PER_MI * 1000) ** 3 : m3 / 1e9;
  if (v >= 0.01) return num(v, v >= 1 ? 2 : 3) + ' ' + (u === 'imperial' ? t('mi³') : t('km³'));
  return u === 'imperial' ? num(m3 * FT_PER_M ** 3) + ' ' + t('ft³') : num(m3) + ' ' + t('m³');
}

export function formatSpeed(ms: number, u: Units): string {
  return u === 'imperial' ? num(ms * FT_PER_M, 2) + ' ' + t('ft/s') : num(ms, 2) + ' ' + t('m/s');
}

/** A discharge (water flowing by): m³/s, or ft³/s. */
export function formatFlow(m3s: number, u: Units): string {
  const v = u === 'imperial' ? m3s * FT_PER_M ** 3 : m3s;
  const unit = u === 'imperial' ? t('ft³/s') : t('m³/s');
  return `${num(v, v < 10 ? 1 : 0)} ${unit}`;
}

// ---- numeric inputs: show converted values, store canonical ones

export const lengthUnit = (u: Units) => (u === 'imperial' ? t('mi') : t('km'));
export const heightUnit = (u: Units) => (u === 'imperial' ? t('ft') : t('m'));
export const kmToDisplay = (km: number, u: Units) => (u === 'imperial' ? km / KM_PER_MI : km);
export const displayToKm = (v: number, u: Units) => (u === 'imperial' ? v * KM_PER_MI : v);
export const mToDisplay = (m: number, u: Units) => (u === 'imperial' ? m * FT_PER_M : m);
export const displayToM = (v: number, u: Units) => (u === 'imperial' ? v / FT_PER_M : v);

/** Latitude and longitude, e.g. "54.84° N, 66.09° E". */
export function formatLatLon(lat: number, lon: number): string {
  // decimal commas (45,12°) need another separator between the two
  return t('{lat}, {lon}', { lat: `${num(Math.abs(lat), 2)}° ${lat >= 0 ? t('N') : t('S')}`, lon: `${num(Math.abs(lon), 2)}° ${lon >= 0 ? t('E') : t('W')}` });
}

/** Position on a flat map, from its top-left corner. */
export function formatPosition(xKm: number, yKm: number, u: Units): string {
  const f = (km: number) => {
    const v = kmToDisplay(km, u);
    return num(v, v < 100 ? 1 : 0);
  };
  return `${f(xKm)} × ${f(yKm)} ${lengthUnit(u)}`;
}
