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

/** Experiments that change how the map is drawn, switched from the status bar. */
export interface DrawProbes {
  /** Relief first: under forest and snow the slope's light and shade are given more weight (see the terrain shader, `uCoverRelief`). */
  coverRelief: boolean;
  /** Cover by zoom: a forest's glades from the middle distance, trees of their true size close up (`uCoverDetail`). */
  coverDetail: boolean;
  /** The drawings the things of the land are drawn with close up: gouache (leaf dabs, no outline) or ink (washes under a pen line: the simple one). */
  coverSet: 'gouache' | 'ink';
  /** The rivers' current runs: close up, the strokes of the current are carried downstream (the map is then drawn again and again while a river is in view). */
  waterFlow: boolean;
}
export const useDrawProbes = create<DrawProbes>(() => ({ coverRelief: true, coverDetail: true, coverSet: 'gouache', waterFlow: true }));
