import { Geometry, GlProgram, Mesh, Shader, UniformGroup, type TextureSource } from 'pixi.js';
import type { StripMesh } from './vectorGeometry';

/*
 * A road close up, as a thing of the ground: a strip along its line, drawn by a shader of its
 * own from the surfaces' drawing (trodden earth, gravel, setts: a surface to a channel, see
 * public/cover/<set>/road.png). Its edge is no ruled line: it wanders a little, and beside the
 * road lies a verge of worn ground, so a field's rows and a meadow's grass do not run up to it.
 * A road is drawn in three passes, the verge, the paving and the paving's middle once more, each
 * pass for all roads before the next: every road's verge lies under every road's paving, and
 * where roads meet, the middle of each lies over the other's edge (its darker course, its ragged
 * rim, a pen's line along it), so a junction is one open paved place with the edges meeting at
 * its corners, not one road lying across another. No junction's shape is worked out. Where the
 * road crosses a river it goes over a bridge: a deck of planks with a beam and posts along each
 * side, or the road's own paving between stone parapets, on piers where the bridge is long; under
 * it, on the water, lies its shade.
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
// 0: the verge, 1: the paving, 2: the paving's middle (see above)
uniform float uPass;
// 0 an earth road, 1 gravel, 2 setts, 3 a trail
uniform float uSurface;
// a pen's line along the edge (the ink set)
uniform float uInk;
uniform vec3 uFill;
uniform vec3 uEdge;
uniform vec3 uVergeCol;
uniform vec3 uGrass;
// the bridges: each from where to where along the road, m (two to a vector; none: both nothing)
uniform vec4 uBridgeA;
uniform vec4 uBridgeB;
uniform vec4 uBridgeC;
// 0: a bridge of wood, 1: of stone
uniform float uBridgeStone;
uniform vec3 uWood;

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

// the bridge a place of the road lies on: x: how far in from its nearer end, m (negative: on none),
// y: its length, z: how far the place is from its middle
vec3 bridgeAt(float s) {
  vec4 q[3] = vec4[3](uBridgeA, uBridgeB, uBridgeC);
  vec3 on = vec3(-1.0, 0.0, 0.0);
  for (int i = 0; i < 3; i++) {
    vec2 a = q[i].xy;
    vec2 b = q[i].zw;
    if (a.y > a.x && s > a.x && s < a.y) on = vec3(min(s - a.x, a.y - s), a.y - a.x, s - 0.5 * (a.x + a.y));
    if (b.y > b.x && s > b.x && s < b.y) on = vec3(min(s - b.x, b.y - s), b.y - b.x, s - 0.5 * (b.x + b.y));
  }
  return on;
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
  vec3 br = bridgeAt(s);
  // (a bridge is as broad as its road, and no narrower than a cart needs)
  float hb = max(uHalf, 1.1);
  if (uPass < 0.5 && br.x >= 0.0) {
    // ---- under a bridge: no verge, its shade on the water to both sides
    float a = 0.4 * (1.0 - smoothstep(hb, hb + 3.0, ad)) * smoothstep(0.5, 3.0, br.x);
    fragColor = vec4(vec3(0.05, 0.08, 0.1), 1.0) * a * uAlpha;
    return;
  }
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
  if (uPass > 1.5) {
    // ---- the paving's middle, as it was drawn in the pass before (what marks an edge begins
    // further out than this, so a road alone is not changed by it); none on a bridge
    float band = uSurface < 0.5 ? 0.7 : uSurface < 1.5 ? 0.6 : 0.45;
    float inner = 1.0 - smoothstep(uHalf - band - 0.25, uHalf - band, ad);
    fragColor = vec4(c, 1.0) * inner * uAlpha * ends * (br.x >= 0.0 ? 0.0 : 1.0);
    return;
  }
  if (br.x >= 0.0) {
    if (uBridgeStone < 0.5) {
      // ---- a bridge of wood: planks across, a beam along each side with posts on it
      float plank = s / 0.3;
      c = uWood * (0.76 + 0.36 * hash(vec2(floor(plank), 3.0))) * (0.9 + 0.2 * t.r);
      // (the gaps between the planks, while they are broad enough on the screen to tell)
      float gap = 1.0 - smoothstep(0.0, 0.035, min(fract(plank), 1.0 - fract(plank)) * 0.3);
      c *= 1.0 - 0.45 * gap * clamp(0.06 / max(fwidth(s), 1e-4), 0.0, 1.0);
      float beam = smoothstep(hb - 0.3, hb - 0.22, ad);
      c = mix(c, uWood * 0.55, beam);
      c = mix(c, uWood * 0.36, beam * step(abs(mod(s, 2.6) - 1.3), 0.17));
      edge = hb;
    } else {
      // ---- a bridge of stone: the road's own paving between parapets; a long one stands on piers, pointed against the current
      vec3 parapet = mix(uFill, vec3(0.8), 0.35) * (0.94 + 0.14 * blot);
      // (the parapets stand on the deck's sides, a little out over the water: the bridge is broader than its road)
      float out_ = hb + 0.35;
      float wall = smoothstep(out_ - 0.62, out_ - 0.54, ad);
      c *= 1.0 - 0.4 * (smoothstep(out_ - 0.74, out_ - 0.64, ad) - wall);
      c = mix(c, parapet, wall);
      // (its outer face, in shade)
      c = mix(c, parapet * 0.55, smoothstep(out_ - 0.2, out_ - 0.12, ad));
      float pier = abs(mod(br.z + 7.0, 14.0) - 7.0);
      edge = out_ + step(18.0, br.y) * smoothstep(3.0, 5.0, br.x) * max(0.0, 2.2 - pier * 1.1);
      if (ad > out_) c = parapet * 0.7;
    }
    cover = 1.0 - smoothstep(-aa, aa, ad - edge);
  }
  if (uInk > 0.5 && (uSurface < 2.5 || br.x >= 0.0)) {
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
  /** The road's bridges: from where to where along it, m, in pairs (six at most); of stone, or of wood; the wood's colour. */
  bridges: number[];
  stoneBridge: boolean;
  wood: number;
  fill: number;
  edge: number;
  vergeColor: number;
  grass: number;
}

const rgb = (c: number) => new Float32Array([((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]);

/** One road's strip: its verge, its paving and its paving's middle, three meshes over the same points. */
export class RoadStrip {
  readonly verge: Mesh<Geometry, Shader>;
  readonly paving: Mesh<Geometry, Shader>;
  readonly core: Mesh<Geometry, Shader>;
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
        uBridgeA: { value: new Float32Array(4), type: 'vec4<f32>' },
        uBridgeB: { value: new Float32Array(4), type: 'vec4<f32>' },
        uBridgeC: { value: new Float32Array(4), type: 'vec4<f32>' },
        uBridgeStone: { value: 0, type: 'f32' },
        uWood: { value: new Float32Array(3), type: 'vec3<f32>' },
      });
    this.uniforms = [group(0), group(1), group(2)];
    const mesh = (u: UniformGroup) => new Mesh({ geometry: this.geometry, shader: new Shader({ glProgram: program!, resources: { uSheet: sheet, road: u } }) });
    this.verge = mesh(this.uniforms[0]);
    this.paving = mesh(this.uniforms[1]);
    this.core = mesh(this.uniforms[2]);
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
    this.core.geometry = this.geometry;
    old.destroy(true);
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
      const at = (i: number) => new Float32Array([look.bridges[i] ?? 0, look.bridges[i + 1] ?? 0, look.bridges[i + 2] ?? 0, look.bridges[i + 3] ?? 0]);
      u.uBridgeA = at(0);
      u.uBridgeB = at(4);
      u.uBridgeC = at(8);
      u.uBridgeStone = look.stoneBridge ? 1 : 0;
      u.uWood = rgb(look.wood);
    }
    // (a trail has no verge of its own: it is itself a worn band)
    this.verge.visible = look.surface !== 3 && mesh.indices.length > 0;
    this.paving.visible = mesh.indices.length > 0;
    // (a trail is a worn band with soft sides, which lies over what it crosses as it is)
    this.core.visible = look.surface !== 3 && mesh.indices.length > 0;
  }

  hide() {
    this.verge.visible = false;
    this.paving.visible = false;
    this.core.visible = false;
  }

  destroy() {
    this.verge.destroy();
    this.paving.destroy();
    this.core.destroy();
    this.geometry.destroy(true);
  }
}
