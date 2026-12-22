import { hash2 } from '../../../core/math';
import { goesRound } from '../../../model/drawn/around';
import { biomeOf } from '../../../model/drawn/biomes';
import type { Box, DrawnBiome, DrawnDoc } from '../../../model/drawn/types';
import type { Made } from '../crew.worker';
import type { Pack } from '../pack';
import { BIOMES_TOLD, FIELD_POINTS, FIELD_SIDE } from '../field';
import type { DrawnStyle, Rgb } from '../styles';
import type { Cells } from './Cells';
import { partOf } from './Cells';
import type { Crew, Job } from './Crew';
import { cssMpp, hold, program, rows, smooth, wrap, wrapped, type GL, type Program, type View } from './gl';
import { GROUND_VERTEX, groundFragment } from './ground.glsl';
import { PickedShore } from './PickedShore';
import { Pieces } from './Pieces';

/*
 * The sheet under everything: land, water, the biomes' grounds and the shore (see ground.glsl.ts).
 * Its pieces are the fields the crew works out from the strokes (see ../field.ts), all kept in
 * one stack on the card, so the whole ground is drawn at one stroke.
 */

/** What one piece of the ground is on the card. */
export interface FieldPiece {
  layer: number;
}

/** Pieces the card holds; and how many of those are left for what a change of scale still shows. */
const LAYERS = 352;
const SPARE = 24;
const GRAIN = 512;
/** The finest scale of a piece: a shore told by every twelfth of a metre has nothing more to show from nearer. */
const FINEST = -4;
const ROWS = 128;
/** A texture's point on the screen at its coarsest, css pixels. */
const POINT = 1.06;
const N = 256;

const rgb = (c: Rgb): Rgb => [c[0] / 255, c[1] / 255, c[2] / 255];
const hex = (c: string): Rgb => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];
const EDGE: Record<DrawnBiome['edge'], number> = { soft: 0, ragged: 1, crisp: 2 };

/** Smooth noise's points, for the card: those the fields are made with (model/drawn/fields.ts). */
export function noiseTexture(gl: GL): WebGLTexture {
  const t = gl.createTexture()!;
  const px = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) px[j * N + i] = hash2(i * 7 + 3, j * 13 + 5) * 2 - 1;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, N, N, 0, gl.RED, gl.FLOAT, px);
  wrap(gl, gl.TEXTURE_2D, true, gl.LINEAR, gl.LINEAR);
  return t;
}

export class GroundLayer {
  readonly pieces: Pieces<FieldPiece>;
  /** The picked region, whose shore is lit. */
  readonly picked: PickedShore;
  private free: number[] = Array.from({ length: LAYERS }, (_, i) => LAYERS - 1 - i);
  private gl: GL;
  private p: Program;
  private quads: ReturnType<typeof rows>;
  private deep: WebGLTexture;
  /** A stack for every four biomes that a piece tells of: made when there is first a piece that has so many. */
  private share: WebGLTexture[] = [];
  private which: WebGLTexture;
  private scaleOf: WebGLTexture;
  private table: WebGLTexture;
  private grain: WebGLTexture | null = null;
  /** Which layer of the grounds' stack a texture is, and its mean colour. */
  private grains = new Map<string, { at: number; mean: Rgb }>();
  private noise: WebGLTexture;
  /** Which row of the table each biome has; what is known of it. */
  private rowOf = new Map<string, number>();
  private levels = new Float32Array(LAYERS);
  private cells = new Float32Array(0);
  /** How many pieces each part of the view held to when it was last planned at rest, and when. */
  private inUse = new Map<Cells<FieldPiece>, { pieces: number; clock: number }>();
  private tableData = new Float32Array(5 * ROWS * 4);

  /** `changed`: the picture is to be drawn again. */
  constructor(gl: GL, noise: WebGLTexture, changed: () => void) {
    this.gl = gl;
    this.picked = new PickedShore(gl, changed);
    this.noise = noise;
    this.p = program(gl, GROUND_VERTEX, groundFragment(FIELD_POINTS));
    this.quads = rows(gl, this.p, [['aRect', 4], ['aPartA', 4], ['aPartB', 4], ['aMix', 1]], true);
    this.deep = this.stack(gl.R16F);
    this.share.push(this.stack(gl.RGBA8));
    const flat = (format: number, w: number, h: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
      wrap(gl, gl.TEXTURE_2D, false, gl.NEAREST, gl.NEAREST);
      return t;
    };
    this.which = flat(gl.R8UI, BIOMES_TOLD, LAYERS);
    this.scaleOf = flat(gl.R32F, LAYERS, 1);
    this.table = flat(gl.RGBA32F, 5, ROWS);
    this.pieces = new Pieces<FieldPiece>('field', [FIELD_SIDE, FIELD_SIDE], (made, had) => this.take(made, had), (d) => this.free.push(d.layer));
  }

  private stack(format: number): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, FIELD_POINTS, FIELD_POINTS, LAYERS);
    wrap(gl, gl.TEXTURE_2D_ARRAY, false, gl.LINEAR, gl.LINEAR);
    return t;
  }

  private take(made: Made | null, had: FieldPiece | undefined): FieldPiece | undefined {
    if (made?.kind !== 'field') return had;
    let layer = had?.layer ?? this.free.pop();
    if (layer === undefined) {
      this.pieces.trim(LAYERS - SPARE);
      layer = this.free.pop();
      if (layer === undefined) return undefined;
    }
    const { gl } = this;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.deep);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, FIELD_POINTS, FIELD_POINTS, 1, gl.RED, gl.FLOAT, made.deep);
    made.share.forEach((s, k) => {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, (this.share[k] ??= this.stack(gl.RGBA8)));
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, FIELD_POINTS, FIELD_POINTS, 1, gl.RGBA, gl.UNSIGNED_BYTE, s);
    });
    // (a place of the stack is used again: a share that this piece has none of is nobody's)
    const which = new Uint8Array(BIOMES_TOLD);
    made.biomes.forEach((id, k) => (which[k] = this.row(id)));
    gl.bindTexture(gl.TEXTURE_2D, this.which);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, layer, BIOMES_TOLD, 1, gl.RED_INTEGER, gl.UNSIGNED_BYTE, which);
    this.levels[layer] = made.level;
    return { layer };
  }

  private row(biome: string): number {
    let r = this.rowOf.get(biome);
    if (r === undefined) this.rowOf.set(biome, (r = Math.min(ROWS - 1, 2 + this.rowOf.size)));
    return r;
  }

  /** The pack's textures, and the user's. */
  dress(pack: Pack) {
    const { gl } = this;
    const all = [...pack.art.textures];
    if (this.grain) gl.deleteTexture(this.grain);
    this.grain = gl.createTexture()!;
    this.grains.clear();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.grain);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.RGBA8, GRAIN, GRAIN, Math.max(1, all.length));
    all.forEach(([id, t], at) => {
      const px = new Uint8Array(GRAIN * GRAIN * 4);
      const mean: Rgb = [0, 0, 0];
      for (let i = 0, k = 0; i < px.length; i += 4, k += 3) {
        for (let c = 0; c < 3; c++) {
          px[i + c] = t.px[k + c];
          mean[c] += t.px[k + c];
        }
        px[i + 3] = 255;
      }
      const n = GRAIN * GRAIN * 255;
      this.grains.set(id, { at, mean: [mean[0] / n, mean[1] / n, mean[2] / n] });
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, at, GRAIN, GRAIN, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    });
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    wrap(gl, gl.TEXTURE_2D_ARRAY, true, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR);
  }

  /** The coarsest scale: the whole map in a piece or a few. */
  static top(doc: DrawnDoc) {
    return Math.ceil(Math.log2(Math.max(doc.w, doc.h) / (FIELD_SIDE * 2)));
  }

  /** Lays out the view and tells what is missing. */
  plan(cells: Cells<FieldPiece>, v: View, doc: DrawnDoc, box: Box, now: number, instant: boolean, crew: Crew, want: { now: Job[]; soon: Job[] }) {
    const g = Math.log2(cssMpp(v)) + 0.35;
    const top = GroundLayer.top(doc);
    let target = cells.aim(Math.max(FINEST, g));
    const many = ([i0, i1, j0, j1]: number[]) => (i1 - i0 + 1) * (j1 - j0 + 1);
    // (a window so great that the card has no room for all of its pieces is drawn by coarser ones;
    // over a planet's seam its two parts are counted together)
    const inView = (level: number) => {
      const [i0, i1, j0, j1] = this.pieces.span(level, box, doc.w, doc.h);
      const across = Math.min(doc.w, v.w * v.mpp) / (FIELD_SIDE * 2 ** level);
      return (goesRound(doc) ? Math.ceil(across) + 2 : i1 - i0 + 1) * (j1 - j0 + 1);
    };
    while (target < top && inView(target) > LAYERS - SPARE * 2) target++;
    const ask = (level: number, i: number, j: number) => ({ kind: 'field', level, i, j }) as const;
    const [a0, a1, b0, b1] = this.pieces.span(Math.max(top, target), { x0: 0, y0: 0, x1: doc.w, y1: doc.h }, doc.w, doc.h);
    for (let j = b0; j <= b1; j++)
      for (let i = a0; i <= a1; i++) {
        const p = this.pieces.at(Math.max(top, target), i, j);
        const job = this.pieces.job(p, crew, ask(p.level, i, j));
        if (job) (p.data === undefined ? want.now : want.soon).push(job);
      }
    const need = cells.plan(this.pieces, target, Math.max(top, target), box, doc.w, doc.h, now, instant);
    const mid = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    const side = FIELD_SIDE * 2 ** target;
    const far = (p: { i: number; j: number }) => Math.hypot((p.i + 0.5) * side - mid[0], (p.j + 0.5) * side - mid[1]);
    need.sort((a, b) => far(a) - far(b));
    for (const p of need) {
      const job = this.pieces.job(p, crew, ask(p.level, p.i, p.j));
      if (job) want.now.push(job);
    }
    if (instant || want.now.length) return need.every((p) => p.done === p.rev);
    // (the next coarser are made while the hand rests: however fast one steps back, they are there;
    // no more of them than there is room for beside the view's own: those of a great window would
    // take one another's places without end; a planet's two turns in view share the room)
    const own = need.length + many([a0, a1, b0, b1]);
    let room = LAYERS - SPARE - own;
    for (const [other, u] of this.inUse) {
      if (u.clock < this.pieces.clock - 3) this.inUse.delete(other);
      else if (other !== cells) room -= u.pieces;
    }
    const free = room;
    for (let k = target + 1; k < top; k++) {
      const span = (pad: number) => {
        const [w, h] = [(box.x1 - box.x0) * pad, (box.y1 - box.y0) * pad];
        return this.pieces.span(k, { x0: box.x0 - w, y0: box.y0 - h, x1: box.x1 + w, y1: box.y1 + h }, doc.w, doc.h);
      };
      const wide = [k === target + 1 ? 0.5 : 0.15, 0].map(span).find((s) => many(s) <= room);
      if (!wide) break;
      room -= many(wide);
      const [i0, i1, j0, j1] = wide;
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const p = this.pieces.at(k, i, j);
          const job = this.pieces.job(p, crew, ask(k, i, j));
          if (job) want.soon.push(job);
        }
    }
    this.inUse.set(cells, { pieces: own + free - room, clock: this.pieces.clock });
    return true;
  }

  /** `lit`: with the picked region's shore lit (a picture to be saved is without). */
  draw(cells: Cells<FieldPiece>, v: View, doc: DrawnDoc, style: DrawnStyle, now: number, lit: boolean) {
    const { gl, p } = this;
    if (!this.grain || cells.level === null) return;
    const css = cssMpp(v);
    const level = cells.level;
    const side = FIELD_SIDE * 2 ** level;
    const STRIDE = 13;
    if (this.cells.length < cells.cells.size * STRIDE) this.cells = new Float32Array(cells.cells.size * STRIDE * 2);
    const out = this.cells;
    let n = 0;
    for (const c of cells.cells.values()) {
      if (!c.a?.data) continue;
      const A = partOf(level, c.i, c.j, c.a);
      const b = c.b?.data ? c.b : null;
      const B = b ? partOf(level, c.i, c.j, b) : [0, 0, 0];
      out.set([(c.i * side - v.x0) / v.mpp, (c.j * side - v.y0) / v.mpp, ((c.i + 1) * side - v.x0) / v.mpp, ((c.j + 1) * side - v.y0) / v.mpp, A[0], A[1], A[2], c.a.data.layer, B[0], B[1], B[2], b ? b.data!.layer : -1, b ? cells.mix(c, now) : 0], n * STRIDE);
      n++;
    }
    if (!n) return;
    p.use();
    gl.bindVertexArray(this.quads.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quads.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, out.subarray(0, n * STRIDE), gl.STREAM_DRAW);
    this.tell(v, css, doc, style);
    this.picked.light(p, v, doc, lit);
    hold(gl, p, 'uDeep', 0, gl.TEXTURE_2D_ARRAY, this.deep);
    for (let k = 0; k < BIOMES_TOLD / 4; k++) hold(gl, p, `uShare${k}`, 8 + k, gl.TEXTURE_2D_ARRAY, this.share[k] ?? this.share[0]);
    gl.uniform1i(p.at('uTold'), this.share.length * 4);
    hold(gl, p, 'uWhich', 3, gl.TEXTURE_2D, this.which);
    hold(gl, p, 'uGrain', 4, gl.TEXTURE_2D_ARRAY, this.grain);
    hold(gl, p, 'uTable', 5, gl.TEXTURE_2D, this.table);
    hold(gl, p, 'uScale', 6, gl.TEXTURE_2D, this.scaleOf);
    hold(gl, p, 'uNoise', 7, gl.TEXTURE_2D, this.noise);
    gl.disable(gl.BLEND);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.enable(gl.BLEND);
  }

  /** How the style and the biomes are to be painted at this very scale. */
  private tell(v: View, css: number, doc: DrawnDoc, style: DrawnStyle) {
    const { gl, p } = this;
    const t = this.tableData;
    const put = (row: number, texture: string | null, scale: number, tint: Rgb, amount: number, light: number, strength: number, edge: number) => {
      const own = texture ? this.grains.get(texture) : undefined;
      const exact = Math.log2(css * POINT);
      const level = Math.floor(exact);
      const period = GRAIN * 2 ** level * scale;
      const k = row * 20;
      t[k] = wrapped((v.x0 + (v.east ?? 0)) / period, 1);
      t[k + 1] = wrapped(v.y0 / period, 1);
      t[k + 2] = wrapped((v.x0 + (v.east ?? 0)) / period / 2, 1);
      t[k + 3] = wrapped(v.y0 / period / 2, 1);
      t[k + 4] = v.mpp / period;
      t[k + 5] = v.mpp / period / 2;
      t[k + 6] = Math.max(0, Math.log2((GRAIN * v.mpp) / period));
      t[k + 7] = own?.at ?? 0;
      t[k + 8] = tint[0] / 190;
      t[k + 9] = tint[1] / 190;
      t[k + 10] = tint[2] / 190;
      t[k + 11] = amount;
      t[k + 12] = light;
      t[k + 13] = own ? strength : 0;
      t[k + 14] = edge;
      t[k + 15] = smooth(0.15, 0.85, exact - level);
      t.set(own?.mean ?? [0.5, 0.5, 0.5], k + 16);
    };
    put(0, style.land.texture, 1, [190, 190, 190], 0, 1, 1, 0);
    put(1, style.water.texture, 1, [190, 190, 190], 0, 1, 1, 0);
    for (const [id, row] of this.rowOf) {
      const b = biomeOf(doc, id);
      if (b) put(row, b.texture, b.scale, hex(b.tint).map((c) => c * 255) as Rgb, b.tintAmount, b.light, b.strength, EDGE[b.edge]);
      else put(row, null, 1, [0, 0, 0], 0, 1, 0, 0);
    }
    const last = 2 + this.rowOf.size;
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.table);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 5, Math.min(ROWS, last), gl.RGBA, gl.FLOAT, t);
    const scales = new Float32Array(LAYERS);
    for (let i = 0; i < LAYERS; i++) scales[i] = 2 ** this.levels[i] / css;
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.scaleOf);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LAYERS, 1, gl.RED, gl.FLOAT, scales);

    const perM = 1 / css;
    const { land, water, shore } = style;
    gl.uniform2f(p.at('uSize'), v.w, v.h);
    gl.uniform1f(p.at('uU'), v.u);
    gl.uniform4f(p.at('uLand'), ...rgb(land.color), land.texture ? land.amount : -1);
    gl.uniform4f(p.at('uWater'), ...rgb(water.color), water.texture ? water.amount : -1);
    // (from near a shore is as broad as it is: the shallows, the beach, the ripples off it)
    gl.uniform4f(p.at('uShallow'), ...rgb(water.shallow), Math.max(water.shallowAt, 9 * perM));
    gl.uniform3f(p.at('uInk'), ...hex(style.ink));
    gl.uniform3f(p.at('uRippleInk'), ...rgb(shore.rippleInk));
    gl.uniform4f(p.at('uBurn'), ...rgb(shore.burnInk), shore.burn);
    const ripples = doc.view.ripples === false ? [] : shore.ripples;
    gl.uniform3f(p.at('uRipples'), ripples[0] ?? 0, ripples[1] ?? 0, ripples[2] ?? 0);
    gl.uniform1f(p.at('uPen'), shore.width / 2);
    gl.uniform1f(p.at('uBeach'), Math.max(15, 3.2 * perM));
    gl.uniform1f(p.at('uSwell'), Math.max(1, perM / 9));
    gl.uniform1f(p.at('uStrength'), style.biome);
    gl.uniform1f(p.at('uShade'), style.shade);
    const octaves = (name: string, end: string, size: number) => {
      const exact = Math.log2(css);
      const level = Math.floor(exact);
      const a = size * 2 ** level;
      gl.uniform4f(p.at(`${name}O${end}`), wrapped((v.x0 + (v.east ?? 0)) / a, N), wrapped(v.y0 / a, N), wrapped((v.x0 + (v.east ?? 0)) / a / 2, N), wrapped(v.y0 / a / 2, N));
      gl.uniform2f(p.at(`${name}S${end}`), v.mpp / a, v.mpp / a / 2);
      gl.uniform1f(p.at(`${name}Q${end}`), smooth(0, 1, exact - level));
    };
    octaves('uShade', '1', 250);
    octaves('uShade', '2', 100);
    octaves('uFine', '', 11);
    octaves('uRag', '', 19);
  }
}
