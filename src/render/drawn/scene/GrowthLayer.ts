import type { Box, DrawnDoc, Stamp } from '../../../model/drawn/types';
import type { Made } from '../crew.worker';
import { BED, deepOf, LITTER_AT, reachOfSort, SORTS, THING } from '../sow';
import type { DrawnStyle } from '../styles';
import type { Crew, Job } from './Crew';
import { DRAWING, SMALL, type Drawings } from './Drawings';
import { cssMpp, hold, program, rows, smooth, type GL, type Program, type View } from './gl';
import { Pieces, type Piece } from './Pieces';

/*
 * All that stands on the map as a drawing of its own: mountains and what else the hand set down,
 * woods, grass, waves, pebbles. They are drawn each frame, the nearer over the farther, at just
 * the size the scale asks for. What grows is as tall on the screen from afar at any scale; as one
 * comes nearer the others come up between those there are, and as one steps back they sink away
 * (see ../sow.ts), so nothing ever appears or leaps.
 */

export interface GrownPiece {
  /** The drawing of each thing, -1 for one the pack has not. */
  ids: Int32Array;
  things: Float32Array;
}

/** Floats of one drawn thing: its place, its two heights, its drawing, its sort, its turn to come, when it came, its turn, its mirror. */
const ROW = 10;
const STAMPS = SORTS.length;
/** How long a thing that was not there comes up, seconds. */
const COME = 0.28;
/** How fast the shown scale may follow the view's, doublings a second. */
const FOLLOW = 9;
/** How far past the view what grows is made ahead, css pixels: about a piece, so that moving the map one finds the woods standing there already. */
const AHEAD = 420;
/** More pieces of a sort than this are never asked for: the view has run far ahead of them. */
const MOST = 420;

const VERTEX = `
in vec2 aAt; in vec2 aTall; in float aId; in float aSort; in float aFrom; in float aBorn; in float aRot; in float aFlip;
uniform vec2 uSize; uniform vec2 uOff; uniform float uMpp; uniform float uU; uniform float uNow;
uniform float uTurn[${STAMPS + 1}]; uniform float uSeen;
${DRAWING}
out vec2 vAt; flat out vec3 vLayer; flat out float vMix; out float vAlpha; flat out float vOwn;
void main() {
  vec4 a; vec4 b;
  drawing(int(aId), a, b);
  int s = int(aSort);
  float f = uTurn[s];
  float tall; float here = 1.;
  if (s == ${STAMPS}) tall = aTall.x;
  else if (s == ${LITTER_AT}) { tall = aTall.x; here = clamp((uSeen * 1.12 - aFrom) / .12, 0., 1.); }
  else if (aTall.x > 0. && aTall.y > 0.) tall = aTall.x * pow(aTall.y / aTall.x, f);
  else {
    // (they go by turns, so many at a time that the wood is as thick on the screen at any scale)
    float turn = -log2(1. - .75 * aFrom) * .5 * .72;
    float gone = clamp((f - turn) / .28, 0., 1.);
    if (aTall.x > 0.) { tall = aTall.x * exp2(f); here = 1. - gone; }
    else { tall = aTall.y * exp2(f - 1.); here = gone; }
  }
  here *= clamp((uNow - aBorn) / ${COME}, 0., 1.);
  here = here * here * (3. - 2. * here);
  float h = tall / uMpp * (s == ${STAMPS} ? 1. : mix(.35, 1., here));
  float css = h / uU;
  vAlpha = smoothstep(0., .6, here);
  if (s == ${STAMPS}) vAlpha *= smoothstep(2.5, 5., css) * (1. - clamp((css - 900.) / 1500., 0., 1.));
  else vAlpha *= smoothstep(1.4, 3., css);
  float w = h * a.x;
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 q = vec2((c.x - .5) * w, (c.y - a.y) * h);
  if (aRot != 0.) { float r = cos(aRot); float n = sin(aRot); q = vec2(q.x * r - q.y * n, q.x * n + q.y * r); }
  vec2 p = (aAt + uOff) / uMpp + q;
  vec2 part = a.x < 1. ? vec2(a.x, 1.) : vec2(1., 1. / a.x);
  if (aFlip > .5) c.x = 1. - c.x;
  vAt = c * part;
  float large = max(w, h);
  float from = 0.; vec3 l = vec3(0., aId, aId);
  if (large > 115. && a.z >= 0.) { l = vec3(1., a.z, aId); from = a.w; }
  if (large > 460. && b.x >= 0.) { l = vec3(2., b.x, a.z >= 0. ? a.z : aId); if (a.z < 0.) l.x = 3.; from = b.y; }
  vLayer = l;
  vMix = l.x > 0. ? clamp((uNow - from) / .25, 0., 1.) : 1.;
  vOwn = b.z;
  if (vAlpha <= 0. || aId < 0.) p = vec2(-9e4);
  gl_Position = vec4(p.x / uSize.x * 2. - 1., 1. - p.y / uSize.y * 2., 0., 1.);
}
`;
const FRAGMENT = `
in vec2 vAt; flat in vec3 vLayer; flat in float vMix; in float vAlpha; flat in float vOwn;
uniform sampler2DArray uSmall; uniform sampler2DArray uMiddle; uniform sampler2DArray uGreat;
uniform vec3 uTint; uniform vec3 uHow;
out vec4 color;
void main() {
  vec4 c;
  // (asked of all three whatever is shown: how fast a picture changes must be known at every point)
  float id = vLayer.x == 2. ? 0. : vLayer.z;
  float columns = float(textureSize(uSmall, 0).x) / ${SMALL}.;
  vec2 stepUV = vec2(1. / columns, 1.);
  vec2 dx = dFdx(vAt), dy = dFdy(vAt);
  // Clamp within the selected square even at the coarser of the two mip levels.
  float footprint = max(length(dx), length(dy));
  float inset = min(.5, max(.5 / ${SMALL}., footprint));
  float x = columns > 1. ? clamp(vAt.x, inset, 1. - inset) : vAt.x;
  vec3 uv = vec3((mod(id, columns) + x) / columns, vAt.y, floor(id / columns));
  vec4 s = textureGrad(uSmall, uv, dx * stepUV, dy * stepUV);
  vec4 m = texture(uMiddle, vec3(vAt, vLayer.x == 1. ? vLayer.y : vLayer.x == 2. ? vLayer.z : 0.));
  vec4 g = texture(uGreat, vec3(vAt, vLayer.x >= 2. ? vLayer.y : 0.));
  if (vLayer.x == 0.) c = s;
  else if (vLayer.x == 1.) c = mix(s, m, vMix);
  else if (vLayer.x == 2.) c = mix(m, g, vMix);
  else c = mix(s, g, vMix);
  if (c.a < .004) discard;
  if (vOwn < .5) {
    // the style's colours: how strong, how light, and what they lean to
    vec3 t = c.rgb / c.a;
    float l = dot(t, vec3(.3, .59, .11));
    t = (l + (t - l) * uHow.x) * uHow.y;
    t += (uTint - t) * uHow.z * (1. - l * .85);
    c.rgb = clamp(t, 0., 1.) * c.a;
  }
  color = c * vAlpha;
}
`;

/** What of one sort is shown: the scale of its lattice, and how far it has gone to the next coarser one. */
interface Shown {
  deep: number | null;
  /** When each piece that is shown came, seconds; those that came with a change of scale, or were made before they came into view, have been there all along. */
  born: Map<string, number>;
  /** The pieces in view that were not made yet: they come up when they are. */
  late: Set<string>;
}

/** What one view shows of it all. */
export class Growth {
  shown: Shown[] = SORTS.map(() => ({ deep: null, born: new Map(), late: new Set() }));
  /** The things of the pieces in view, the farther first. */
  merged = new Float32Array(0);
  count = 0;
  from: [number, number] = [0, 0];
  stamp = '';
  buffer: WebGLBuffer | null = null;
  at = 0;
  moving = false;
  /** How tall the tallest of each sort are, metres. */
  tallest: number[] = [];
}

export class GrowthLayer {
  private gl: GL;
  private p: Program;
  private rows: ReturnType<typeof rows>;
  private drawings: Drawings;
  readonly sorts: Pieces<GrownPiece>[];
  /** Counts what came and changed: what is merged is then merged anew. */
  private rev = 0;
  private stampsOf: DrawnDoc['stamps'] | null = null;
  private stamps: { s: Stamp; id: number }[] = [];
  private lookedAt = 0;

  constructor(gl: GL, drawings: Drawings) {
    this.gl = gl;
    this.drawings = drawings;
    this.p = program(gl, VERTEX, FRAGMENT);
    this.rows = rows(gl, this.p, [['aAt', 2], ['aTall', 2], ['aId', 1], ['aSort', 1], ['aFrom', 1], ['aBorn', 1], ['aRot', 1], ['aFlip', 1]], true);
    this.sorts = SORTS.map((s, n) => new Pieces<GrownPiece>(`sown${n}`, [BED[0] * s.step[0], BED[1] * s.step[1]], (made, had) => this.take(made, had)));
  }

  private take(made: Made | null, had: GrownPiece | undefined): GrownPiece | undefined {
    this.rev++;
    if (made?.kind !== 'grown') return had ?? { ids: new Int32Array(0), things: new Float32Array(0) };
    const n = made.things.length / THING;
    const ids = new Int32Array(n);
    for (let i = 0; i < n; i++) ids[i] = this.drawings.id(made.roles[made.things[i * THING + 4]], made.things[i * THING + 5]);
    return { ids, things: made.things };
  }

  /** The drawings were taken in anew: what is sown is sown again. */
  forget() {
    for (const p of this.sorts) p.clear();
    this.stampsOf = null;
    this.rev++;
  }

  stale(boxes: Box[] | null, crew: Crew) {
    this.sorts.forEach((p) => p.stale(boxes, crew, 0.15, 30));
    this.rev++;
  }

  private seconds(now: number) {
    return (now - this.drawings.since) / 1000;
  }

  /** The pieces of a sort's lattice of a scale that a view needs, and those `pad` metres past it: things lean in from the sides and stand up from below. */
  private need(n: number, level: number, box: Box, doc: DrawnDoc, pad = 0): Piece<GrownPiece>[] {
    const reach = reachOfSort(SORTS[n], level) + pad;
    const p = this.sorts[n];
    const [i0, i1, j0, j1] = p.span(level, { x0: box.x0 - reach, y0: box.y0 - (reach - pad) * 0.1 - pad, x1: box.x1 + reach, y1: box.y1 + reach }, doc.w, doc.h);
    const out: Piece<GrownPiece>[] = [];
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > MOST) return out;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push(p.at(level, i, j));
    return out;
  }

  plan(g: Growth, v: View, doc: DrawnDoc, box: Box, now: number, instant: boolean, crew: Crew, want: { now: Job[]; soon: Job[] }): boolean {
    const css = cssMpp(v);
    const dt = Math.min(0.1, g.at ? (now - g.at) / 1000 : 0);
    g.at = now;
    g.moving = false;
    let complete = true;
    const shown: { piece: Piece<GrownPiece>; sort: number; born: number }[] = [];
    SORTS.forEach((s, n) => {
      const o = g.shown[n];
      const exact = deepOf(s, css);
      // (pebbles are seen from near only; waves, grass and trees at any scale)
      const unseen = !doc.view.trees || (n === LITTER_AT && (s.m / css - 2.2) / 5 <= 0);
      if (unseen) {
        o.born.clear();
        o.late.clear();
        o.deep = null;
        return;
      }
      const level = Math.floor(exact);
      const pieces = this.sorts[n];
      const ready = (list: Piece<GrownPiece>[]) => list.length > 0 && list.every((p) => p.data !== undefined);
      const mid = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
      const ask = (list: Piece<GrownPiece>[], into: Job[]) => {
        const side = BED[0] * s.step[0] * 2 ** (list[0]?.level ?? 0);
        const high = BED[1] * s.step[1] * 2 ** (list[0]?.level ?? 0);
        const far = (p: Piece<GrownPiece>) => Math.hypot((p.i + 0.5) * side - mid[0], (p.j + 0.5) * high - mid[1]);
        for (const p of list.slice().sort((a, b) => far(a) - far(b))) {
          const job = pieces.job(p, crew, { kind: 'grown', sort: n, level: p.level, i: p.i, j: p.j });
          if (job) into.push(job);
        }
      };
      const target = this.need(n, level, box, doc);
      ask(target, want.now);
      if (!target.every((p) => p.done === p.rev)) complete = false;
      const all = this.seconds(now) - 10;
      if (o.deep === null || instant) {
        if (!instant && !ready(target)) {
          // (at first things come up piece by piece)
          o.deep = exact;
        } else {
          o.deep = exact;
          o.born = new Map(target.map((p) => [p.key, instant ? all : this.seconds(now)]));
        }
      }
      // ---- the shown scale follows the view's, and goes over to the next lattice only when that is ready
      let at = Math.floor(o.deep);
      const step = instant ? 0 : Math.max(0.02, dt * FOLLOW * (1 + Math.abs(exact - o.deep)));
      let to = Math.abs(exact - o.deep) <= step ? exact : o.deep + Math.sign(exact - o.deep) * step;
      for (let guard = 0; guard < 4 && Math.floor(to) !== at; guard++) {
        const next = at + Math.sign(Math.floor(to) - at);
        const list = this.need(n, next, box, doc);
        if (!ready(list)) {
          if (next !== level) ask(list, want.now);
          // (left far behind, the view has nothing to do with what is shown: it is begun anew where the view is)
          if (Math.abs(exact - o.deep) > 1.6 && ready(target)) {
            o.deep = to = exact;
            at = level;
            o.born = new Map(target.map((p) => [p.key, this.seconds(now)]));
          } else to = next > at ? at + 0.9999 : at;
          break;
        }
        o.born = new Map(list.map((p) => [p.key, all]));
        at = next;
      }
      o.deep = to;
      if (Math.abs(to - exact) > 1e-4) g.moving = true;
      const seen = new Map<string, number>();
      const late = new Set<string>();
      for (const p of this.need(n, at, box, doc)) {
        if (p.data === undefined) {
          late.add(p.key);
          continue;
        }
        const born = o.born.get(p.key) ?? (o.late.has(p.key) ? this.seconds(now) : all);
        seen.set(p.key, born);
        if (this.seconds(now) - born < COME) g.moving = true;
        if (p.data.things.length) shown.push({ piece: p, sort: n, born });
      }
      o.born = seen;
      o.late = late;
      this.inView[n] = target.length;
      // (what lies past the view's edges is made next: the map may be moved any way)
      if (!instant) ask(this.need(n, level, box, doc, AHEAD * css), want.soon);
      // (the lattices on both sides are got ready while the hand rests)
      if (!instant && !want.now.length && s.px) {
        const part = exact - level;
        if (part < 0.6 && level > 0) ask(this.need(n, level - 1, box, doc), want.soon);
        if (part > 0.4) ask(this.need(n, level + 1, box, doc), want.soon);
      }
    });
    this.merge(g, shown, doc, box, v, instant);
    return complete;
  }

  private merge(g: Growth, shown: { piece: Piece<GrownPiece>; sort: number; born: number }[], doc: DrawnDoc, box: Box, v: View, instant: boolean) {
    if (doc.stamps !== this.stampsOf) {
      this.stampsOf = doc.stamps;
      this.stamps = Object.values(doc.stamps).map((s) => ({ s, id: this.drawings.id(s.art, s.variant) }));
      this.rev++;
    }
    const least = 2.5 * cssMpp(v);
    const most = 2400 * cssMpp(v);
    const stamps = this.stamps.filter(({ s, id }) => {
      if (id < 0 || s.size < least || s.size > most) return false;
      const r = s.size * 2.2;
      return s.x + r > box.x0 && s.x - r < box.x1 && s.y + r > box.y0 && s.y - r < box.y1;
    });
    const stamp = `${this.rev}|${shown.map((c) => c.piece.key + c.born.toFixed(1)).join()}|${stamps.length}|${stamps.length ? stamps[0].s.id + stamps[stamps.length - 1].s.id : ''}`;
    if (stamp === g.stamp) return;
    g.stamp = stamp;
    let total = stamps.length;
    for (const c of shown) total += c.piece.data!.ids.length;
    const from: [number, number] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    g.from = from;
    // (what lies flat first, then all from the top of the sheet down: put into narrow rows by their feet, for a full sorting of so many would be felt)
    const keys = new Float32Array(total);
    const at = new Uint32Array(total * 2);
    let n = 0;
    let low = Infinity;
    let high = -Infinity;
    shown.forEach((c, k) => {
      const side = this.sorts[c.sort].box(c.piece.level, c.piece.i, c.piece.j);
      const { ids, things } = c.piece.data!;
      const y0 = side.y0 - from[1];
      for (let i = 0; i < ids.length; i++, n++) {
        const y = y0 + things[i * THING + 1];
        keys[n] = ids[i] >= 0 && this.drawings.flat(ids[i]) ? -Infinity : y;
        if (y < low) low = y;
        if (y > high) high = y;
        at[n * 2] = k;
        at[n * 2 + 1] = i;
      }
    });
    stamps.forEach(({ s, id }, i) => {
      const y = s.y - from[1];
      keys[n] = this.drawings.flat(id) ? -Infinity : y;
      if (y < low) low = y;
      if (y > high) high = y;
      at[n * 2] = 0xffffffff;
      at[n * 2 + 1] = i;
      n++;
    });
    const bands = 8192;
    const per = (bands - 2) / Math.max(1e-6, high - low);
    const band = (y: number) => (y === -Infinity ? 0 : 1 + Math.floor((y - low) * per));
    const starts = new Uint32Array(bands + 1);
    for (let i = 0; i < n; i++) starts[band(keys[i]) + 1]++;
    for (let i = 0; i < bands; i++) starts[i + 1] += starts[i];
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[starts[band(keys[i])]++] = i;
    if (g.merged.length < n * ROW) g.merged = new Float32Array(Math.ceil(n * 1.3) * ROW);
    const out = g.merged;
    const sides = shown.map((c) => this.sorts[c.sort].box(c.piece.level, c.piece.i, c.piece.j));
    g.tallest = new Array(STAMPS + 1).fill(0);
    for (let q = 0; q < n; q++) {
      const i = order[q];
      const k = at[i * 2];
      const w = q * ROW;
      if (k === 0xffffffff) {
        const { s, id } = stamps[at[i * 2 + 1]];
        out[w] = s.x - from[0];
        out[w + 1] = s.y - from[1];
        out[w + 2] = out[w + 3] = s.size;
        out[w + 4] = id;
        out[w + 5] = STAMPS;
        out[w + 6] = 0;
        out[w + 7] = -10;
        out[w + 8] = s.rot ?? 0;
        out[w + 9] = s.flip ? 1 : 0;
        if (s.size > g.tallest[STAMPS]) g.tallest[STAMPS] = s.size;
        continue;
      }
      const c = shown[k];
      const t = at[i * 2 + 1] * THING;
      const { ids, things } = c.piece.data!;
      out[w] = sides[k].x0 - from[0] + things[t];
      out[w + 1] = sides[k].y0 - from[1] + things[t + 1];
      out[w + 2] = things[t + 2];
      out[w + 3] = things[t + 3];
      out[w + 4] = ids[at[i * 2 + 1]];
      out[w + 5] = c.sort;
      out[w + 6] = things[t + 6];
      out[w + 7] = c.born;
      out[w + 8] = 0;
      out[w + 9] = 0;
      const tall = Math.max(things[t + 2], things[t + 3]);
      if (tall > g.tallest[c.sort]) g.tallest[c.sort] = tall;
    }
    g.count = n;
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rows.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, out.subarray(0, n * ROW), instant ? gl.STREAM_DRAW : gl.DYNAMIC_DRAW);
    this.inBuffer = g;
  }
  /** Whose things are in the buffer now. */
  private inBuffer: Growth | null = null;

  /** Sees to the greater pictures of what is seen large. True: they are all there. */
  private look(g: Growth, v: View, box: Box, now: number): boolean {
    if (now - this.lookedAt < 120 && this.ready) return this.ready;
    this.lookedAt = now;
    this.ready = true;
    if (!g.tallest.some((t) => t / v.mpp > 110)) return true;
    const largest = new Map<number, number>();
    const reach = Math.max(...g.tallest);
    for (let q = 0; q < g.count; q++) {
      const w = q * ROW;
      const px = Math.max(g.merged[w + 2], g.merged[w + 3] / 2) / v.mpp;
      const id = g.merged[w + 4];
      if (px < 70 || id < 0 || px <= (largest.get(id) ?? 0)) continue;
      const x = g.merged[w] + g.from[0];
      const y = g.merged[w + 1] + g.from[1];
      if (x < box.x0 - reach || x > box.x1 + reach || y < box.y0 || y > box.y1 + reach) continue;
      largest.set(id, px);
    }
    for (const [id, px] of largest) if (!this.drawings.see(id, px * 1.15, now)) this.ready = false;
    return this.ready;
  }
  private ready = true;

  draw(g: Growth, v: View, style: DrawnStyle, box: Box, now: number): boolean {
    if (!g.count) return true;
    const { gl, p } = this;
    const css = cssMpp(v);
    const all = this.look(g, v, box, now);
    p.use();
    gl.bindVertexArray(this.rows.vao);
    if (this.inBuffer !== g) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.rows.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, g.merged.subarray(0, g.count * ROW), gl.DYNAMIC_DRAW);
      this.inBuffer = g;
    }
    gl.uniform2f(p.at('uSize'), v.w, v.h);
    gl.uniform2f(p.at('uOff'), g.from[0] - v.x0, g.from[1] - v.y0);
    gl.uniform1f(p.at('uMpp'), v.mpp);
    gl.uniform1f(p.at('uU'), v.u);
    gl.uniform1f(p.at('uNow'), this.seconds(now));
    gl.uniform1fv(p.at('uTurn[0]'), [...g.shown.map((s) => (s.deep === null ? 0 : s.deep - Math.floor(s.deep))), 0]);
    gl.uniform1f(p.at('uSeen'), smooth(0, 1, (SORTS[LITTER_AT].m / css - 2.2) / 6));
    const a = style.art;
    gl.uniform3f(p.at('uTint'), a.tint[0] / 255, a.tint[1] / 255, a.tint[2] / 255);
    gl.uniform3f(p.at('uHow'), a.saturate, a.light, a.amount);
    hold(gl, p, 'uDrawings', 0, gl.TEXTURE_2D, this.drawings.table);
    const [small, middle, great] = this.drawings.textures;
    hold(gl, p, 'uSmall', 1, gl.TEXTURE_2D_ARRAY, small);
    hold(gl, p, 'uMiddle', 2, gl.TEXTURE_2D_ARRAY, middle ?? small);
    hold(gl, p, 'uGreat', 3, gl.TEXTURE_2D_ARRAY, great ?? small);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.count);
    return all;
  }

  /** How many pieces of each sort the view needed last: a great window needs many. */
  private inView: number[] = SORTS.map(() => 0);

  trim() {
    this.sorts.forEach((p, n) => p.trim(Math.max(260, this.inView[n] * 2 + 60)));
  }
}
