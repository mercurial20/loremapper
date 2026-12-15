import type { Pt } from '../../model/drawn/types';
import { program, type GL, type Program } from './scene/gl';
import type { Rgb } from './styles';

/*
 * A drawn map as a planet: its picture wrapped about a ball that is turned by hand. The sheet's
 * middle is where the equator meets the first meridian, and it is laid on as it is, so many
 * degrees to a metre each way. What it does not reach is open water, or bare land, as its edges are.
 */

/** Degrees to a metre: the sheet about the whole planet. */
const aroundAll = (w: number, h: number) => Math.min(360 / w, 180 / h);

const VERTEX = `
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  gl_Position = vec4(c, 0., 1.);
}
`;

const FRAGMENT = `
uniform vec2 uSize;
uniform float uR;
uniform vec2 uAt;
// the sheet's span, degrees, and how broad its edge fades
uniform vec2 uSpan;
uniform float uFade;
uniform sampler2D uMap;
uniform bool uHas;
// the sheet is a planet's own: it meets itself, and reaches both poles
uniform bool uRound;
uniform vec3 uBare;
uniform vec3 uDesk;
uniform vec3 uGlow;
uniform vec3 uInk;
uniform float uPx;
uniform bool uNet;
out vec4 color;
const float PI = 3.14159265;
vec3 seen(vec3 c) { return pow(max(c, 0.), vec3(1. / 2.2)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 sky(vec2 p, float r) {
  vec3 c = uDesk * (1.05 - .3 * length(p / uSize));
  // (stars, a few of them brighter)
  for (float s = 0.; s < 2.; s++) {
    vec2 q = gl_FragCoord.xy / (uPx * (s < 1. ? 26. : 61.)) + s * 17.;
    vec2 i = floor(q);
    float h = hash(i + s);
    vec2 at = .2 + .6 * vec2(hash(i + 3.1), hash(i + 7.7));
    float d = length(q - i - at) * (s < 1. ? 26. : 61.);
    if (h > .72) c += vec3(1., .94, .8) * smoothstep(s < 1. ? .9 : 1.5, 0., d) * (h - .6);
  }
  float out1 = max(0., r - 1.);
  return c + uGlow * (.5 * exp(-out1 * 26.) + .16 * exp(-out1 * 6.));
}
void main() {
  vec2 p = gl_FragCoord.xy - uSize * .5;
  vec2 q = p / uR;
  float r = length(q);
  if (r >= 1.) {
    vec3 c = sky(p, r);
    color = vec4(seen(mix(uInk, c, clamp((r - 1.) * uR / uPx, 0., 1.))), 1.);
    return;
  }
  float z = sqrt(1. - r * r);
  float sl = sin(uAt.y), cl = cos(uAt.y);
  float lat = asin(clamp(z * sl + q.y * cl, -1., 1.));
  float lon = atan(q.x, z * cl - q.y * sl) + uAt.x;
  vec2 deg = vec2(mod(lon * 180. / PI + 180., 360.) - 180., lat * 180. / PI);
  vec2 uv = vec2(deg.x / uSpan.x, -deg.y / uSpan.y) + .5;
  // (how fast the picture runs by here, told without the leap where the meridians meet)
  vec2 whole = vec2(360. / uSpan.x, 1e6);
  vec2 gx = dFdx(uv), gy = dFdy(uv);
  gx -= whole * round(gx / whole);
  gy -= whole * round(gy / whole);
  vec3 c = uBare;
  vec2 in2 = (.5 - abs(uv - .5)) * uSpan;
  float there = uRound ? 1. : smoothstep(0., uFade, min(in2.x, in2.y));
  // (about the very poles all meridians are one)
  if (!uRound) there *= smoothstep(90., 84., abs(deg.y));
  if (uHas && there > 0.) c = mix(c, textureGrad(uMap, uv, gx, gy).rgb, there);
  if (uNet) {
    vec2 g = abs(fract(deg / 15. + .5) - .5) * 15.;
    vec2 w = vec2(fwidth(lon), fwidth(lat)) * 180. / PI;
    if (w.x > 90.) w.x = 1.;
    float l = max(1. - g.x / max(w.x, 1e-4) / uPx, 1. - g.y / max(w.y, 1e-4) / uPx);
    c = mix(c, uInk, clamp(l, 0., 1.) * .3 * smoothstep(90., 80., abs(deg.y)));
  }
  // light from the upper left, the far side in shade
  vec3 n = vec3(q, z);
  float lit = dot(n, normalize(vec3(-.45, .5, .85)));
  c *= .42 + .68 * smoothstep(-.25, .95, lit);
  c += uGlow * .22 * pow(1. - z, 3.);
  color = vec4(seen(mix(c, uInk, clamp((r - 1.) * uR / uPx / 1.6 + 1.2, 0., 1.) * .9)), 1.);
}
`;

/** Where the ball is seen from: degrees, and its breadth as a share of the view's shorter side. */
export interface GlobeView {
  lon: number;
  lat: number;
  near: number;
}

export interface GlobeLook {
  desk: Rgb;
  glow: Rgb;
  ink: Rgb;
  /** Parallels and meridians every fifteen degrees. */
  net: boolean;
}

const RAD = Math.PI / 180;

export class Globe {
  readonly canvas: HTMLCanvasElement;
  /** Degrees to a metre of the map. */
  k = 1;
  private gl: GL;
  private p: Program;
  private map: WebGLTexture | null = null;
  private bare: Rgb = [140, 170, 165];
  private w: number;
  private h: number;
  private round: boolean;

  /** `w`, `h`: the map's sides, metres; `round`: it is a planet's own sheet. */
  constructor(canvas: HTMLCanvasElement, w: number, h: number, round = false) {
    this.round = round;
    this.canvas = canvas;
    this.w = w;
    this.h = h;
    this.k = aroundAll(w, h);
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.p = program(gl, VERTEX, FRAGMENT);
  }

  /** The map's picture, all of it. What lies past its sides has the colour most of its edge has. */
  wear(picture: HTMLCanvasElement) {
    const { gl } = this;
    if (this.map) gl.deleteTexture(this.map);
    this.map = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, this.round ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const many = gl.getExtension('EXT_texture_filter_anisotropic');
    if (many) gl.texParameterf(gl.TEXTURE_2D, many.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.bare = edgeOf(picture);
  }

  draw(v: GlobeView, look: GlobeLook, u: number) {
    const { gl, p, canvas } = this;
    const c = (v3: Rgb) => v3.map((x) => Math.pow(x / 255, 2.2)) as Rgb;
    gl.viewport(0, 0, canvas.width, canvas.height);
    p.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.map);
    gl.uniform1i(p.at('uMap'), 0);
    gl.uniform1i(p.at('uHas'), this.map ? 1 : 0);
    gl.uniform2f(p.at('uSize'), canvas.width, canvas.height);
    gl.uniform1f(p.at('uR'), this.radius(v));
    gl.uniform2f(p.at('uAt'), v.lon * RAD, v.lat * RAD);
    gl.uniform2f(p.at('uSpan'), this.w * this.k, this.h * this.k);
    // (a sheet that goes all about meets itself: there its edge is hardly faded)
    gl.uniform1f(p.at('uFade'), this.w * this.k > 359 ? 0.6 : Math.min(this.w, this.h) * this.k * 0.03);
    gl.uniform3f(p.at('uBare'), ...c(this.bare));
    gl.uniform3f(p.at('uDesk'), ...c(look.desk));
    gl.uniform3f(p.at('uGlow'), ...c(look.glow));
    gl.uniform3f(p.at('uInk'), ...c(look.ink));
    gl.uniform1f(p.at('uPx'), u);
    gl.uniform1i(p.at('uRound'), this.round ? 1 : 0);
    gl.uniform1i(p.at('uNet'), look.net ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** The ball's radius, pixels of the canvas. */
  radius(v: GlobeView): number {
    return (Math.min(this.canvas.width, this.canvas.height) / 2) * v.near;
  }

  /** The point of the map under a point of the canvas; null: off the ball, or past the sheet. */
  at(v: GlobeView, x: number, y: number): Pt | null {
    const R = this.radius(v);
    const qx = (x - this.canvas.width / 2) / R;
    const qy = (this.canvas.height / 2 - y) / R;
    const r = Math.hypot(qx, qy);
    if (r >= 1) return null;
    const z = Math.sqrt(1 - r * r);
    const sl = Math.sin(v.lat * RAD);
    const cl = Math.cos(v.lat * RAD);
    const lat = Math.asin(Math.max(-1, Math.min(1, z * sl + qy * cl))) / RAD;
    const lon = Math.atan2(qx, z * cl - qy * sl) / RAD + v.lon;
    const m: Pt = [this.w / 2 + ((((lon + 180) % 360) + 360) % 360 - 180) / this.k, this.h / 2 - lat / this.k];
    return m[0] >= 0 && m[1] >= 0 && m[0] <= this.w && m[1] <= this.h ? m : null;
  }

  /** A point of the map, as the ball is turned to have it in the middle. */
  facing([x, y]: Pt): { lon: number; lat: number } {
    return { lon: (x - this.w / 2) * this.k, lat: Math.max(-88, Math.min(88, (this.h / 2 - y) * this.k)) };
  }

  destroy() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** The colour most of a picture's edge has. */
function edgeOf(picture: HTMLCanvasElement): Rgb {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, 0, 0, n, n);
  const d = ctx.getImageData(0, 0, n, n).data;
  const all: Rgb[] = [];
  for (let k = 0; k < n; k++) for (const [x, y] of [[k, 1], [k, n - 2], [1, k], [n - 2, k]]) all.push([0, 1, 2].map((q) => d[(y * n + x) * 4 + q]) as Rgb);
  const near = (a: Rgb, b: Rgb) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 36;
  let best = all[0];
  let most = 0;
  for (let i = 0; i < all.length; i += 3) {
    const much = all.filter((a) => near(a, all[i])).length;
    if (much > most) {
      most = much;
      best = all[i];
    }
  }
  const like = all.filter((a) => near(a, best));
  return [0, 1, 2].map((q) => like.reduce((s, a) => s + a[q], 0) / like.length) as Rgb;
}
