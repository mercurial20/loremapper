import { fogBox, hasFog } from '../../../model/drawn/fog';
import type { DrawnDoc, Fog, FogStroke, Pt } from '../../../model/drawn/types';
import type { DrawnStyle, Rgb } from '../styles';
import { BILLOWS, CLOUD_FRAGMENT, INSIDE_FRAGMENT, INSIDE_VERTEX, LAY_FRAGMENT, OVER_FRAGMENT, SHEET_VERTEX, STRETCH_FRAGMENT, STRETCH_VERTEX } from './fog.glsl';
import { hold, program, rows, smooth, wrap, type GL, type Program, type View } from './gl';

/*
 * The fog of war, painted on a sheet of its own: it lies over the names too, which are not in the
 * scene's picture but written over it. Every frame's is told anew from the strokes, for it costs
 * the card little; a frame that shows the same of the same fog is the sheet as it was.
 */

/** Pixels of the picture to one of the sheet the fog is told on. */
const COARSE = 2;
/** The broadest billow and the finest, css pixels. */
const BROAD = 560;
const FINE = 5;

interface Kit {
  stretch: Program;
  inside: Program;
  lay: Program;
  cloud: Program;
  over: Program;
  stretches: ReturnType<typeof rows>;
  /** Where the program takes a stretch's two ends. */
  ends: [a: number, b: number];
  ring: ReturnType<typeof rows>;
  blank: WebGLVertexArrayObject;
}

/** Sheets to paint on: one stroke, all of them, the clouds. */
interface Sheets {
  w: number;
  h: number;
  stroke: Sheet;
  density: Sheet;
  clouds: Sheet;
  stencil: WebGLRenderbuffer;
}
interface Sheet {
  texture: WebGLTexture;
  target: WebGLFramebuffer;
}

/** What is told of a stroke in the view: its stretches in the buffer, the part of the sheet it touches, its outline. */
interface Told {
  s: FogStroke;
  from: number;
  many: number;
  box: [x0: number, y0: number, x1: number, y1: number];
  rings: Pt[][];
}

/** An outline cut to a window: what lies past a side of it is laid along that side. */
function cut(ring: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  let out = ring;
  for (const [axis, at, sign] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]] as const) {
    const from = out;
    out = [];
    for (let i = 0, q = from.length - 1; i < from.length; q = i++) {
      const [a, b] = [from[q], from[i]];
      const [ina, inb] = [(a[axis] - at) * sign >= 0, (b[axis] - at) * sign >= 0];
      if (ina !== inb) {
        const t = (at - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      if (inb) out.push(b);
    }
  }
  return out;
}

const rgb = (c: Rgb) => c.map((v) => v / 255) as Rgb;

export class FogLayer {
  readonly canvas = document.createElement('canvas');
  private gl: GL;
  private kit: Kit;
  private sheets: Sheets | null = null;
  /** What the canvas shows now. */
  private shown: { fog: Fog; key: string } | null = null;

  constructor(changed: () => void) {
    // (the sheet is laid over the map again while nothing of it has changed)
    const gl = this.canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.kit = this.make();
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.kit = this.make();
      this.sheets = this.shown = null;
      changed();
    });
  }

  destroy() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private make(): Kit {
    const { gl } = this;
    const stretch = program(gl, STRETCH_VERTEX, STRETCH_FRAGMENT);
    const inside = program(gl, INSIDE_VERTEX, INSIDE_FRAGMENT);
    const stretches = rows(gl, stretch, [['a', 2], ['b', 2]], true);
    gl.bindVertexArray(stretches.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(stretch.handle, 'corner');
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const ring = rows(gl, inside, [['at', 2]], false);
    return {
      stretch,
      inside,
      lay: program(gl, SHEET_VERTEX, LAY_FRAGMENT),
      cloud: program(gl, SHEET_VERTEX, CLOUD_FRAGMENT),
      over: program(gl, SHEET_VERTEX, OVER_FRAGMENT),
      stretches,
      ends: [gl.getAttribLocation(stretch.handle, 'a'), gl.getAttribLocation(stretch.handle, 'b')],
      ring,
      blank: gl.createVertexArray()!,
    };
  }

  private sheet(w: number, h: number): Sheets {
    const { gl } = this;
    const had = this.sheets;
    if (had?.w === w && had.h === h) return had;
    if (had) {
      for (const s of [had.stroke, had.density, had.clouds]) {
        gl.deleteTexture(s.texture);
        gl.deleteFramebuffer(s.target);
      }
      gl.deleteRenderbuffer(had.stencil);
    }
    const one = (format: number): Sheet => {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
      wrap(gl, gl.TEXTURE_2D, false, gl.LINEAR, gl.LINEAR);
      const target = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, target };
    };
    gl.activeTexture(gl.TEXTURE0);
    const [density, clouds, stroke] = [one(gl.R8), one(gl.RGBA8), one(gl.R8)];
    const stencil = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, stencil);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil);
    return (this.sheets = { w, h, stroke, density, clouds, stencil });
  }

  /**
   * The fog over a view, as a picture as large as the view; null where there is none. `through`: the
   * map maker is to see what it hides. `part`: from which metre to which of a planet's sheet is in view.
   */
  draw(v: View, doc: DrawnDoc, style: DrawnStyle, through: boolean, part: [number, number] = [0, doc.w]): HTMLCanvasElement | null {
    const { gl, canvas } = this;
    const { fog } = doc;
    if (!hasFog(fog) || gl.isContextLost()) return null;
    const key = [v.x0, v.y0, v.mpp, v.w, v.h, v.u, doc.w, doc.h, doc.seed, style.id, through, ...part].join();
    if (this.shown?.fog === fog && this.shown.key === key) return canvas;
    this.shown = { fog, key };
    if (canvas.width !== v.w || canvas.height !== v.h) {
      canvas.width = v.w;
      canvas.height = v.h;
    }
    const w = Math.ceil(v.w / COARSE);
    const h = Math.ceil(v.h / COARSE);
    const sheets = this.sheet(w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    this.density(sheets, v, doc, fog);
    this.clouds(sheets, v, doc, style);
    this.over(sheets, v, doc, style, through, part);
    return canvas;
  }

  /** The strokes one after another: each whole, then laid over those before it. */
  private density(to: Sheets, v: View, doc: DrawnDoc, fog: Fog) {
    const { gl, kit } = this;
    const mpp = v.mpp * COARSE;
    const { told, data } = this.tell(to, v, doc, fog, mpp);
    gl.viewport(0, 0, to.w, to.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.density.target);
    gl.clearColor(fog.all, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!told.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, kit.stretches.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
    gl.enable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    for (const t of told) {
      const [x0, y0, x1, y1] = t.box;
      gl.scissor(x0, y0, x1 - x0, y1 - y0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.stroke.target);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendEquation(gl.MAX);
      gl.blendFunc(gl.ONE, gl.ONE);
      const r = Math.max(0.7, t.s.r / mpp);
      kit.stretch.use();
      gl.uniform2f(kit.stretch.at('size'), to.w, to.h);
      gl.uniform1f(kit.stretch.at('r'), r);
      gl.uniform1f(kit.stretch.at('soft'), Math.max(1, r * t.s.soft));
      gl.bindVertexArray(kit.stretches.vao);
      this.from(t.from);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, t.many);
      for (const ring of t.rings) this.fill(to, ring);
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.density.target);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      kit.lay.use();
      hold(gl, kit.lay, 'stroke', 0, gl.TEXTURE_2D, to.stroke.texture);
      gl.uniform1f(kit.lay.at('dense'), t.s.dense);
      gl.uniform1f(kit.lay.at('hide'), t.s.hide ? 1 : 0);
      gl.bindVertexArray(kit.blank);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  /** The stretches are drawn from this one on. */
  private from(row: number) {
    const { gl, kit } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, kit.stretches.buffer);
    for (const [k, at] of kit.ends.entries()) gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 16, row * 16 + k * 8);
  }

  /** All that is seen of the strokes, in pixels of the sheet, upwards from its lower side. */
  private tell(to: Sheets, v: View, doc: DrawnDoc, fog: Fog, mpp: number): { told: Told[]; data: number[] } {
    const data: number[] = [];
    const told: Told[] = [];
    // (a stroke over a planet's seam is seen at both its sides, and so is one the view shows past it)
    const turns = doc.kind === 'planet' ? [-1, 0, 1] : [0];
    for (const s of fog.strokes) {
      const b = fogBox(s);
      const pad = Math.max(s.r / mpp, 1) + 2;
      const from = data.length / 4;
      const rings: Pt[][] = [];
      const box: Told['box'] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const by of turns) {
        const at = ([x, y]: Pt): Pt => [(x + by * doc.w - v.x0) / mpp, to.h - (y - v.y0) / mpp];
        const [x0, y1] = at([b.x0, b.y0]);
        const [x1, y0] = at([b.x1, b.y1]);
        if (x1 < -2 || y1 < -2 || x0 > to.w + 2 || y0 > to.h + 2) continue;
        box[0] = Math.min(box[0], x0 - 2);
        box[1] = Math.min(box[1], y0 - 2);
        box[2] = Math.max(box[2], x1 + 2);
        box[3] = Math.max(box[3], y1 + 2);
        // (points nearer one another than the brush can show are one)
        const gap = Math.max(0.5, (s.r / mpp) * 0.06);
        const pts = s.pts.map(at);
        let a = pts[s.ring ? pts.length - 1 : 0];
        for (let i = s.ring || pts.length === 1 ? 0 : 1; i < pts.length; i++) {
          const c = pts[i];
          if (i < pts.length - 1 && Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1]) < gap) continue;
          if (Math.max(a[0], c[0]) > -pad && Math.max(a[1], c[1]) > -pad && Math.min(a[0], c[0]) < to.w + pad && Math.min(a[1], c[1]) < to.h + pad) data.push(...a, ...c);
          a = c;
        }
        if (s.ring) {
          const in_ = cut(pts, -4, -4, to.w + 4, to.h + 4);
          if (in_.length > 2) rings.push(in_);
        }
      }
      const many = data.length / 4 - from;
      if (!many && !rings.length) continue;
      const part = [Math.max(0, Math.floor(box[0])), Math.max(0, Math.floor(box[1])), Math.min(to.w, Math.ceil(box[2])), Math.min(to.h, Math.ceil(box[3]))] as Told['box'];
      if (part[2] > part[0] && part[3] > part[1]) told.push({ s, from, many, box: part, rings });
    }
    return { told, data };
  }

  /** The inside of an outline, told by how many times it is gone round: an odd number is within. */
  private fill(to: Sheets, ring: Pt[]) {
    const { gl, kit } = this;
    kit.inside.use();
    gl.uniform2f(kit.inside.at('size'), to.w, to.h);
    gl.bindVertexArray(kit.ring.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, kit.ring.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...ring.flat(), 0, 0, to.w, 0, 0, to.h, to.w, to.h]), gl.STREAM_DRAW);
    gl.enable(gl.STENCIL_TEST);
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.ALWAYS, 0, 1);
    gl.stencilOp(gl.INVERT, gl.INVERT, gl.INVERT);
    gl.drawArrays(gl.TRIANGLE_FAN, 0, ring.length);
    gl.colorMask(true, true, true, true);
    gl.stencilFunc(gl.EQUAL, 1, 1);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.drawArrays(gl.TRIANGLE_STRIP, ring.length, 4);
    gl.disable(gl.STENCIL_TEST);
  }

  private clouds(to: Sheets, v: View, doc: DrawnDoc, style: DrawnStyle) {
    const { gl, kit } = this;
    const mpp = v.mpp * COARSE;
    const css = v.mpp * v.u;
    // (one broader than the broadest that is seen: it bends that one)
    const first = Math.max(0, Math.floor(Math.log2(doc.w / (BROAD * css))) - 1);
    const told = { cell: [] as number[], part: [] as number[], steps: [] as number[], round: [] as number[], seen: [] as number[] };
    for (let k = 0; k < BILLOWS; k++) {
      const n = 2 ** (first + k);
      const broad = doc.w / n;
      const px = broad / css;
      const [x, y] = [v.x0 / broad, v.y0 / broad];
      told.cell.push(Math.floor(x), Math.floor(y));
      told.part.push(x - Math.floor(x), y - Math.floor(y));
      told.steps.push(mpp / broad);
      told.round.push(n);
      const fine = smooth(FINE / 2, FINE * 2, px);
      told.seen.push((first + k ? 1 - smooth(BROAD, BROAD * 2, px) : 1) * fine * (Math.min(px, BROAD) / BROAD) ** 0.9);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.clouds.target);
    kit.cloud.use();
    hold(gl, kit.cloud, 'density', 0, gl.TEXTURE_2D, to.density.texture);
    gl.uniform2f(kit.cloud.at('size'), to.w, to.h);
    gl.uniform1i(kit.cloud.at('many'), BILLOWS);
    gl.uniform2iv(kit.cloud.at('cell'), told.cell);
    gl.uniform2fv(kit.cloud.at('part'), told.part);
    gl.uniform1fv(kit.cloud.at('steps'), told.steps);
    gl.uniform1iv(kit.cloud.at('round'), told.round);
    gl.uniform1fv(kit.cloud.at('seen'), told.seen);
    gl.uniform3fv(kit.cloud.at('light'), rgb(style.fog[0]));
    gl.uniform3fv(kit.cloud.at('shade'), rgb(style.fog[1]));
    gl.bindVertexArray(kit.blank);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private over(from: Sheets, v: View, doc: DrawnDoc, style: DrawnStyle, through: boolean, [west, east]: [number, number]) {
    const { gl, kit } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, v.w, v.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // (none past the sheet's edge)
    const x0 = Math.max(0, Math.round((west - v.x0) / v.mpp));
    const x1 = Math.min(v.w, Math.round((east - v.x0) / v.mpp));
    const y0 = Math.max(0, Math.round(-v.y0 / v.mpp));
    const y1 = Math.min(v.h, Math.round((doc.h - v.y0) / v.mpp));
    if (x1 <= x0 || y1 <= y0) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, v.h - y1, x1 - x0, y1 - y0);
    kit.over.use();
    hold(gl, kit.over, 'clouds', 0, gl.TEXTURE_2D, from.clouds.texture);
    gl.uniform2f(kit.over.at('size'), from.w * COARSE, from.h * COARSE);
    gl.uniform1f(kit.over.at('lift'), from.h * COARSE - v.h);
    gl.uniform3fv(kit.over.at('shade'), rgb(style.fog[1]));
    gl.uniform1f(kit.over.at('hatch'), through ? 6 * v.u : 0);
    gl.bindVertexArray(kit.blank);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }
}
