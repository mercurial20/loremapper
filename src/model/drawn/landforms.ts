import { hash2 } from '../../core/math';
import type { BiomeStroke, DrawnDoc, DrawnLine, GroundStroke, Pt, Stamp } from './types';

/*
 * Landforms that are part of the ground and no picture on it: a crater is a rim (a slope, see
 * DrawnLine), the stone its floor is of, and the water or the lava in it. So it is as true from
 * near as from afar, a road may go down into it, trees keep off its slopes, and each part of it
 * can be changed as any other.
 */

/** What a landform adds to a map. */
export interface Landform {
  ground: GroundStroke[];
  cover: BiomeStroke[];
  lines: DrawnLine[];
}

/** The pack's drawings that stand for such landforms in the panel: set down, they become ground. */
const CRATERS: Record<string, 'bare' | 'lake' | 'lava'> = { crater: 'bare', 'crater-lake': 'lake', 'crater-lava': 'lava' };
export const isLandform = (art: string) => art in CRATERS;

/** A ring about a point, a little out of round. */
function ringOf([x, y]: Pt, r: number, seed: number, uneven: number, n = 18): Pt[] {
  return Array.from({ length: n }, (_, i): Pt => {
    const a = (i / n) * Math.PI * 2;
    const k = r * (1 + uneven * (0.6 * Math.sin(a * 2 + seed) + 0.4 * Math.sin(a * 3 + seed * 1.7) + 0.9 * (hash2(i + 3, seed) - 0.5)));
    return [x + Math.cos(a) * k, y + Math.sin(a) * k];
  });
}

/** A crater about a point, `r` metres from its middle to its rim. `id` begins the ids of its parts. */
export function craterOf(id: string, at: Pt, r: number, holds: 'bare' | 'lake' | 'lava', seed: number): Landform {
  const s = Math.floor(seed) % 9973;
  const rim: DrawnLine = { id: `${id}.rim`, kind: 'slope', pts: ringOf(at, r, s, 0.055), width: r * 0.42, wind: 0.12, closed: true, both: true };
  const floor: BiomeStroke = { id: `${id}.floor`, biome: holds === 'lava' ? 'ash' : 'rocky', ring: true, r: r * 0.22, pts: ringOf(at, r * 1.02, s, 0.055), density: 0.5 };
  const within = ringOf([at[0], at[1] + r * 0.02], r * (holds === 'lake' ? 0.6 : 0.46), s + 5, 0.12, 14);
  return {
    ground: holds === 'lake' ? [{ id: `${id}.lake`, kind: 'water', ring: true, r: r * 0.16, rough: 0.35, pts: within }] : [],
    cover: holds === 'lava' ? [floor, { id: `${id}.lava`, biome: 'lava', ring: true, r: r * 0.1, pts: within, density: 0 }] : [floor],
    lines: [rim],
  };
}

/** The landform that a drawing of the pack stands for, as large as the drawing would be; null: it is a drawing. */
export function landformOf(v: Stamp): Landform | null {
  const holds = CRATERS[v.art];
  // (the drawings were three times as broad as their crater is deep: half their height to the rim)
  return holds ? craterOf(v.id, [v.x, v.y], v.size * 0.56, holds, v.variant + 1) : null;
}

/** What landforms are laid on. */
type Laid = Pick<DrawnDoc, 'ground' | 'cover' | 'lines'>;
/** A map with some landforms laid on it. */
export function withLandforms<T extends Laid>(d: T, all: Landform[]): T {
  if (!all.length) return d;
  return { ...d, ground: [...d.ground, ...all.flatMap((f) => f.ground)], cover: [...d.cover, ...all.flatMap((f) => f.cover)], lines: { ...d.lines, ...Object.fromEntries(all.flatMap((f) => f.lines).map((l) => [l.id, l])) } };
}

/** A map of an older format: its craters were drawings. */
export function readLandforms<T extends Laid & Pick<DrawnDoc, 'stamps'>>(d: T): T {
  const forms = Object.values(d.stamps).flatMap((s) => landformOf(s) ?? []);
  return forms.length ? { ...withLandforms(d, forms), stamps: Object.fromEntries(Object.entries(d.stamps).filter(([, s]) => !isLandform(s.art))) } : d;
}

/** The ground that a mountain's drawing covers: what it stands on and what is seen of it from near, when the drawing has grown past the view and is gone. */
const FOOTING: Record<string, string> = { mountain: 'rocky', peak: 'rocky', crag: 'rocky', volcano: 'ash', 'crag-basalt': 'basalt' };
/** From how many css pixels of its height a drawing has its own ground under it: before it begins to fade. */
const FOOTED = 420;

/** The stone under the mountains that are drawn larger than `FOOTED` at a scale and lie by a window, as strokes over the map's own. */
export function footings(doc: Pick<DrawnDoc, 'stamps'>, css: number, win: { x0: number; y0: number; x1: number; y1: number }): BiomeStroke[] {
  const out: BiomeStroke[] = [];
  for (const id in doc.stamps) {
    const s = doc.stamps[id];
    const biome = FOOTING[s.art];
    if (!biome || s.size / css < FOOTED || s.x + s.size < win.x0 || s.x - s.size > win.x1 || s.y + s.size * 0.4 < win.y0 || s.y - s.size > win.y1) continue;
    const pts = ringOf([0, 0], 1, s.variant + 2, 0.1).map(([x, y]): Pt => [s.x + x * s.size * 0.56, s.y - s.size * 0.2 + y * s.size * 0.3]);
    out.push({ id: `${id}.foot`, biome, ring: true, r: s.size * 0.12, pts, density: 1 });
  }
  return out;
}
