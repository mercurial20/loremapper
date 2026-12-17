/*
 * The sheet itself, point by point: the paper, the water with its ripples, the biomes' grounds and
 * the shore's line. The pieces tell only how far a point lies from the shore and how much of each
 * biome is there; how broad the pen is and how coarse the grain is told here, for the scale the
 * view has at this very moment. A texture is seen at two of its sizes at once, one fading into the
 * other, so its grain is as coarse on the screen at any scale and never leaps.
 */

/** Smooth noise, -1 … 1, its features one unit apart; `uNoise` repeats every 256. */
export const NOISE = `
uniform sampler2D uNoise;
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3. - 2. * f);
  return texture(uNoise, (i + f + .5) / 256.).r;
}
// the same at two sizes an octave apart: o the view's corner in each, s their steps to a pixel, q how far the second has come
float noise2(vec2 px, vec4 o, vec2 s, float q) {
  return mix(noise(o.xy + px * s.x), noise(o.zw + px * s.y), q) / sqrt(q * q + (1. - q) * (1. - q));
}
`;

export const GROUND_VERTEX = `
in vec4 aRect;
in vec4 aPartA;
in vec4 aPartB;
in float aMix;
uniform vec2 uSize;
out vec2 vA;
out vec2 vB;
flat out vec4 vTell;
flat out float vMix;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = mix(aRect.xy, aRect.zw, c);
  vA = aPartA.xy + abs(aPartA.z) * c;
  vB = aPartB.xy + abs(aPartB.z) * c;
  vTell = vec4(aPartA.w, aPartB.w, 0., 0.);
  vMix = aMix;
  gl_Position = vec4(p.x / uSize.x * 2. - 1., 1. - p.y / uSize.y * 2., 0., 1.);
}
`;

export const groundFragment = (points: number) => `
in vec2 vA;
in vec2 vB;
flat in vec4 vTell;
flat in float vMix;
uniform vec2 uSize;
uniform float uU;
uniform sampler2DArray uDeep;
uniform sampler2DArray uShare0;
uniform sampler2DArray uShare1;
uniform sampler2DArray uShare2;
uniform sampler2DArray uShare3;
// biomes a piece may tell of, by the stacks there are
uniform int uTold;
uniform usampler2D uWhich;
// a texture for each ground: 0 the land's paper, 1 the water, 2 … the biomes
uniform sampler2DArray uGrain;
uniform sampler2D uTable;
// css pixels (of this view) to a piece's own, by its layer
uniform sampler2D uScale;
uniform vec4 uLand;
uniform vec4 uWater;
uniform vec4 uShallow;
uniform vec3 uInk;
uniform vec3 uRippleInk;
uniform vec4 uBurn;
uniform vec3 uRipples;
uniform float uPen;
uniform float uBeach;
uniform float uSwell;
uniform float uStrength;
uniform float uShade;
uniform vec4 uShadeO1; uniform vec2 uShadeS1; uniform float uShadeQ1;
uniform vec4 uShadeO2; uniform vec2 uShadeS2; uniform float uShadeQ2;
uniform vec4 uFineO; uniform vec2 uFineS; uniform float uFineQ;
uniform vec4 uRagO; uniform vec2 uRagS; uniform float uRagQ;
// the picked land (1) or water (-1), 0 for none: its points on two lattices, the near one finer (see PickedShore.ts)
uniform float uPicked;
uniform sampler2D uPickedFar;
uniform sampler2D uPickedNear;
uniform vec4 uPickedFarAt;
uniform vec4 uPickedNearAt;
uniform float uPickedFarTurn;
uniform float uPickedNearTurn;
out vec4 color;
${NOISE}
vec2 px;
vec3 grain(int row) {
  vec4 o = texelFetch(uTable, ivec2(0, row), 0);
  vec4 s = texelFetch(uTable, ivec2(1, row), 0);
  float q = texelFetch(uTable, ivec2(3, row), 0).w;
  vec3 a = q < .999 ? textureLod(uGrain, vec3(o.xy + px * s.x, s.w), s.z).rgb : vec3(0.);
  vec3 b = q > .001 ? textureLod(uGrain, vec3(o.zw + px * s.y, s.w), s.z - 1.).rgb : vec3(0.);
  vec3 c = mix(a, b, q);
  // (two pictures laid over one another are paler than either: the light and dark of them are given back)
  vec3 m = texelFetch(uTable, ivec2(4, row), 0).rgb;
  return clamp(m + (c - m) / sqrt(q * q + (1. - q) * (1. - q)), 0., 1.);
}
vec2 pickedIn(vec4 at, float turn) {
  vec2 p = at.xy + px * at.zw;
  return vec2(turn > 0. ? p.x - turn * floor(p.x / turn) : p.x, p.y);
}
bool within(vec2 p) { return p.x >= 0. && p.y >= 0. && p.x <= 1. && p.y <= 1.; }
// the picked region over the ground: a breath of gold on it, and its shore lit on the very line the shore is drawn by
vec3 picked(vec3 c, float d) {
  vec2 near = pickedIn(uPickedNearAt, uPickedNearTurn);
  vec2 far = pickedIn(uPickedFarAt, uPickedFarTurn);
  vec2 m = within(near) ? texture(uPickedNear, near).rg : within(far) ? texture(uPickedFar, far).rg : vec2(0.);
  float mine = smoothstep(.35, .55, m.r);
  if (mine <= 0.) return c;
  if (d * uPicked > 0.) c = mix(c, vec3(.886, .714, .361), .16 * mine);
  float shore = mine * smoothstep(.1, .4, m.g);
  float e = abs(d);
  c = mix(c, vec3(.078, .055, .031), clamp((1.9 - e) * uU + .5, 0., 1.) * .65 * shore);
  return mix(c, vec3(.886, .714, .361), clamp((.95 - e) * uU + .5, 0., 1.) * shore);
}
vec3 biomes(vec3 c, vec2 at, float layer, float rag) {
  vec3 uv = vec3((at * ${(points - 1).toFixed(1)} + .5) / ${points.toFixed(1)}, layer);
  vec4 s = texture(uShare0, uv);
  for (int k = 0; k < uTold; k++) {
    if (k == 4) s = texture(uShare1, uv);
    if (k == 8) s = texture(uShare2, uv);
    if (k == 12) s = texture(uShare3, uv);
    float a = s[k & 3];
    if (a < .004) continue;
    int row = int(texelFetch(uWhich, ivec2(k, int(layer)), 0).r);
    if (row < 2) continue;
    vec4 tint = texelFetch(uTable, ivec2(2, row), 0);
    vec4 how = texelFetch(uTable, ivec2(3, row), 0);
    if (how.z > .5) a = clamp((a - (how.z > 1.5 ? .5 : .5 + .36 * rag)) * (how.z > 1.5 ? 9. : 6.) + .5, 0., 1.);
    a *= min(1., how.y * uStrength);
    if (a <= 0.) continue;
    vec3 t = grain(row);
    t = (t + (t * tint.rgb - t) * tint.a) * how.x;
    c += (t - c) * a;
  }
  return c;
}
void main() {
  px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 k = vec2(texelFetch(uScale, ivec2(int(vTell.x), 0), 0).r, vTell.y < 0. ? 0. : texelFetch(uScale, ivec2(int(vTell.y), 0), 0).r);
  float n = ${points.toFixed(1)};
  float d = texture(uDeep, vec3((vA * (n - 1.) + .5) / n, vTell.x)).r * k.x;
  if (vTell.y >= 0.) d = mix(d, texture(uDeep, vec3((vB * (n - 1.) + .5) / n, vTell.y)).r * k.y, vMix);
  float fine = noise2(px, uFineO, uFineS, uFineQ);
  vec3 c;
  if (d < 0.) {
    c = uWater.a < 0. ? uWater.rgb : mix(grain(1), uWater.rgb, uWater.a);
    float near = 1. + d / uShallow.a;
    if (near > 0.) c = mix(c, uShallow.rgb, near * near * .85);
    for (int q = 0; q < 3; q++) {
      if (uRipples[q] <= 0.) continue;
      float o = abs(-d - uRipples[q] * uSwell);
      if (o > 1.3) continue;
      float gap = clamp(.75 + 1.5 * noise(uFineO.xy + px * uFineS.x + float(q) * vec2(17., 31.)) * (1. - uFineQ) + 1.5 * noise(uFineO.zw + px * uFineS.y + float(q) * vec2(17., 31.)) * uFineQ, 0., 1.);
      c = mix(c, uRippleInk, clamp(.95 - o, 0., 1.) * (.62 - .17 * float(q)) * gap);
    }
  } else {
    c = uLand.a < 0. ? uLand.rgb : mix(grain(0), uLand.rgb, uLand.a);
    // (bent by a finer one, else its bays would lie along the sheet's sides)
    vec4 off = vec4(17., 31., 17., 31.);
    vec2 bent = px + 7. * uU * vec2(fine, noise2(px, uFineO + off, uFineS, uFineQ));
    float rag = .85 * noise2(bent, uRagO, uRagS, uRagQ) + .3 * fine;
    vec3 a = biomes(c, vA, vTell.x, rag);
    if (vTell.y >= 0.) a = mix(a, biomes(c, vB, vTell.y, rag), vMix);
    c = a;
    if (uBurn.a > 0. && d < uBeach) {
      float t = 1. - d / uBeach;
      c = mix(c, uBurn.rgb, t * t * uBurn.a);
    }
  }
  c *= 1. + uShade * (noise2(px, uShadeO1, uShadeS1, uShadeQ1) + .6 * noise2(px, uShadeO2, uShadeS2, uShadeQ2));
  // the pen's line along the shore, pressed here more, there less
  float e = abs(d);
  float t = uPen * (.82 + .42 * fine);
  c = mix(c, uInk, clamp((t - e) * uU + .5, 0., 1.) * .94);
  if (uPicked != 0.) c = picked(c, d);
  color = vec4(c, 1.);
}
`;
