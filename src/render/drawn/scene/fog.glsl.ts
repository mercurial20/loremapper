/*
 * The fog of war on the card. How dense it is comes first, stroke by stroke, on a sheet half as
 * fine as the picture (it has no sharp edge to lose); then its clouds, and then it is laid over
 * the map, hatched where the map maker is to see through it.
 */

/** A stretch of a stroke: a box about it, in pixels of the sheet. */
export const STRETCH_VERTEX = `
in vec2 corner;
in vec2 a;
in vec2 b;
uniform vec2 size;
uniform float r;
flat out vec2 va;
flat out vec2 vb;
void main() {
  vec2 d = b - a;
  float l = length(d);
  d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
  vec2 at = (corner.x < 0.0 ? a : b) + (d * corner.x + vec2(-d.y, d.x) * corner.y) * (r + 1.0);
  va = a;
  vb = b;
  gl_Position = vec4(at / size * 2.0 - 1.0, 0.0, 1.0);
}`;

/** How fully it covers each: the same rule as model/drawn/fog.ts has. */
export const STRETCH_FRAGMENT = `
flat in vec2 va;
flat in vec2 vb;
uniform float r;
uniform float soft;
out vec4 color;
void main() {
  vec2 p = gl_FragCoord.xy - va;
  vec2 d = vb - va;
  float l = dot(d, d);
  float t = l > 0.0 ? clamp(dot(p, d) / l, 0.0, 1.0) : 0.0;
  float k = clamp((r - length(p - d * t)) / soft, 0.0, 1.0);
  color = vec4(k * k * k * (k * (k * 6.0 - 15.0) + 10.0));
}`;

/** An outline's inside. */
export const INSIDE_VERTEX = `
in vec2 at;
uniform vec2 size;
void main() { gl_Position = vec4(at / size * 2.0 - 1.0, 0.0, 1.0); }`;
export const INSIDE_FRAGMENT = `
out vec4 color;
void main() { color = vec4(1.0); }`;

export const SHEET_VERTEX = `
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`;

/** A stroke laid over those before it. */
export const LAY_FRAGMENT = `
uniform sampler2D stroke;
uniform float dense;
uniform float hide;
out vec4 color;
void main() { color = vec4(vec3(hide), texelFetch(stroke, ivec2(gl_FragCoord.xy), 0).r * dense); }`;

/** Sizes of billows told at once, from as broad as the view to a few pixels. */
export const BILLOWS = 8;

/**
 * The clouds. Each size of billow has its place on the map, and only how plainly it is seen goes
 * by the scale: so the fog stays where it is as one comes nearer, and is never smooth nor grainy.
 * Their lattices are told by whole steps from the sheet's side, so they meet over a planet's seam.
 */
export const CLOUD_FRAGMENT = `
uniform sampler2D density;
uniform vec2 size;
uniform int many;
uniform ivec2 cell[${BILLOWS}];
uniform vec2 part[${BILLOWS}];
uniform float steps[${BILLOWS}];
uniform int round[${BILLOWS}];
uniform float seen[${BILLOWS}];
uniform vec3 light;
uniform vec3 shade;
out vec4 color;

uvec3 hash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

/** Two noises at once, each with its own slopes at the lattice's points. */
vec2 noise(vec2 p, int k) {
  vec2 f = floor(p);
  vec2 q = p - f;
  ivec2 c = cell[k] + ivec2(f);
  vec2 s = q * q * q * (q * (q * 6.0 - 15.0) + 10.0);
  vec2 v[4];
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    ivec2 at = c + o;
    at.x = ((at.x % round[k]) + round[k]) % round[k];
    vec3 h = vec3(hash(uvec3(ivec3(at, round[k]))) & 0xffffu) / 65535.0;
    vec2 d = q - vec2(o);
    float t = h.x * 6.2831853;
    float u = h.y * 6.2831853;
    v[i] = vec2(dot(d, vec2(cos(t), sin(t))), dot(d, vec2(cos(u), sin(u))));
  }
  return mix(mix(v[0], v[1], s.x), mix(v[2], v[3], s.x), s.y) * 1.5;
}

void main() {
  float f = texelFetch(density, ivec2(gl_FragCoord.xy), 0).r;
  if (f < 0.003) {
    color = vec4(light, 0.0);
    return;
  }
  vec2 px = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 n = vec2(0.0);
  float all = 0.0;
  vec2 swirl = vec2(0.0);
  for (int k = 0; k < many; k++) {
    vec2 p = part[k] + px * steps[k];
    // (each is bent by the one twice as broad: billows, not blots)
    if (seen[k] > 0.0) {
      n += noise(p + swirl, k) * seen[k];
      all += seen[k] * seen[k];
    }
    swirl = noise(p, k) * 1.1;
  }
  // (as deep however many sizes are seen)
  n = clamp(0.5 + 0.62 * n / max(sqrt(all), 1e-3), 0.0, 1.0);
  float edge = f * (1.0 - f) * 4.0;
  float a = smoothstep(0.02, 0.98, clamp(f + (n.x - 0.5) * 1.3 * edge, 0.0, 1.0));
  vec3 c = mix(shade, light, smoothstep(0.2, 0.8, n.x * 0.65 + n.y * 0.45));
  c = mix(c, vec3(1.0), smoothstep(0.62, 0.9, n.y) * 0.18);
  color = vec4(c, a);
}`;

export const OVER_FRAGMENT = `
uniform sampler2D clouds;
uniform vec2 size;
/** How far the sheet stands out below the picture, pixels: their upper sides are one. */
uniform float lift;
uniform vec3 shade;
/** Breadth of the hatching, pixels; nought: the fog is not seen through. */
uniform float hatch;
out vec4 color;
void main() {
  vec4 c = texture(clouds, (gl_FragCoord.xy + vec2(0.0, lift)) / size);
  if (hatch > 0.0) {
    float line = step(0.78, fract((gl_FragCoord.x + gl_FragCoord.y) / hatch));
    c.rgb = mix(c.rgb, shade * 0.5, line * 0.9);
    c.a *= 0.52 + 0.13 * line;
  }
  color = vec4(c.rgb * c.a, c.a);
}`;
