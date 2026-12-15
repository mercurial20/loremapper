import type { Box, DrawnDoc } from '../../../model/drawn/types';
import { RIBBON, WAY, type LinesMade } from '../ribbons';
import { RIVER_CUT } from '../field';
import type { DrawnStyle, Rgb } from '../styles';
import type { Crew, Job } from './Crew';
import { cssMpp, program, rows, smooth, type GL, type Program, type View } from './gl';

/*
 * Rivers while they are lines, roads while they are dashes, and borders. Their bands are made for
 * a window somewhat larger than the view and kept until the view leaves it; their breadth and
 * their dashes are told by the view's own scale, and dashes part in two, or come together, softly.
 */

const VERTEX = `
in vec2 aAt; in vec2 aMove; in vec2 aOut; in float aSide; in float aHalf; in float aAlong; in float aShare; in float aDeep; in vec3 aColor; in float aLook; in float aBroad;
uniform vec2 uSize; uniform vec2 uOff; uniform float uMpp; uniform float uU; uniform float uTurn;
uniform int uKind; uniform float uMore; uniform float uCut;
out float vV; out float vHalf; out float vAlong; out float vDeep; out vec3 vColor; out float vReal; out float vCut; flat out int vLook; out vec3 vSlope; out vec2 vOut;
void main() {
  float css = uMpp * uU;
  float real = aHalf / css;
  float half_ = uKind == 0 ? max(real, .42 + .55 * min(1., aShare * 1.6)) + uMore : uKind == 1 ? max(aLook == 1. ? 1.15 : .85, real) : uMore;
  // (a slope: so far down to the right of its edge, and less far to the left if it falls away there too)
  vSlope = vec3(real, aLook > .5 ? real * .62 : 0., aHalf / css) * uU;
  vOut = aOut;
  if (uKind == 3) half_ = aSide > 0. ? real : vSlope.y / uU;
  float wide = half_ * uU + 1.;
  vec2 p = (aAt + uOff + aMove * uTurn) / uMpp + aOut * aSide * wide;
  vV = aSide * wide;
  vHalf = half_ * uU;
  vAlong = aAlong;
  vDeep = aDeep / css;
  vColor = aColor;
  vReal = real;
  vCut = log2(max(aBroad, 1e-3)) - uCut;
  vLook = int(aLook + .5);
  gl_Position = vec4(p.x / uSize.x * 2. - 1., 1. - p.y / uSize.y * 2., 0., 1.);
}
`;
const FRAGMENT = `
in float vV; in float vHalf; in float vAlong; in float vDeep; in vec3 vColor; in float vReal; in float vCut; flat in int vLook; in vec3 vSlope; in vec2 vOut;
uniform vec2 uHatch;
uniform int uKind; uniform float uMore; uniform vec3 uInk; uniform float uPeriod; uniform float uTurnDash; uniform float uCssPeriod; uniform float uAlpha;
out vec4 color;
// how much of a dash is at x of its period: its ends as soft as a pixel
float dash(float x, float a, float b, float soft) { return clamp((x - a) / soft + .5, 0., 1.) * clamp((b - x) / soft + .5, 0., 1.); }
float marks(float s, float period) {
  float x = fract(s / period);
  float soft = max(fwidth(s) / period, 1e-5);
  if (vLook == 1) return 1.;
  if (vLook == 2) { x = fract(x * (uKind == 1 ? 2. : 3.)); return dash(x, .1, uKind == 1 ? .55 : .45, soft * 3.); }
  if (vLook == 3) return dash(x, .02, .34, soft) + dash(x, .52, .66, soft);
  if (uKind == 1) return dash(x, .02, .56, soft);
  return dash(x, .02, .5, soft) + dash(x, .71, .81, soft);
}
// the lines a pen hatches a slope with, from its edge down: each as long as chance has it, and thinner towards its end
float hatch(float s, float t, float period, float wide) {
  float x = s / period;
  float i = floor(x);
  float h = fract(sin(i * 12.9898 + 4.1) * 43758.5453);
  float l = .42 + .55 * h;
  float px = abs(fract(x) - .5 - .2 * (h - .5)) * period / max(fwidth(s), 1e-6);
  return clamp(wide * (1. - t / l) + .5 - px, 0., 1.) * step(t, l);
}
void main() {
  if (uKind == 3) {
    float w = vV > 0. ? vSlope.x : vSlope.y;
    float t = abs(vV) / max(w, .5);
    float seen = smoothstep(1.2, 4., vSlope.x);
    // (the light is from the upper left: what falls away from it lies in shade)
    float f = dot(vOut * sign(vV), vec2(-.72, -.69));
    float fall = t >= 1. ? 0. : (1. - t) * (1. - .35 * t);
    vec2 lines = t < 1. ? vec2(hatch(vAlong, t, uHatch.x, uMore), hatch(vAlong, t, uHatch.x * 2., uMore)) : vec2(0.);
    float pen = mix(lines.x, lines.y, uHatch.y) * (f < 0. ? .8 : .42) * smoothstep(2.5, 7., w);
    float edge = clamp(uMore * 1.1 + .5 - abs(vV), 0., 1.) * .85;
    // (from near one stands on it, and the shade would only hide what lies there)
    float near = 1. - .62 * smoothstep(500., 2600., vSlope.x / uMore);
    float dark = max(max(pen * near, edge) * seen, fall * clamp(.1 - .5 * f, 0., .55) * seen * near);
    float light = fall * clamp(f, 0., 1.) * .42 * seen * near * (1. - dark);
    color = vec4(uInk * dark + vec3(1., .96, .85) * light, dark + light) * uAlpha;
    return;
  }
  float a = clamp(vHalf + .5 - abs(vV), 0., 1.) * uAlpha;
  if (uKind == 0) {
    // (the line goes only where the ground that is shown has the river cut into it)
    a *= 1. - smoothstep(2.4, 4., vReal) * smoothstep(0., .25, vCut);
    a *= uMore > 0. ? smoothstep(-.2, .8, vDeep) : smoothstep(-3., -1.5, vDeep);
  } else {
    if (uKind == 1) a *= 1. - smoothstep(1.1, 1.6, vReal);
    if (uPeriod > 0.) a *= mix(marks(vAlong, uPeriod), marks(vAlong, uPeriod * 2.), uTurnDash);
  }
  vec3 c = uKind == 0 ? uInk : vColor;
  color = vec4(c, 1.) * a;
}
`;

const hex = (c: string): Rgb => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];

interface Bands {
  level: number;
  box: Box;
  rev: number;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  order: WebGLBuffer;
  parts: LinesMade['parts'];
}

/** The bands of one view: those shown, and how the next were asked for. */
export class LinesSeen {
  bands: Bands | null = null;
  asked = '';
}

export class LineLayer {
  rev = 1;
  private gl: GL;
  private p: Program;
  constructor(gl: GL) {
    this.gl = gl;
    this.p = program(gl, VERTEX, FRAGMENT);
  }

  /** Asks for the bands if those at hand do not do. True: they do. */
  plan(seen: LinesSeen, v: View, doc: DrawnDoc, style: DrawnStyle, box: Box, crew: Crew, want: Job[], instant: boolean): boolean {
    const css = cssMpp(v);
    const exact = Math.log2(css);
    const had = seen.bands;
    // (held a little past its bounds, for a view at rest on one)
    const level = had && Math.abs(exact - (had.level + 0.5)) < 0.56 ? had.level : Math.floor(exact);
    const inside = !!had && had.box.x0 <= Math.max(0, box.x0) && had.box.y0 <= Math.max(0, box.y0) && had.box.x1 >= Math.min(doc.w, box.x1) && had.box.y1 >= Math.min(doc.h, box.y1);
    if (had && had.rev === this.rev && had.level === level && inside) return true;
    const [w, h] = [(box.x1 - box.x0) * (instant ? 0.02 : 0.5), (box.y1 - box.y0) * (instant ? 0.02 : 0.5)];
    const wide: Box = { x0: box.x0 - w, y0: box.y0 - h, x1: box.x1 + w, y1: box.y1 + h };
    const key = `lines/${instant ? Math.round(box.x0) + '/' + Math.round(box.y0) + '/' + Math.round(w * 1000) : 'view'}`;
    if (crew.making(key)) return false;
    const rev = this.rev;
    want.push({
      key,
      ask: { kind: 'lines', level, box: wide, ink: { border: style.border, road: style.road } },
      done: (made) => {
        if (made?.kind !== 'lines') return;
        this.drop(seen);
        seen.bands = { ...this.upload(made), level, box: wide, rev };
      },
    });
    return false;
  }

  private upload(made: LinesMade) {
    const { gl } = this;
    const { vao, buffer } = rows(gl, this.p, RIBBON, false);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, made.corners, gl.STATIC_DRAW);
    const order = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, made.order, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, buffer, order, parts: made.parts };
  }

  drop(seen: LinesSeen) {
    const b = seen.bands;
    if (!b) return;
    this.gl.deleteVertexArray(b.vao);
    this.gl.deleteBuffer(b.buffer);
    this.gl.deleteBuffer(b.order);
    seen.bands = null;
  }

  /** `ground`: the coarsest scale of the ground shown beneath. */
  draw(seen: LinesSeen, v: View, doc: DrawnDoc, style: DrawnStyle, ground: number) {
    const b = seen.bands;
    if (!b) return;
    const { gl, p } = this;
    const css = cssMpp(v);
    const exact = Math.log2(css);
    const [slopes, rivers, roads, borders] = b.parts;
    p.use();
    gl.bindVertexArray(b.vao);
    gl.uniform2f(p.at('uSize'), v.w, v.h);
    gl.uniform2f(p.at('uOff'), b.box.x0 - v.x0, b.box.y0 - v.y0);
    gl.uniform1f(p.at('uMpp'), v.mpp);
    gl.uniform1f(p.at('uU'), v.u);
    gl.uniform1f(p.at('uCut'), Math.min(60, ground) + Math.log2(RIVER_CUT));
    gl.uniform1f(p.at('uTurn'), Math.max(0, Math.min(1, exact - b.level)));
    // (a period that the stretch told of holds a whole number of times)
    const dashes = (period: number) => {
      const way = WAY(2 ** b.level);
      const n = Math.log2(way / (period * css));
      const least = Math.ceil(n);
      gl.uniform1f(p.at('uPeriod'), way / 2 ** least);
      gl.uniform1f(p.at('uTurnDash'), smooth(0.3, 0.7, least - n));
    };
    const draw = (kind: number, from: number, count: number, more: number, ink: Rgb, alpha: number) => {
      if (!count) return;
      gl.uniform1i(p.at('uKind'), kind);
      gl.uniform1f(p.at('uMore'), more);
      gl.uniform3f(p.at('uInk'), ...ink);
      gl.uniform1f(p.at('uAlpha'), alpha);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, from * 4);
    };
    // (hatched as closely at any scale: every other line goes, or comes, as the scale turns)
    const close = Math.log2(6.5 * css);
    gl.uniform2f(p.at('uHatch'), 2 ** Math.floor(close), smooth(0.35, 0.65, close - Math.floor(close)));
    draw(3, 0, slopes, 0.7 * v.u, hex(style.ink), 1);
    draw(0, slopes, rivers, 0.75, hex(style.ink), 0.9);
    draw(0, slopes, rivers, 0, hex(style.river), 1);
    dashes(8.4);
    draw(1, slopes + rivers, roads, 0, [0, 0, 0], 0.95);
    if (doc.view.borders) {
      gl.uniform1f(p.at('uPeriod'), 0);
      draw(2, slopes + rivers + roads, borders, 4.5, [0, 0, 0], 0.16);
      dashes(16);
      draw(2, slopes + rivers + roads, borders, 0.9, [0, 0, 0], 0.9);
    }
  }
}
