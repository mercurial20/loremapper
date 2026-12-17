import type { Box, DrawnDoc } from '../../../model/drawn/types';
import type { Made } from '../crew.worker';
import type { Cells } from './Cells';
import { partOf } from './Cells';
import type { Crew, Job } from './Crew';
import { hold, program, rows, wrap, type GL, type Program, type View } from './gl';
import { Pieces } from './Pieces';

/*
 * Towns, roads and realms: pieces painted by the crew (see ../built.ts) and laid over the ground.
 * When the scale changes, the pieces of the new one come up over the old ones, and only then do
 * the old go, so that the ground is never seen through a roof.
 */

const TILE = 512;

const VERTEX = `
in vec2 aNone;
uniform vec4 uRect; uniform vec4 uPart; uniform vec2 uSize;
out vec2 vAt;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = mix(uRect.xy, uRect.zw, c);
  vAt = uPart.xy + uPart.z * c;
  gl_Position = vec4(p.x / uSize.x * 2. - 1., 1. - p.y / uSize.y * 2., 0., 1.);
}
`;
const FRAGMENT = `
in vec2 vAt;
uniform sampler2D uPicture; uniform float uAlpha;
out vec4 color;
void main() { color = texture(uPicture, vAt) * uAlpha; }
`;

export interface BuiltPiece {
  /** null: nothing is built there. */
  picture: WebGLTexture | null;
}

export class BuiltLayer {
  private gl: GL;
  private p: Program;
  private quad: ReturnType<typeof rows>;
  /** Pieces for each fineness of the screen. */
  private by = new Map<number, Pieces<BuiltPiece>>();
  /** Which pieces would be better with a greater drawing. */
  private waiting = new Map<string, Set<string>>();
  private greater: (want: string) => void;

  constructor(gl: GL, greater: (want: string) => void) {
    this.gl = gl;
    this.greater = greater;
    this.p = program(gl, VERTEX, FRAGMENT);
    this.quad = rows(gl, this.p, [['aNone', 2]], false);
  }

  pieces(u: number): Pieces<BuiltPiece> {
    let p = this.by.get(u);
    if (!p) {
      this.by.set(u, (p = new Pieces<BuiltPiece>(`built@${u}`, [TILE, TILE], (made, had) => this.take(made, had), (d) => d.picture && this.gl.deleteTexture(d.picture))));
    }
    return p;
  }

  private take(made: Made | null, had: BuiltPiece | undefined): BuiltPiece | undefined {
    if (made?.kind !== 'built') return had ?? { picture: null };
    const { gl } = this;
    if (had?.picture) gl.deleteTexture(had.picture);
    if (!made.img) return { picture: null };
    const picture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    // (a picture from a canvas bears its colours premultiplied already)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, made.img);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    wrap(gl, gl.TEXTURE_2D, false, gl.LINEAR, gl.LINEAR);
    made.img.close();
    return { picture };
  }

  stale(boxes: Box[] | null, crew: Crew) {
    for (const p of this.by.values()) p.stale(boxes, crew, 0.1);
  }

  /** A greater drawing has come: the pieces that wanted it are painted with it. */
  came(want: string, crew: Crew) {
    const keys = this.waiting.get(want);
    this.waiting.delete(want);
    if (!keys) return;
    for (const p of this.by.values()) for (const t of p.map.values()) if (keys.has(t.key) && !crew.making(t.key)) t.rev++;
  }

  readyAt(cells: Cells<BuiltPiece>, [x, y]: [number, number]) {
    if (cells.level === null) return false;
    const side = TILE * 2 ** cells.level;
    const c = cells.cells.get(`${Math.floor(x / side)}/${Math.floor(y / side)}`);
    const p = c?.a;
    return !!p && p.done === p.rev && p.level === cells.source && !!p.data?.picture;
  }

  plan(cells: Cells<BuiltPiece>, v: View, doc: DrawnDoc, box: Box, now: number, instant: boolean, crew: Crew, want: { now: Job[]; soon: Job[] }, first?: [number, number]): boolean {
    const pieces = this.pieces(v.u);
    const target = cells.aim(Math.log2(v.mpp) + 0.35);
    const top = Math.max(target, Math.ceil(Math.log2(Math.max(doc.w, doc.h) / TILE)));
    const job = (p: ReturnType<typeof pieces.at>): Job | null => {
      const mpp = 2 ** p.level;
      const made = pieces.job(p, crew, { kind: 'built', win: { x0: p.i * TILE * mpp, y0: p.j * TILE * mpp, mpp, w: TILE, h: TILE, u: v.u } });
      if (!made) return null;
      const done = made.done;
      made.done = (m) => {
        done(m);
        if (m?.kind !== 'built') return;
        for (const w of m.wanted) {
          let set = this.waiting.get(w);
          if (!set) this.waiting.set(w, (set = new Set()));
          set.add(p.key);
          this.greater(w);
        }
      };
      return made;
    };
    const need = cells.plan(pieces, target, top, box, doc.w, doc.h, now, instant);
    const side = TILE * 2 ** target;
    const mid = first ?? [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    const far = (p: { i: number; j: number }) => Math.hypot((p.i + 0.5) * side - mid[0], (p.j + 0.5) * side - mid[1]);
    need.sort((a, b) => far(a) - far(b));
    const before = want.now.length;
    for (const p of need) {
      const q = job(p);
      if (q) {
        // Only the piece at the new settlement may jump the ground queue.
        if (first && p.i === Math.floor(first[0] / side) && p.j === Math.floor(first[1] / side)) want.now.unshift(q);
        else want.now.push(q);
      }
    }
    if (instant || want.now.length > before) return need.every((p) => p.done === p.rev);
    for (let k = target + 1; k <= Math.min(top, target + 3); k++) {
      const [w, h] = [(box.x1 - box.x0) * 0.4, (box.y1 - box.y0) * 0.4];
      const [i0, i1, j0, j1] = pieces.span(k, { x0: box.x0 - w, y0: box.y0 - h, x1: box.x1 + w, y1: box.y1 + h }, doc.w, doc.h);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const q = job(pieces.at(k, i, j));
          if (q) want.soon.push(q);
        }
    }
    return true;
  }

  draw(cells: Cells<BuiltPiece>, v: View, now: number) {
    const { gl, p } = this;
    if (cells.level === null) return;
    const level = cells.level;
    const side = TILE * 2 ** level;
    p.use();
    gl.bindVertexArray(this.quad.vao);
    gl.uniform2f(p.at('uSize'), v.w, v.h);
    const put = (c: { i: number; j: number }, t: { level: number; data: BuiltPiece | undefined }, alpha: number) => {
      if (!t.data?.picture || alpha <= 0) return;
      // (its sides fall where they fall, between the screen's points too: put on whole points all would tremble as the scale changes)
      gl.uniform4f(p.at('uRect'), (c.i * side - v.x0) / v.mpp, (c.j * side - v.y0) / v.mpp, ((c.i + 1) * side - v.x0) / v.mpp, ((c.j + 1) * side - v.y0) / v.mpp);
      gl.uniform4f(p.at('uPart'), ...partOf(level, c.i, c.j, t), 0);
      gl.uniform1f(p.at('uAlpha'), alpha);
      hold(gl, p, 'uPicture', 0, gl.TEXTURE_2D, t.data.picture);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    for (const c of cells.cells.values()) {
      const m = cells.mix(c, now);
      if (c.b) put(c, c.b, Math.min(1, m * 2));
      if (c.a) put(c, c.a, c.b ? 1 - Math.max(0, m * 2 - 1) : 1);
    }
  }

  trim(inView: number) {
    for (const p of this.by.values()) p.trim(Math.max(160, inView * 2 + 60));
  }
}
