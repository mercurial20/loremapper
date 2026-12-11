import { fbm } from '../core/math';
import { BIOME_CHANNELS } from '../core/planet';
import { biomeWeights } from './gen/climate';
import { DRY_LAND, NO_WATER } from './TerrainModel';

/*
 * A map of a region of the real Earth, as the app holds one ready: its file (made by
 * scripts/build-real-world.mjs) read into a map's layers. The file holds the heights, the waters,
 * the climate, the rivers and the summits; what grows there is worked out from the climate and
 * the heights, by the rules the generators use.
 */

export interface RealRiver {
  points: [number, number][];
  /** Discharge at its mouth, m³/s. */
  q: number;
  /** Where it ends: in the sea or a lake, over the map's edge, or in another river (its place in the list). */
  end: 'water' | 'edge' | number;
  name?: { en: string; ru: string };
}

export interface RealSummit {
  /** Its cell. */
  x: number;
  y: number;
  /** Its height, metres. */
  m: number;
  en: string;
  ru: string;
}

interface Climate {
  w: number;
  h: number;
  /** The year's mean temperature as it would be at the sea's level, °C; how far the warmest month is over it. */
  mean: number[];
  swing: number[];
  /** Rain, mm a year. */
  rain: number[];
  /** How dry the summer is, 0..1. */
  dry: number[];
}

export interface RealWorldHead {
  version: number;
  W: number;
  H: number;
  cellKm: number;
  /** The latitude of the map's middle, degrees. */
  lat: number;
  /** The packed planes' length, bytes. */
  packed: number;
  /** The waters with a level of their own; the waters plane names them from 2 up. */
  lakes: { name: string; level: number }[];
  climate: Climate;
  rivers: RealRiver[];
  peaks: RealSummit[];
  /** Land that rivers are led over by canals (the Nile's delta, Mesopotamia): its outlines, in cells. */
  green?: [x: number, y: number][][];
}

export interface RealWorld {
  head: RealWorldHead;
  height: Float32Array<ArrayBuffer>;
  lake: Float32Array<ArrayBuffer>;
  biome: Uint8Array<ArrayBuffer>;
}

const SEA = 1;
const DRY = 255;

/** Heights are kept in steps: a metre on low ground and shoals, 3 m up the mountains, 10 m in the deep. */
const metres = (q: number) => (q > 300 ? 300 + 3 * (q - 300) : q < -60 ? -60 + 10 * (q + 60) : q);

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function parseRealWorld(file: ArrayBuffer): Promise<RealWorld> {
  const n = new DataView(file).getUint32(0, true);
  if (n > file.byteLength - 4) throw new Error('not a map of a real region');
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, n))) as RealWorldHead;
  if (head.version !== 1) throw new Error('not a map of a real region');
  const N = head.W * head.H;
  const planes = await inflate(new Uint8Array(file, 4 + n, head.packed));
  if (planes.length !== 3 * N) throw new Error('the map of the region is incomplete');
  const water = planes.subarray(2 * N);
  const height = heights(head, planes);
  const lake = new Float32Array(N).fill(NO_WATER);
  for (let k = 0; k < N; k++) {
    const w = water[k];
    if (w === DRY) lake[k] = DRY_LAND;
    else if (w > SEA) lake[k] = head.lakes[w - 2].level;
  }
  // (the steps heights are kept in would tell a summit a metre off)
  for (const p of head.peaks) height[p.y * head.W + p.x] = p.m;
  return { head, height, lake, biome: biomes(head, height, water) };
}

/** Each height was kept as its difference from what its neighbours to the left and above lead one to expect. */
function heights({ W, H }: RealWorldHead, planes: Uint8Array): Float32Array<ArrayBuffer> {
  const N = W * H;
  const q = new Int16Array(N);
  const out = new Float32Array(N);
  for (let k = 0, y = 0; y < H; y++)
    for (let x = 0; x < W; x++, k++) {
      const a = x ? q[k - 1] : y ? q[k - W] : 0;
      const b = y ? q[k - W] : a;
      const c = x && y ? q[k - W - 1] : a;
      const guess = c >= Math.max(a, b) ? Math.min(a, b) : c <= Math.min(a, b) ? Math.max(a, b) : a + b - c;
      const z = planes[k] | (planes[N + k] << 8);
      q[k] = guess + (z & 1 ? -((z + 1) >> 1) : z >> 1);
      out[k] = metres(q[k]);
    }
  return out;
}

/** How near a great river each of the half grid's cells is, or how far within land watered by canals, 0..1: the ground by which a valley is green in a desert. */
function watered({ W, H, cellKm, rivers, green }: RealWorldHead): Float32Array {
  const w = W / 2;
  const h = H / 2;
  const out = new Float32Array(w * h);
  for (const r of rivers) {
    if (r.q < 100) continue;
    const reach = Math.max(1.5, Math.min(12, 3 + 0.15 * Math.sqrt(r.q)) / (2 * cellKm));
    for (let i = 1; i < r.points.length; i++) {
      const [x0, y0] = r.points[i - 1];
      const [x1, y1] = r.points[i];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
      for (let s = 0; s <= n; s++) {
        const cx = (x0 + ((x1 - x0) * s) / n) / 2;
        const cy = (y0 + ((y1 - y0) * s) / n) / 2;
        for (let y = Math.max(0, Math.ceil(cy - reach)); y <= Math.min(h - 1, cy + reach); y++)
          for (let x = Math.max(0, Math.ceil(cx - reach)); x <= Math.min(w - 1, cx + reach); x++) {
            const d = Math.hypot(x - cx, y - cy) / reach;
            if (d < 1) out[y * w + x] = Math.max(out[y * w + x], Math.min(1, 2 - 2 * d));
          }
      }
    }
  }
  // (canals' land thins out over the last 25 km, its edge wavering: no field ends along a straight line)
  const fade = 25 / (2 * cellKm);
  for (const ring of green ?? []) {
    const pts = ring.map(([x, y]) => [x / 2, y / 2]);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.max(...ys)); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(w - 1, Math.max(...xs)); x++) {
        let within = false;
        let edge = Infinity;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [ax, ay] = pts[j];
          const [bx, by] = pts[i];
          if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
          const along = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
          edge = Math.min(edge, Math.hypot(ax + along * (bx - ax) - x, ay + along * (by - ay) - y));
        }
        if (!within) continue;
        const waver = fbm((1.6 * x) / fade, (1.6 * y) / fade, 7, 4);
        out[y * w + x] = Math.max(out[y * w + x], smoothstep(0.15, 0.65, edge / fade + 0.9 * (waver - 0.5)));
      }
  }
  return out;
}

const smoothstep = (from: number, to: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The year's mean of what its temperatures are over freezing: they swing about their mean as a sine does. */
const warmYear = (mean: number, swing: number) =>
  mean >= swing ? mean : mean <= -swing ? 0 : (mean * Math.acos(-mean / swing) + Math.sqrt(swing * swing - mean * mean)) / Math.PI;

/** What grows there, at half the map's cells. */
function biomes(head: RealWorldHead, height: Float32Array, water: Uint8Array): Uint8Array<ArrayBuffer> {
  const { W, H, cellKm, climate } = head;
  const river = watered(head);
  const w = W / 2;
  const h = H / 2;
  const out = new Uint8Array(w * h * BIOME_CHANNELS);
  const weights = new Float32Array(BIOME_CHANNELS);
  // how warm the warmest month must be for woods, °C: no taiga on the tundra of the north; the south's beeches bear less
  const woods = head.lat < 0 ? 9.5 : 12.2;
  const at = (field: number[], x: number, y: number) => {
    const gx = Math.min(climate.w - 1.001, (x / W) * (climate.w - 1));
    const gy = Math.min(climate.h - 1.001, (y / H) * (climate.h - 1));
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const u = gx - i;
    const v = gy - j;
    const k = j * climate.w + i;
    return (field[k] * (1 - u) + field[k + 1] * u) * (1 - v) + (field[k + climate.w] * (1 - u) + field[k + climate.w + 1] * u) * v;
  };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i * 2;
      const y = j * 2;
      const k = y * W + x;
      if (water[k] === SEA) continue;
      const elev = height[k];
      const left = height[k - (x > 1 ? 2 : 0)];
      const right = height[k + (x < W - 2 ? 2 : 0)];
      const above = height[k - (y > 1 ? 2 * W : 0)];
      const below = height[k + (y < H - 2 ? 2 * W : 0)];
      const slope = Math.hypot(right - left, below - above) / (4 * cellKm);
      const t = at(climate.mean, x, y) - (6.5 * elev) / 1000;
      // Rain against what the summer's warmth would take up (Holdridge's 59 mm for each degree of the
      // months above freezing), as the generators' rules count moisture; a drought in summer tells more on high, cold ground,
      // whose trees have that season alone to grow in.
      const swing = at(climate.swing, x, y);
      const summer = t + swing;
      // (on high ground, under a thin air, the sun dries more than the warmth tells: the Altiplano, the Armenian highland)
      const warmth = Math.max(0.5, warmYear(t, swing)) * (1 + (0.25 * Math.max(0, elev - 1000)) / 1000);
      // (the woods' bound in the north is the summer's warmth, not the year's mean: the taiga stands where
      // the year is far under freezing. Up a mountain the mean tells it well enough)
      const over = summer - woods;
      const bound = over > -1 ? Math.min(5, 2 * over - 1) : over > -6 ? -3 + 0.4 * (over + 1) : -5 + 1.3 * (over + 6);
      const cold = over > 1 ? Math.max(t, bound) : bound;
      // (nor is there ice on the bare ranges of Yakutia, whose short summer melts all the little snow of its winter)
      const heights = Math.max(t, Math.min(-4, bound));
      const felt = cold + (heights - cold) * Math.min(1, Math.max(0, (elev - 800) / 700));
      const rain = at(climate.rain, x, y);
      const dry = at(climate.dry, x, y) * (1 + Math.min(1, Math.max(0, elev) / 2000));
      // (deep in a continent, of hot summers and hard winters, the steppe begins at rain that elsewhere grows woods)
      const moist = Math.min(2, (rain / (85 * warmth)) * (1 - 0.3 * smoothstep(13, 18, swing) * smoothstep(-4, 0, t)));
      // (no fields in the rainforest of itself: where it is hot and wet, and no season is cool)
      const tilled = 1 - Math.min(1, Math.max(0, (t - 21) / 3)) * Math.min(1, Math.max(0, (moist - 0.6) / 0.15));
      biomeWeights({ t: felt, r: moist / (1.25 - 0.5 * Math.min(1, Math.max(0, felt / 30))), elev, slope, flow: 0, river: 0.45 * tilled, bigRiver: river[j * w + i], coast: 100 / Math.max(0.05, tilled), patch: 0.5, dry }, weights);
      for (let c = 0; c < BIOME_CHANNELS; c++) out[(j * w + i) * BIOME_CHANNELS + c] = Math.round(255 * weights[c]);
    }
  return out;
}
