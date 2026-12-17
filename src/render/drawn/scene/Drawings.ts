import type { Pack } from '../pack';
import { wrap, type GL } from './gl';

/*
 * The pack's drawings on the card. Every one is there at a small size; the greater sizes are made
 * when a drawing is first seen so large, a few at a time, and come in over the small softly. How
 * each is to be drawn (its breadth, its foot, where its greater pictures are) is told by a table,
 * so a wood of any drawings is one stroke of the card.
 */

interface Tier {
  /** The side of its squares, pixels, and how many there are. */
  side: number;
  count: number;
  texture: WebGLTexture | null;
  /** Which drawing each square holds, and when it was last seen. */
  held: number[];
  seen: number[];
}

/** Drawings in a row of the table, and the table's rows. */
const ACROSS = 256;
const DOWN = 8;
export const SMALL = 128;

/** A WebGL 2 device may have as few as 256 layers. Pack a row of small
 * pictures per layer if needed, leaving space for drawings brought later. */
export function smallLayout(count: number, limit: number) {
  const room = Math.min(ACROSS * DOWN, count + 32);
  const columns = Math.ceil(room / limit);
  const layers = Math.ceil(room / columns);
  return { columns, layers, room: columns * layers };
}

/** A drawing seen no longer ago than this keeps its place, milliseconds. */
const KEPT_MS = 1500;

export class Drawings {
  private gl: GL;
  private pack: Pack;
  private changed: () => void;
  private ids = new Map<string, { first: number; count: number }>();
  private list: { role: string; variant: number; flat: boolean }[] = [];
  private small: WebGLTexture | null = null;
  private room = 0;
  private columns = 1;
  private tiers: Tier[] = [
    { side: 512, count: 40, texture: null, held: [], seen: [] },
    { side: 1024, count: 12, texture: null, held: [], seen: [] },
  ];
  private data = new Float32Array(ACROSS * 2 * DOWN * 4);
  readonly table: WebGLTexture;
  private making = false;
  private wanted = new Map<string, { id: number; tier: number; since: number }>();
  /** When the table was begun, milliseconds: times are told to the card from here. */
  readonly since = performance.now();

  constructor(gl: GL, pack: Pack, changed: () => void) {
    this.gl = gl;
    this.pack = pack;
    this.changed = changed;
    this.table = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.table);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, ACROSS * 2, DOWN);
    wrap(gl, gl.TEXTURE_2D, false, gl.NEAREST, gl.NEAREST);
  }

  /** A drawing's number; -1: there is no such role. */
  id(role: string, variant: number): number {
    const r = this.ids.get(role);
    return r ? r.first + (((variant % r.count) + r.count) % r.count) : -1;
  }
  flat(id: number) {
    return this.list[id]?.flat ?? false;
  }
  get textures(): (WebGLTexture | null)[] {
    return [this.small, this.tiers[0].texture, this.tiers[1].texture];
  }

  /** Takes in the drawings of the pack that are not here yet. */
  dress() {
    const { gl } = this;
    const fresh: number[] = [];
    for (const [role, r] of this.pack.art.roles) {
      if (this.ids.has(role)) continue;
      if (this.list.length + r.variants.length > ACROSS * DOWN) break;
      this.ids.set(role, { first: this.list.length, count: r.variants.length });
      r.variants.forEach((v, variant) => {
        const id = this.list.length;
        fresh.push(id);
        this.list.push({ role, variant, flat: r.flat });
        this.data.set([v.aspect, r.foot, -1, 0, -1, 0, role.startsWith('user:') ? 1 : 0, 0], id * 8);
      });
    }
    if (!fresh.length) return;
    let again = fresh;
    if (this.list.length > this.room) {
      // (room for more: the stack is made anew, somewhat larger)
      if (this.small) gl.deleteTexture(this.small);
      const layout = smallLayout(this.list.length, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS));
      this.room = layout.room;
      this.columns = layout.columns;
      this.small = this.stack(SMALL, layout.layers, layout.columns);
      again = this.list.map((_, i) => i);
    }
    for (const id of again) this.lay(this.small!, SMALL, Math.floor(id / this.columns), id, id % this.columns);
    this.tell();
    this.changed();
  }

  private stack(side: number, count: number, columns = 1): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(side) + 1, gl.RGBA8, side * columns, side, count);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, Math.log2(side));
    wrap(gl, gl.TEXTURE_2D_ARRAY, false, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
    return t;
  }

  /** Puts a drawing into a square of a stack, with all its smaller sizes. */
  private lay(t: WebGLTexture, side: number, layer: number, id: number, column = 0) {
    const { gl } = this;
    const { role, variant } = this.list[id];
    const img = this.pack.image(role, variant);
    if (!img) return;
    const aspect = this.data[id * 8];
    const [w, h] = aspect < 1 ? [side * aspect, side] : [side, side / aspect];
    let c = document.createElement('canvas');
    c.width = c.height = side;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (let level = 0; ; level++) {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, c.width * column, 0, layer, c.width, c.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, c);
      if (c.width === 1) break;
      const half = document.createElement('canvas');
      half.width = half.height = c.width / 2;
      const q = half.getContext('2d')!;
      q.imageSmoothingQuality = 'high';
      q.drawImage(c, 0, 0, half.width, half.height);
      c = half;
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  private tell() {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.table);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ACROSS * 2, DOWN, gl.RGBA, gl.FLOAT, this.data);
  }

  /** A drawing is seen `px` pixels large: its greater picture is got ready if it has none. True: all it needs is there. */
  see(id: number, px: number, now: number): boolean {
    let all = true;
    this.tiers.forEach((t, k) => {
      if (px <= (k ? this.tiers[k - 1].side : SMALL) * 0.9) return;
      const at = this.data[id * 8 + (k ? 4 : 2)];
      if (at >= 0) t.seen[at] = now;
      else {
        const key = `${id}/${k}`;
        if (now < (this.noRoom.get(key) ?? 0)) return;
        all = false;
        if (!this.wanted.has(key)) this.wanted.set(key, { id, tier: k, since: now });
      }
    });
    if (!all) this.make();
    return all;
  }

  /** Drawings there was no place for among those in view, and until when they are not asked for again. */
  private noRoom = new Map<string, number>();

  private make() {
    if (this.making || !this.wanted.size) return;
    this.making = true;
    // (one at a time, between frames: a great drawing takes some milliseconds)
    setTimeout(() => {
      this.making = false;
      const [key, next] = this.wanted.entries().next().value ?? [];
      if (!key || !next || this.gl.isContextLost()) return;
      this.wanted.delete(key);
      const t = this.tiers[next.tier];
      t.texture ??= this.stack(t.side, t.count);
      const now = performance.now();
      let at = t.held.length < t.count ? t.held.length : -1;
      if (at < 0) {
        const oldest = t.seen.reduce((a, v, i) => (v < t.seen[a] ? i : a), 0);
        if (now - t.seen[oldest] > KEPT_MS) at = oldest;
        else if (now - next.since < KEPT_MS * 1.5) {
          // (all places are taken, by drawings that may have just left the view: it is looked again when they have aged)
          this.wanted.set(key, next);
          this.making = true;
          setTimeout(() => {
            this.making = false;
            this.changed();
            this.make();
          }, 250);
          return;
        } else {
          // (they are all in view: it stays as it is for a while)
          this.noRoom.set(key, now + 4000);
          this.changed();
        }
      }
      if (at >= 0) {
        const was = t.held[at];
        const k = next.tier ? 4 : 2;
        if (was !== undefined) this.data[was * 8 + k] = -1;
        this.lay(t.texture, t.side, at, next.id);
        t.held[at] = next.id;
        t.seen[at] = now;
        this.data[next.id * 8 + k] = at;
        this.data[next.id * 8 + k + 1] = (now - this.since) / 1000;
        this.tell();
        this.changed();
      }
      this.make();
    }, 0);
  }

  /** Whether greater pictures are on their way. */
  get busy() {
    return this.making;
  }
}

/** For the vertex program: what is known of a drawing, and which of its pictures does for a size. */
export const DRAWING = `
uniform sampler2D uDrawings;
void drawing(int id, out vec4 a, out vec4 b) {
  ivec2 at = ivec2((id % ${ACROSS}) * 2, id / ${ACROSS});
  a = texelFetch(uDrawings, at, 0);
  b = texelFetch(uDrawings, at + ivec2(1, 0), 0);
}
`;
