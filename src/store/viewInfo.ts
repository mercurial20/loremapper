import { CACHE_SIZES, DEFAULT_CACHE, detailCache } from '../terrain/detailCache';
import { create } from 'zustand';

/** Camera readout for the status bar & scale bar (updated at most once a frame). */
export interface ViewInfo {
  zoom: number;
  centerX: number;
  centerY: number;
  viewW: number;
  viewH: number;
}
export const useViewInfo = create<ViewInfo>(() => ({ zoom: 1, centerX: 0, centerY: 0, viewW: 1, viewH: 1 }));

/**
 * The fine land in view (an experiment, see editor/fineLand.ts): whether the map's shore is drawn
 * from fine tiles of data, and what they cost.
 */
export interface FineInfo {
  on: boolean;
  /** The level in view (0: none; level L has 2^L fine cells to a cell of the map), and a fine cell's breadth, m. */
  level: number;
  cellM: number;
  /** Tiles kept, the mean time one took to make (ms), and the memory they take (MB). */
  tiles: number;
  tileMs: number;
  megabytes: number;
}
export const useFineInfo = create<FineInfo>(() => ({ on: true, level: 0, cellM: 0, tiles: 0, tileMs: 0, megabytes: 0 }));

/** How the map is drawn close up. The Display panel holds the close-up look, the current and how far buildings stand up. */
export interface DrawProbes {
  /** Relief first: under forest and snow the slope's light and shade are given more weight (see the terrain shader, `uCoverRelief`). */
  coverRelief: boolean;
  /** Cover by zoom: a forest's glades from the middle distance, trees of their true size close up (`uCoverDetail`). */
  coverDetail: boolean;
  /** The drawings the things of the land are drawn with close up: gouache (leaf dabs, no outline) or ink (washes under a pen line: the simple one). */
  coverSet: 'gouache' | 'ink';
  /** The rivers' current runs: close up, the strokes of the current are carried downstream (the map is then drawn again and again while a river is in view). */
  waterFlow: boolean;
  /** Vertical metres shown per metre of height. Zero keeps the overhead meshes. */
  buildingRise: number;
  cacheMiB: number;
}
/** Display preferences kept in this browser. */
const CACHE_KEY = 'loremapper.detailCacheMiB';
const LOOK_KEY = 'loremapper.closeUpLook';
const FLOW_KEY = 'loremapper.riverCurrent';
const kept = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
// Only overrides are kept locally. Zero is an explicit overhead view.
const DEFAULT_BUILDING_RISE = 0.5;
const riseKey = (map: string) => `loremapper.buildingRise.${map}`;
export function buildingRiseOf(map: string) {
  const saved = kept(riseKey(map));
  if (!saved?.trim()) return DEFAULT_BUILDING_RISE;
  const value = Number(saved);
  return value >= 0 && value <= 1 ? value : DEFAULT_BUILDING_RISE;
}

export function keepBuildingRise(map: string, value: number | null) {
  try {
    if (value === null || value === DEFAULT_BUILDING_RISE) localStorage.removeItem(riseKey(map));
    else localStorage.setItem(riseKey(map), String(value));
  } catch { /* the live setting still works without browser storage */ }
}

const cacheMiB = CACHE_SIZES.find((size) => size === Number(kept(CACHE_KEY))) ?? DEFAULT_CACHE;
detailCache.resize(cacheMiB * 1024 ** 2);
export const useDrawProbes = create<DrawProbes>(() => ({ cacheMiB, buildingRise: DEFAULT_BUILDING_RISE, coverRelief: true, coverDetail: true, coverSet: kept(LOOK_KEY) === 'ink' ? 'ink' : 'gouache', waterFlow: kept(FLOW_KEY) !== 'off' }));
useDrawProbes.subscribe((s, was) => {
  if (s.cacheMiB !== was.cacheMiB) detailCache.resize(s.cacheMiB * 1024 ** 2);
  try {
    if (s.cacheMiB !== was.cacheMiB) localStorage.setItem(CACHE_KEY, String(s.cacheMiB));
    if (s.coverSet !== was.coverSet) localStorage.setItem(LOOK_KEY, s.coverSet);
    if (s.waterFlow !== was.waterFlow) localStorage.setItem(FLOW_KEY, s.waterFlow ? 'on' : 'off');
  } catch {
    // (no storage, as in a private window: the choice lasts the session)
  }
});
