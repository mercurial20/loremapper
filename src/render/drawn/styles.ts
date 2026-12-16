import type { RoofCover } from '../../model/buildings';
import { W_ } from '../../i18n/drawn';
import type { DrawnStyleId } from '../../model/drawn/types';

/*
 * How a drawn map looks. A style is its paper, its water and its pen, and how it colours the
 * drawings of the pack; the drawings themselves are the pack's (public/drawn/<pack>/pack.json),
 * and a style with none of its own shows the chronicle's in its colours.
 */

export type Rgb = [number, number, number];

export interface DrawnStyle {
  id: DrawnStyleId;
  name: string;
  help: string;
  /** Around the sheet. */
  desk: string;
  /** The land's paper and the water: a texture of the pack and what it is coloured towards. */
  land: { texture: string | null; color: Rgb; amount: number };
  water: { texture: string | null; color: Rgb; amount: number; shallow: Rgb; shallowAt: number };
  ink: string;
  /** The shore: its line (css pixels), the lines of ripples off it, the burnt edge inside it. */
  shore: { width: number; ripples: number[]; rippleInk: Rgb; burn: number; burnInk: Rgb };
  river: string;
  road: string;
  roadFill: string;
  border: string;
  biome: number;
  /** How much the sheet's own light and shade differ from place to place. */
  shade: number;
  /** The pack's drawings coloured: saturation, light, and a tint with its amount. */
  art: { saturate: number; light: number; tint: Rgb; amount: number };
  roofs: Record<RoofCover, string[]>;
  /** The fog of war: its tops and its hollows. */
  fog: [light: Rgb, shade: Rgb];
  walls: { light: string; shade: string };
  label: Record<'land' | 'water' | 'place' | 'note', { color: string; halo: string }>;
}

const ROOFS: Record<RoofCover, string[]> = {
  tile: ['#b4573d', '#a64b35', '#c0694a', '#9b4835', '#bb7350', '#a85d45'],
  thatch: ['#cda95f', '#bf984d', '#d8b870', '#b58e48', '#c9a35a', '#a98544'],
  slate: ['#7a888c', '#6a787d', '#8a9698', '#5f6d74', '#808a88', '#707d86'],
  shingle: ['#9a7449', '#8a6540', '#a98355', '#7d5a39', '#937150', '#86683f'],
  turf: ['#8d9457', '#7f874c', '#9ba064', '#747c47', '#8a8f5e', '#808550'],
  canvas: ['#ead9b0', '#dfc898', '#f0e3c0', '#c9794f', '#d9c08c', '#b9564a'],
  clay: ['#d9bb86', '#cfae78', '#e2c795', '#c5a26c', '#d3b482', '#c9a973'],
  plaster: ['#f0e8d2', '#e9dfc5', '#f5eedc', '#e2d6b9', '#ece2ca', '#e6dac0'],
  glaze: ['#4f9a98', '#45898c', '#62a9a2', '#3f7d84', '#579c93', '#4a8f90'],
  felt: ['#ece3cc', '#e2d6ba', '#f2ebd8', '#d8caab', '#e6dbc2', '#dccfb2'],
};
const bright = (by: number): Record<RoofCover, string[]> =>
  Object.fromEntries(
    Object.entries(ROOFS).map(([k, list]) => [
      k,
      list.map((c) => {
        const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
        const m = (v[0] + v[1] + v[2]) / 3;
        return '#' + v.map((x) => Math.max(0, Math.min(255, Math.round((m + (x - m) * by) * 1.03))).toString(16).padStart(2, '0')).join('');
      }),
    ]),
  ) as Record<RoofCover, string[]>;

export const DRAWN_STYLES: Record<DrawnStyleId, DrawnStyle> = {
  chronicle: {
    id: 'chronicle',
    name: W_('Chronicle'),
    help: W_('Old parchment, a pen and thin washes'),
    desk: '#191510',
    land: { texture: 'paper', color: [236, 217, 170], amount: 0.1 },
    water: { texture: 'sea', color: [134, 168, 159], amount: 0.05, shallow: [196, 207, 180], shallowAt: 30 },
    ink: '#3a2717',
    shore: { width: 1.5, ripples: [6, 12.5, 20.5], rippleInk: [62, 100, 98], burn: 0.5, burnInk: [166, 122, 70] },
    river: '#93b1a5',
    road: '#94462c',
    roadFill: '#dcc493',
    border: '#8c2f24',
    biome: 1,
    shade: 0.055,
    art: { saturate: 1, light: 1, tint: [255, 255, 255], amount: 0 },
    fog: [[240, 232, 212], [165, 152, 130]],
    roofs: ROOFS,
    walls: { light: '#eedfbb', shade: '#c3a77b' },
    label: { land: { color: '#3a2717', halo: '#f0e0b6' }, water: { color: '#24494b', halo: '#b9cdbb' }, place: { color: '#2f1f12', halo: '#f3e5c0' }, note: { color: '#6a3322', halo: '#f0e0b6' } },
  },
  atlas: {
    id: 'atlas',
    name: W_('Colour atlas'),
    help: W_('Bright land and a blue sea, as in a storybook'),
    desk: '#0f1a24',
    land: { texture: 'grass', color: [176, 205, 118], amount: 0.45 },
    water: { texture: 'sea', color: [74, 160, 200], amount: 0.72, shallow: [158, 222, 226], shallowAt: 44 },
    ink: '#2a2620',
    shore: { width: 1.3, ripples: [8, 17], rippleInk: [236, 251, 250], burn: 0.75, burnInk: [240, 220, 160] },
    river: '#5fb4d4',
    road: '#7a4d2a',
    roadFill: '#e3c893',
    border: '#b3261e',
    biome: 1.2,
    shade: 0.045,
    art: { saturate: 1.45, light: 1.06, tint: [255, 255, 255], amount: 0 },
    fog: [[230, 233, 238], [154, 163, 178]],
    roofs: bright(1.45),
    walls: { light: '#f7ecd0', shade: '#cdb48a' },
    label: { land: { color: '#26301c', halo: '#f2f6dc' }, water: { color: '#0f4868', halo: '#bfe6ee' }, place: { color: '#201a14', halo: '#fff8e4' }, note: { color: '#6a2c1e', halo: '#fff3da' } },
  },
  plan: {
    id: 'plan',
    name: W_('Technical plan'),
    help: W_('Thin lines on clean paper, colour only where it tells something'),
    desk: '#20262c',
    land: { texture: null, color: [246, 246, 241], amount: 1 },
    water: { texture: null, color: [212, 225, 232], amount: 1, shallow: [226, 235, 239], shallowAt: 18 },
    ink: '#2d3a47',
    shore: { width: 1.1, ripples: [5], rippleInk: [120, 148, 166], burn: 0, burnInk: [0, 0, 0] },
    river: '#c3d6e0',
    road: '#4b5a68',
    roadFill: '#ffffff',
    border: '#c0392b',
    biome: 0.34,
    shade: 0.01,
    art: { saturate: 0.12, light: 1.12, tint: [58, 78, 98], amount: 0.16 },
    fog: [[233, 236, 239], [184, 190, 198]],
    roofs: bright(0.22),
    walls: { light: '#fbfbf8', shade: '#ccd3d8' },
    label: { land: { color: '#2d3a47', halo: '#f6f6f1' }, water: { color: '#3d6379', halo: '#d8e4ea' }, place: { color: '#1f2a34', halo: '#ffffff' }, note: { color: '#8a2f25', halo: '#ffffff' } },
  },
};
