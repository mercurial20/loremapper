import { Geometry, GlProgram, Mesh, Shader, UniformGroup, type TextureSource } from 'pixi.js';
import type { StripMesh } from './vectorGeometry';

/*
 * A road close up, as a thing of the ground: a strip along its line, drawn by a shader of its
 * own from the surfaces' drawing (trodden earth, gravel, setts: a surface to a channel, see
 * public/cover/<set>/road.png). Its edge is no ruled line: it wanders a little, and beside the
 * road lies a verge of worn ground, so a field's rows and a meadow's grass do not run up to it.
 * A road is drawn in two passes, the verge and the paving, so that every road's verge lies under
 * every road's paving and junctions come out clean without working out their shapes.
 */

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aRoad;
out vec2 vRoad;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vRoad = aRoad;
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
// along the road and across it (from its middle, to the left and to the right), metres
in vec2 vRoad;
out vec4 fragColor;

uniform sampler2D uSheet;
// half the road's breadth, the verge's breadth, the road's length, metres
uniform float uHalf;
uniform float uVerge;
uniform float uLen;
uniform float uAlpha;
// 0: the verge, 1: the paving
uniform float uPass;
// 0 an earth road, 1 gravel, 2 setts, 3 a trail
uniform float uSurface;
// a pen's line along the edge (the ink set)
uniform float uInk;
uniform vec3 uFill;
uniform vec3 uEdge;
uniform vec3 uVergeCol;
uniform vec3 uGrass;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// an unevenness along the road, 0 … 1, a row of its own for each use
float along(float x, float row) {
  float i = floor(x);
  float f = x - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash(vec2(i, row)), hash(vec2(i + 1.0, row)), f);
}

// an unevenness over the road's ground, 0 … 1: patches of about a metre over k
float patches(vec2 p, float k, float row) {
  p *= k;
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i + row);
  float b = hash(i + vec2(1.0, 0.0) + row);
  float c = hash(i + vec2(0.0, 1.0) + row);
  float d = hash(i + vec2(1.0, 1.0) + row);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float s = vRoad.x;
  float ad = abs(vRoad.y);
  float side = vRoad.y < 0.0 ? 40.0 : 0.0;
  float aa = max(fwidth(vRoad.y), 1e-4);
  vec3 t = texture(uSheet, vRoad / 16.0).rgb;
  // (what is seen from higher up, where the drawing's stones and clods are too small to tell: patches of a metre and of a few)
  float blot = 0.5 * patches(vec2(0.8 * vRoad.x - 0.6 * vRoad.y, 0.6 * vRoad.x + 0.8 * vRoad.y), 0.83, 3.0) + 0.5 * patches(vRoad, 0.31, 5.0);
  // the edge wanders: more on earth, hardly on setts
  float rag = (along(s * 0.4, side + 1.0) - 0.5) * 1.4 + (along(s * 1.7, side + 2.0) - 0.5) * 0.6;
  float edge = uHalf + rag * min(0.3, uHalf * 0.22) * (uSurface > 1.5 && uSurface < 2.5 ? 0.2 : 1.0);
  // (a road's end is not cut square)
  float ends = smoothstep(0.0, 1.5, min(s, uLen - s));
  if (uPass < 0.5) {
    // ---- the verge: worn ground, broader here and narrower there, tufts left standing at its outer edge
    float w = uVerge * (0.55 + 0.9 * along(s * 0.11, side + 3.0));
    float e = (ad - edge) / w;
    // (no even haze: the ground is worn bare in tongues and patches, the grass standing between them)
    float bare = 1.0 - e + (patches(vRoad, 1.6, 9.0) - 0.5) * 1.1 + (patches(vRoad, 4.5, 11.0) - 0.5) * 0.5;
    float a = smoothstep(0.35, 0.6, bare) * (0.62 + 0.3 * (1.0 - clamp(e, 0.0, 1.0))) * (0.9 + 0.2 * t.r);
    fragColor = vec4(uVergeCol * (0.84 + 0.2 * blot + 0.16 * t.r), 1.0) * clamp(a, 0.0, 1.0) * uAlpha * ends;
    return;
  }
  float cover = 1.0 - smoothstep(-aa, aa, ad - edge);
  vec3 c;
  if (uSurface < 0.5) {
    // ---- an earth road: two ruts, grass coming up between them in places
    c = uFill * (0.74 + 0.28 * blot + 0.24 * t.r);
    float rutAt = 0.46 * uHalf + (along(s * 0.25, 7.0 + side) - 0.5) * 0.14 * uHalf;
    float rutW = max(0.2 * uHalf, 0.3);
    float rut = 1.0 - smoothstep(rutW * 0.3, rutW, abs(ad - rutAt));
    c *= 1.0 - 0.24 * rut * (0.7 + 0.6 * patches(vRoad, 0.5, 13.0));
    // (grass along the middle, between the ruts, and creeping in from the sides)
    float mid = (1.0 - smoothstep(0.08 * uHalf, 0.3 * uHalf, ad)) * smoothstep(0.3, 0.55, along(s * 0.3, 9.0) + 0.5 * (patches(vRoad, 1.8, 15.0) - 0.5));
    c = mix(c, uGrass * (0.85 + 0.3 * t.g), 0.62 * mid);
    c *= 1.0 - 0.16 * smoothstep(uHalf - 0.7, uHalf, ad);
  } else if (uSurface < 1.5) {
    // ---- gravel: pebbles, pressed a little darker where the wheels run
    c = uFill * (0.78 + 0.13 * blot + 0.36 * t.g);
    c *= 1.0 - 0.08 * (1.0 - smoothstep(0.08 * uHalf, 0.3 * uHalf, abs(ad - 0.44 * uHalf)));
    c *= 1.0 - 0.14 * smoothstep(uHalf - 0.6, uHalf, ad);
  } else if (uSurface < 2.5) {
    // ---- setts, with a darker course along each side
    c = uFill * (0.66 + 0.16 * blot + 0.52 * t.b);
    c *= 1.0 - 0.16 * smoothstep(uHalf - 0.45, uHalf - 0.3, ad);
  } else {
    // ---- a trail: a worn band with soft sides, the grass closing over it here and there
    c = uFill * (0.78 + 0.2 * blot + 0.2 * t.r);
    float worn = smoothstep(0.3, 0.55, along(s * 0.22, 11.0) + 0.4 * (patches(vRoad, 1.4, 17.0) - 0.5) + 0.22);
    cover = (1.0 - smoothstep(0.3 * uHalf, edge, ad + (patches(vRoad, 2.2, 19.0) - 0.5) * 0.5 * uHalf)) * (0.3 + 0.7 * worn) * 0.95;
  }
  if (uInk > 0.5 && uSurface < 2.5) {
    // (a pen's line along the edge, lifted from the paper now and then)
    float line = (1.0 - smoothstep(0.0, max(aa * 1.3, 0.05), abs(ad - edge + max(aa, 0.04)))) * step(0.22, along(s * 0.9, side + 13.0));
    c = mix(c, uEdge, 0.85 * line);
  }
  fragColor = vec4(c, 1.0) * cover * uAlpha * ends;
}
`;

let program: GlProgram | null = null;

/** How a road's strip is to be drawn. */
export interface StripLook {
  /** Half the road's breadth and the verge's breadth, m; the whole road's length, m. */
  half: number;
  verge: number;
  length: number;
  alpha: number;
  /** 0 an earth road, 1 gravel, 2 setts, 3 a trail. */
  surface: number;
  ink: boolean;
  fill: number;
  edge: number;
  vergeColor: number;
  grass: number;
}

const rgb = (c: number) => new Float32Array([((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]);

/** One road's strip: its verge and its paving, two meshes over the same points. */
export class RoadStrip {
  readonly verge: Mesh<Geometry, Shader>;
  readonly paving: Mesh<Geometry, Shader>;
  private geometry: Geometry;
  private uniforms: UniformGroup[];

  constructor(sheet: TextureSource) {
    program ??= GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'road' });
    this.geometry = this.makeGeometry(new Float32Array(0), new Float32Array(0), new Uint32Array(0));
    const group = (pass: number) =>
      new UniformGroup({
        uHalf: { value: 1, type: 'f32' },
        uVerge: { value: 1, type: 'f32' },
        uLen: { value: 1, type: 'f32' },
        uAlpha: { value: 1, type: 'f32' },
        uPass: { value: pass, type: 'f32' },
        uSurface: { value: 0, type: 'f32' },
        uInk: { value: 0, type: 'f32' },
        uFill: { value: new Float32Array(3), type: 'vec3<f32>' },
        uEdge: { value: new Float32Array(3), type: 'vec3<f32>' },
        uVergeCol: { value: new Float32Array(3), type: 'vec3<f32>' },
        uGrass: { value: new Float32Array(3), type: 'vec3<f32>' },
      });
    this.uniforms = [group(0), group(1)];
    const mesh = (u: UniformGroup) => new Mesh({ geometry: this.geometry, shader: new Shader({ glProgram: program!, resources: { uSheet: sheet, road: u } }) });
    this.verge = mesh(this.uniforms[0]);
    this.paving = mesh(this.uniforms[1]);
  }

  private makeGeometry(positions: Float32Array, road: Float32Array, indices: Uint32Array) {
    return new Geometry({
      attributes: { aPosition: { buffer: positions, format: 'float32x2' }, aRoad: { buffer: road, format: 'float32x2' } },
      indexBuffer: indices,
    });
  }

  /** Lay the strip along these points and draw it so. */
  set(mesh: StripMesh, look: StripLook) {
    const old = this.geometry;
    this.geometry = this.makeGeometry(mesh.positions, mesh.road, mesh.indices);
    this.verge.geometry = this.geometry;
    this.paving.geometry = this.geometry;
    old.destroy();
    for (const g of this.uniforms) {
      const u = g.uniforms as Record<string, unknown>;
      u.uHalf = look.half;
      u.uVerge = look.verge;
      u.uLen = look.length;
      u.uAlpha = look.alpha;
      u.uSurface = look.surface;
      u.uInk = look.ink ? 1 : 0;
      u.uFill = rgb(look.fill);
      u.uEdge = rgb(look.edge);
      u.uVergeCol = rgb(look.vergeColor);
      u.uGrass = rgb(look.grass);
    }
    // (a trail has no verge of its own: it is itself a worn band)
    this.verge.visible = look.surface !== 3 && mesh.indices.length > 0;
    this.paving.visible = mesh.indices.length > 0;
  }

  hide() {
    this.verge.visible = false;
    this.paving.visible = false;
  }

  destroy() {
    this.verge.destroy();
    this.paving.destroy();
    this.geometry.destroy();
  }
}
