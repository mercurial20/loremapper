import type { DrawnDoc, DrawnLayer, DrawnView } from './types';

/*
 * The layers of a drawn map, as a world's map has them: each is shown or hidden by a switch of
 * the map's view, and those a brush or a pen draws on may be locked against change.
 */

/** Top to bottom, as they lie on the map. */
export const LAYERS: DrawnLayer[] = ['fog', 'labels', 'drawings', 'places', 'roads', 'rivers', 'borders', 'trees', 'biomes', 'ground'];

/** The switch of the view each is shown by; the ground has none: it is the map. */
export const SHOWN_BY: Partial<Record<DrawnLayer, keyof DrawnView & ('fog' | 'labels' | 'drawings' | 'places' | 'roads' | 'rivers' | 'borders' | 'trees' | 'biomes')>> = {
  fog: 'fog',
  labels: 'labels',
  drawings: 'drawings',
  places: 'places',
  roads: 'roads',
  rivers: 'rivers',
  borders: 'borders',
  trees: 'trees',
  biomes: 'biomes',
};

/** Those that may be locked: the same as a world's map locks (its fog, roads, rivers, biomes and relief). */
export const LOCKABLE: DrawnLayer[] = ['fog', 'roads', 'rivers', 'biomes', 'ground'];

export const isLocked = (d: Pick<DrawnDoc, 'locks'>, l: DrawnLayer): boolean => !!d.locks?.includes(l);

/** The map with a layer locked or not. */
export const withLock = (d: DrawnDoc, l: DrawnLayer, on: boolean): DrawnDoc => ({ ...d, locks: on ? [...new Set([...(d.locks ?? []), l])] : (d.locks ?? []).filter((x) => x !== l) });
