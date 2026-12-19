import { hash } from '../../terrain/cover/forest';
import type { Place3DData } from './sceneData';

/*
 * Birds over the land of a place's 3D view: a few small flocks that wheel slowly, each about a
 * point of its own. They are of no use but one: something in the view moves that the author did
 * not move, and the land is no longer a still picture.
 *
 * A flock is of the land, not of the camera: the land is told in squares a kilometre and a half
 * wide, and a square has a flock or has none, by its own lot, wheeling about its own point. So a
 * flock stays where it was when the camera turns or goes, and wherever the camera goes there are
 * some. None over open water far from land, none over snow.
 */

/** One bird: where (3), its heading, where in its beat it is, its size. */
export const BIRD_INST_STRIDE = 6;

/**
 * A bird's shape, seen from under or over it: two long wings swept back at the bend, a slim body, a tail. A vertex is
 * how far along the wing, how much of a tip it is (what the beat lifts), how far along the body (fore is +).
 */
export const BIRD_WINGS = {
  vertices: new Float32Array([
    // the left wing: its root's fore and aft, its bend's fore and aft, its tip
    0, 0, 0.16, 0, 0, -0.12, -0.5, 0.5, 0.2, -0.55, 0.5, -0.02, -1.15, 1, -0.12,
    // the right wing
    0, 0, 0.16, 0, 0, -0.12, 0.5, 0.5, 0.2, 0.55, 0.5, -0.02, 1.15, 1, -0.12,
    // the body: its sides, its head, where the tail begins; the tail's two ends
    -0.07, 0, 0.04, 0.07, 0, 0.04, 0, 0, 0.42, 0, 0, -0.3, -0.11, 0, -0.55, 0.11, 0, -0.55,
  ]),
  indices: new Uint32Array([0, 1, 3, 0, 3, 2, 2, 3, 4, 5, 8, 6, 5, 7, 8, 7, 9, 8, 10, 11, 12, 10, 13, 11, 13, 14, 15]),
};

/** The side of a square of land that may have a flock, metres. */
const SQUARE_M = 1500;
/** How far off a flock is still drawn, metres. */
const REACH_M = 3200;
/** How many birds are drawn at most. */
const MOST = 96;

export class Birds {
  readonly instances = new Float32Array(MOST * BIRD_INST_STRIDE);
  private scene: Place3DData;
  /** A square's flock, found once: its point, the height it wheels at over the scene's zero, how wide, how many, or null for none. */
  private flocks = new Map<string, { x: number; z: number; y: number; r: number; n: number; turn: number } | null>();

  constructor(scene: Place3DData) {
    this.scene = scene;
  }

  private flock(i: number, j: number) {
    const key = `${i}:${j}`;
    let f = this.flocks.get(key);
    if (f !== undefined) return f;
    f = null;
    if (hash(i, j, 911) < 0.62) {
      const sc = this.scene;
      const x = (i + 0.2 + 0.6 * hash(i, j, 912)) * SQUARE_M;
      const z = (j + 0.2 + 0.6 * hash(i, j, 913)) * SQUARE_M;
      const out = new Float32Array(7);
      sc.groundSample(x, z, out, 0);
      // (over the land, or over water by a shore; not over snow)
      const shore = Number.isNaN(out[1]) || sc.worldWaterAt(x + 400, z) === null || sc.worldWaterAt(x - 400, z + 300) === null;
      if (shore && out[5] < 0.4) {
        const ground = Number.isNaN(out[1]) ? out[0] : out[1];
        f = {
          x,
          z,
          y: ground + 45 + 90 * hash(i, j, 914),
          r: 60 + 130 * hash(i, j, 915),
          n: 4 + Math.floor(hash(i, j, 916) * 9),
          turn: hash(i, j, 917) < 0.5 ? 1 : -1,
        };
      }
    }
    if (this.flocks.size > 400) this.flocks.clear();
    this.flocks.set(key, f);
    return f;
  }

  /** Where the birds are at a time, seconds, about the camera: fills `instances` and returns how many. */
  fly(time: number, eyeX: number, eyeZ: number, reliefScale: number): number {
    const out = this.instances;
    let n = 0;
    const span = Math.ceil(REACH_M / SQUARE_M);
    const ci = Math.floor(eyeX / SQUARE_M);
    const cj = Math.floor(eyeZ / SQUARE_M);
    for (let j = cj - span; j <= cj + span; j++) {
      for (let i = ci - span; i <= ci + span; i++) {
        const f = this.flock(i, j);
        if (!f || Math.hypot(f.x - eyeX, f.z - eyeZ) > REACH_M) continue;
        for (let k = 0; k < f.n && n < MOST; k++) {
          // (each goes its own round about the flock's point, a little wider or narrower, higher or lower, and ahead of or behind the others)
          const own = hash(i * 31 + k, j, 918);
          const r = f.r * (0.55 + 0.9 * own);
          const speed = 11 + 4 * hash(i, j * 31 + k, 919);
          const ang = f.turn * ((time * speed) / r) + own * 6.283 + k * 0.7;
          const o = n * BIRD_INST_STRIDE;
          out[o] = f.x + Math.cos(ang) * r;
          out[o + 1] = f.y * reliefScale + 14 * Math.sin(time * 0.21 + k * 1.9) + 22 * (own - 0.5);
          out[o + 2] = f.z + Math.sin(ang) * r * 0.8;
          // (it heads along its round: the shape's fore is +z, turned by this about the upright)
          const hx = -Math.sin(ang) * f.turn;
          const hz = Math.cos(ang) * 0.8 * f.turn;
          out[o + 3] = Math.atan2(-hx, hz);
          out[o + 4] = own * 40;
          out[o + 5] = 1.2 + 0.8 * hash(k, i + j, 920);
          n++;
        }
      }
    }
    return n;
  }
}
