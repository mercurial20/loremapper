import { clamp, smoothstep } from '../../core/math';
import { hash } from '../../terrain/cover/forest';
import type { Place3DData } from './sceneData';

/*
 * What grows on the ground about the camera in a place's 3D view: tufts of grass and flowers
 * close by, tussocks, shrubs and stones farther out. Without it the land is a painted sheet:
 * a colour, however grained, that nothing stands on.
 *
 * It is not made for the whole land, which is far too wide, but kept about the camera: the land
 * is told in squares, a square's growth is made when the camera comes near it and let go when it
 * is far, a few squares a frame. What grows at a point is the point's own, so a square made
 * again is the same; it takes the ground's colour there, so grass is the steppe's straw on a
 * steppe and a meadow's green on a meadow, and none grows on water, snow, a road, a plot or
 * under a building. Towards the edge of what is kept it grows small (see COVER_VS), so nothing
 * comes or goes at once.
 */

/** A vertex: place (3), the way its face looks (3), its shade, how much the wind moves it, how much of its colour is the instance's own. */
export const COVER_VERT_STRIDE = 9;
/** One of them: where (3), its size, its turn, its colour (3). */
export const COVER_INST_STRIDE = 8;

export type CoverKind = 'tuft' | 'flower' | 'tussock' | 'shrub' | 'stone';
export const COVER_KINDS: CoverKind[] = ['tuft', 'flower', 'tussock', 'shrub', 'stone'];

/** The two rings kept about the camera: what is in each, its squares' side, how far it reaches, and above what height it is not worth keeping. */
interface Ring {
  kinds: CoverKind[];
  cellM: number;
  reachM: number;
  ceilingM: number;
}
const NEAR: Ring = { kinds: ['tuft', 'flower'], cellM: 20, reachM: 90, ceilingM: 220 };
const FAR: Ring = { kinds: ['tussock', 'shrub', 'stone'], cellM: 72, reachM: 520, ceilingM: 1400 };
/** Where a ring's growth is whole, and where it is gone, metres from the camera. */
export const COVER_REACH: Record<CoverKind, [number, number]> = {
  tuft: [NEAR.reachM * 0.6, NEAR.reachM],
  flower: [NEAR.reachM * 0.6, NEAR.reachM],
  tussock: [FAR.reachM * 0.6, FAR.reachM],
  shrub: [FAR.reachM * 0.6, FAR.reachM],
  stone: [FAR.reachM * 0.6, FAR.reachM],
};
/** How many squares are made in one frame. */
const PER_FRAME = 3;

export interface CoverPrototype {
  vertices: Float32Array;
  indices: Uint32Array;
}

interface MeshBuf {
  verts: number[];
  idx: number[];
}

function vert(b: MeshBuf, x: number, y: number, z: number, nx: number, ny: number, nz: number, shade: number, sway: number, own: number): number {
  const l = Math.hypot(nx, ny, nz) || 1;
  b.verts.push(x, y, z, nx / l, ny / l, nz / l, shade, sway, own);
  return b.verts.length / COVER_VERT_STRIDE - 1;
}

/** A blade: a thin leaf from the ground to a tip that leans out. Lit as the ground is, a little by the side it leans to. */
function blade(b: MeshBuf, ang: number, foot: number, lean: number, h: number, w: number, own: number) {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const fx = c * foot;
  const fz = s * foot;
  const a = vert(b, fx - s * w, 0, fz + c * w, c * 0.4, 1, s * 0.4, 0.5, 0, own);
  const e = vert(b, fx + s * w, 0, fz - c * w, c * 0.4, 1, s * 0.4, 0.5, 0, own);
  const mx = c * (foot + lean * 0.45);
  const mz = s * (foot + lean * 0.45);
  const m0 = vert(b, mx - s * w * 0.7, h * 0.55, mz + c * w * 0.7, c * 0.4, 1, s * 0.4, 0.78, 0.4, own);
  const m1 = vert(b, mx + s * w * 0.7, h * 0.55, mz - c * w * 0.7, c * 0.4, 1, s * 0.4, 0.78, 0.4, own);
  const t = vert(b, c * (foot + lean), h, s * (foot + lean), c * 0.4, 1, s * 0.4, 1.02, 1, own);
  b.idx.push(a, e, m1, a, m1, m0, m0, m1, t);
}

/** A rounded lump: rings of points one over another, closed at the top. */
function lump(b: MeshBuf, rings: [number, number][], sides: number, top: number, shadeLow: number, shadeHigh: number, sway: number, skew: number) {
  const rows: number[][] = [];
  const height = top || 1;
  for (const [r, y] of rings) {
    const row: number[] = [];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      // (not a turned shape: each point a little out of its place)
      const rr = r * (1 + skew * (hash(k, Math.round(y * 97), 5) - 0.5));
      const t = y / height;
      row.push(vert(b, Math.cos(ang) * rr, y, Math.sin(ang) * rr, Math.cos(ang), 0.35 + t, Math.sin(ang), shadeLow + (shadeHigh - shadeLow) * t, sway * t, 1));
    }
    rows.push(row);
  }
  for (let r = 0; r + 1 < rows.length; r++) {
    for (let k = 0; k < sides; k++) {
      const k1 = (k + 1) % sides;
      b.idx.push(rows[r][k], rows[r + 1][k], rows[r + 1][k1], rows[r][k], rows[r + 1][k1], rows[r][k1]);
    }
  }
  const cap = vert(b, 0, top, 0, 0, 1, 0, shadeHigh, sway, 1);
  const last = rows[rows.length - 1];
  for (let k = 0; k < sides; k++) b.idx.push(last[k], cap, last[(k + 1) % sides]);
}

/** The shapes, each made once and drawn many times over. */
export function coverPrototypes(): Record<CoverKind, CoverPrototype> {
  const make = (fn: (b: MeshBuf) => void): CoverPrototype => {
    const b: MeshBuf = { verts: [], idx: [] };
    fn(b);
    return { vertices: new Float32Array(b.verts), indices: new Uint32Array(b.idx) };
  };
  return {
    tuft: make((b) => {
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + hash(k, 1, 11) * 0.7;
        blade(b, ang, 0.03 + 0.12 * hash(k, 2, 11), 0.08 + 0.2 * hash(k, 3, 11), 0.2 + 0.3 * hash(k, 4, 11), 0.05, 1);
      }
    }),
    flower: make((b) => {
      for (let k = 0; k < 3; k++) blade(b, (k / 3) * Math.PI * 2 + 0.4, 0.02, 0.1, 0.2, 0.03, 0);
      // (the stalk, and the head on it: a small bud with its point up and its point down)
      blade(b, 1.1, 0, 0.03, 0.4, 0.012, 0);
      const head: number[] = [];
      for (let k = 0; k < 5; k++) {
        const ang = (k / 5) * Math.PI * 2;
        head.push(vert(b, 0.03 + Math.cos(ang) * 0.075, 0.42, Math.sin(ang) * 0.075, Math.cos(ang), 1, Math.sin(ang), 1.05, 1, 1));
      }
      const up = vert(b, 0.03, 0.47, 0, 0, 1, 0, 1.25, 1, 1);
      const down = vert(b, 0.03, 0.37, 0, 0, 1, 0, 0.8, 1, 1);
      for (let k = 0; k < 5; k++) b.idx.push(head[k], up, head[(k + 1) % 5], head[k], head[(k + 1) % 5], down);
    }),
    tussock: make((b) => {
      for (let k = 0; k < 11; k++) {
        const ang = (k / 11) * Math.PI * 2 + hash(k, 1, 23) * 0.5;
        blade(b, ang, 0.05 + 0.1 * hash(k, 2, 23), 0.16 + 0.34 * hash(k, 3, 23), 0.5 + 0.5 * hash(k, 4, 23), 0.07, 1);
      }
    }),
    shrub: make((b) => {
      lump(b, [[0.42, 0.06], [0.72, 0.38], [0.6, 0.74]], 7, 1.02, 0.62, 1.1, 0.35, 0.3);
    }),
    stone: make((b) => {
      lump(b, [[0.5, 0], [0.46, 0.16], [0.26, 0.33]], 6, 0.4, 0.78, 1.06, 0, 0.35);
    }),
  };
}

/** A flower's colours: white, yellow, a pale blue, violet, red. */
const BLOOM: [number, number, number][] = [
  [0.95, 0.94, 0.88],
  [0.95, 0.82, 0.3],
  [0.62, 0.7, 0.9],
  [0.66, 0.46, 0.78],
  [0.84, 0.3, 0.26],
];

type Lists = Record<CoverKind, number[]>;
const noLists = (): Lists => ({ tuft: [], flower: [], tussock: [], shrub: [], stone: [] });

export class GroundCover {
  private scene: Place3DData;
  /** Whether a point is taken by a road, a plot or a building, in the place or beyond it. */
  private taken: (x: number, z: number) => boolean;
  private cells = new Map<string, Lists>();
  /** The squares grown before what is built or laid last changed: kept, and shown, until each is grown again. */
  private stale = new Set<string>();
  private buf = new Float32Array(7);

  constructor(scene: Place3DData, taken: (x: number, z: number) => boolean) {
    this.scene = scene;
    this.taken = taken;
  }

  /**
   * What is built or laid has changed: what grows is told anew, a few squares a frame as ever, and till a square's turn
   * comes it stands as it stood, so the grass does not go and come back all at once.
   */
  retake() {
    this.stale = new Set(this.cells.keys());
  }

  /**
   * Keeps the growth about the camera: lets go the squares that are far, makes a few of those that are missing, the
   * nearest first. Returns whether anything changed, so that it is gathered and sent again only then.
   */
  tend(eyeX: number, eyeZ: number, heightM: number): boolean {
    let changed = false;
    const wanted = new Set<string>();
    const missing: { key: string; ring: number; i: number; j: number; d: number }[] = [];
    [NEAR, FAR].forEach((ring, r) => {
      if (heightM > ring.ceilingM) return;
      const n = Math.ceil(ring.reachM / ring.cellM);
      const ci = Math.floor(eyeX / ring.cellM);
      const cj = Math.floor(eyeZ / ring.cellM);
      for (let j = cj - n; j <= cj + n; j++) {
        for (let i = ci - n; i <= ci + n; i++) {
          const d = Math.hypot((i + 0.5) * ring.cellM - eyeX, (j + 0.5) * ring.cellM - eyeZ);
          if (d > ring.reachM + ring.cellM * 0.75) continue;
          const key = `${r}:${i}:${j}`;
          wanted.add(key);
          if (!this.cells.has(key) || this.stale.has(key)) missing.push({ key, ring: r, i, j, d });
        }
      }
    });
    for (const key of this.cells.keys()) {
      if (!wanted.has(key)) {
        this.cells.delete(key);
        this.stale.delete(key);
        changed = true;
      }
    }
    missing.sort((a, b) => a.d - b.d);
    for (const m of missing.slice(0, PER_FRAME)) {
      this.cells.set(m.key, m.ring === 0 ? this.near(m.i, m.j) : this.far(m.i, m.j));
      this.stale.delete(m.key);
      changed = true;
    }
    return changed;
  }

  /** All that is kept, of one kind, as the instances to draw. */
  gather(kind: CoverKind): Float32Array {
    let n = 0;
    for (const lists of this.cells.values()) n += lists[kind].length;
    const out = new Float32Array(n);
    let at = 0;
    for (const lists of this.cells.values()) {
      out.set(lists[kind], at);
      at += lists[kind].length;
    }
    return out;
  }

  /** The ground at a point, for what may grow there: null on water, snow, or what is built or laid. Else its height, its colour and how wooded it is. */
  private ground(x: number, z: number): Float32Array | null {
    if (this.taken(x, z)) return null;
    const g = this.buf;
    this.scene.groundSample(x, z, g, 0);
    if (!Number.isNaN(g[1]) || g[5] > 0.4) return null;
    return g;
  }

  /** How barren the land of a square is, 0 to 1: desert and bare rock grow little. */
  private barren(x: number, z: number): { dry: number; rock: number } {
    const sc = this.scene;
    return { dry: sc.worldBiomeAt(x, z, 3), rock: sc.worldBiomeAt(x, z, 6) };
  }

  private near(ci: number, cj: number): Lists {
    const lists = noLists();
    const cell = NEAR.cellM;
    const step = 0.62;
    const n = Math.round(cell / step);
    const { dry, rock } = this.barren((ci + 0.5) * cell, (cj + 0.5) * cell);
    const grow = clamp(1 - 0.8 * dry - 0.75 * rock, 0.08, 1);
    for (let b = 0; b < n; b++) {
      for (let a = 0; a < n; a++) {
        const gi = ci * n + a;
        const gj = cj * n + b;
        const x = (gi + 0.5 + (hash(gi, gj, 61) - 0.5) * 0.9) * step;
        const z = (gj + 0.5 + (hash(gi, gj, 62) - 0.5) * 0.9) * step;
        // (grass stands in patches: thick here, thin there)
        const patch = 0.5 + 0.5 * Math.sin(x * 0.11 + 1.7 * Math.sin(z * 0.07)) * Math.sin(z * 0.09 + 1.3 * Math.sin(x * 0.05));
        const thick = grow * (0.35 + 0.65 * smoothstep(0.25, 0.75, patch));
        const r = hash(gi, gj, 63);
        if (r > thick) continue;
        const g = this.ground(x, z);
        if (!g) continue;
        const v = hash(gi, gj, 64);
        const w = hash(gi, gj, 65);
        // (a flower now and then, more of them where the grass is thick, the same colour over a patch)
        if (v < 0.02 * smoothstep(0.45, 0.9, patch) * (1 - dry)) {
          const bloom = BLOOM[Math.floor(hash(Math.floor(x / 14), Math.floor(z / 14), 66) * BLOOM.length) % BLOOM.length];
          lists.flower.push(x, g[0], z, 0.85 + 0.5 * w, w * 6.283, bloom[0], bloom[1], bloom[2]);
          continue;
        }
        // (a blade is of the ground's colour, a little greener or drier, lighter or darker)
        // (seen from its side grass is darker and greener than the ground it covers, which is seen from above with the light on it)
        const tone = 0.7 + 0.28 * w;
        const green = 0.05 + (v - 0.5) * 0.12;
        lists.tuft.push(x, g[0], z, (0.7 + 1.0 * w * w) * (0.8 + 0.5 * patch), v * 6.283, g[2] * (tone - green), g[3] * (tone + green * 0.25), g[4] * (tone - green * 1.5));
      }
    }
    return lists;
  }

  private far(ci: number, cj: number): Lists {
    const lists = noLists();
    const cell = FAR.cellM;
    const step = 6;
    const n = Math.round(cell / step);
    const cx = (ci + 0.5) * cell;
    const cz = (cj + 0.5) * cell;
    const { dry, rock } = this.barren(cx, cz);
    const grow = clamp(1 - 0.7 * dry - 0.7 * rock, 0.1, 1);
    for (let b = 0; b < n; b++) {
      for (let a = 0; a < n; a++) {
        const gi = ci * n + a;
        const gj = cj * n + b;
        const x = (gi + 0.5 + (hash(gi, gj, 71) - 0.5) * 0.95) * step;
        const z = (gj + 0.5 + (hash(gi, gj, 72) - 0.5) * 0.95) * step;
        const patch = 0.5 + 0.5 * Math.sin(x * 0.021 + 1.9 * Math.sin(z * 0.013)) * Math.sin(z * 0.017 + 1.4 * Math.sin(x * 0.009));
        const r = hash(gi, gj, 73);
        const v = hash(gi, gj, 74);
        const w = hash(gi, gj, 75);
        // (stones lie where the land is rocky or dry, a few anywhere; shrubs stand in their own patches, thicker by a wood)
        const stony = 0.012 + 0.2 * rock + 0.05 * dry;
        if (r < stony) {
          const g = this.ground(x, z);
          if (g) {
            const grey = 0.5 + 0.16 * v;
            lists.stone.push(x, g[0] - 0.05, z, 0.5 + 1.5 * w * w, v * 6.283, grey * 1.02, grey, grey * 0.95);
          }
          continue;
        }
        const g = this.ground(x, z);
        if (!g) continue;
        const bushy = (0.03 + 0.3 * g[6]) * smoothstep(0.55, 0.85, 1 - patch) * grow;
        if (r < stony + bushy) {
          const tone = 0.62 + 0.3 * w;
          lists.shrub.push(x, g[0], z, 0.7 + 1.1 * w, v * 6.283, g[2] * tone * 0.8, g[3] * tone * 1.02, g[4] * tone * 0.62);
          continue;
        }
        if (r < stony + bushy + 0.5 * grow * smoothstep(0.3, 0.8, patch)) {
          const tone = 0.86 + 0.34 * w;
          lists.tussock.push(x, g[0], z, 0.8 + 0.9 * w, v * 6.283, g[2] * tone, g[3] * tone, g[4] * tone * 0.9);
        }
      }
    }
    return lists;
  }
}
