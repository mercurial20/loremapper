import { RIVER_MIN_PX } from '../model/rivers';

/** Shared vertex shader: quads positioned in world cell units. */
export const TILE_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
out vec2 vWorld;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vWorld = aPosition;
}
`;

/**
 * The terrain's tiles. Flat, a tile is a square of the grid as it lies. Tilted (a trial: a detail
 * place seen at a slant, see AreaTerrainLayer.tilt), a tile is a lattice of points, each lifted
 * up the screen by the height of the ground under it (or of the water standing over that
 * ground), and the grid drawn in from north to south about a row that stays put: an oblique
 * view from the south, with no perspective. The points of a tile run north to south and the
 * tiles are drawn in that order, so nearer ground is drawn over farther. What a pixel shows is
 * still worked out by its place on the grid (vWorld), as flat.
 */
export const TERRAIN_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
out vec2 vWorld;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
// (the tile's heights and lakes, as the fragment shader has them, under names of their own: a
// sampler shared by both shaders must have one precision in both)
uniform highp sampler2D uHeightV;
uniform highp sampler2D uLakeV;
uniform float uLakeOn;
uniform vec2 uTexOrigin;
// 1: aPosition is told from the tile's corner (a lattice shared by all the tiles of a layer)
uniform float uGridLocal;
uniform float uSea;
// the slant: whether on; how much a step north to south is drawn in; cells up the screen to a metre of height
uniform vec4 uTilt;
// the row of the grid that stays where it is, and the height that is not lifted
uniform vec2 uTiltPivot;

void main() {
  vec2 pos = aPosition + uGridLocal * (uTexOrigin + 4.0);
  vWorld = pos;
  if (uTilt.x > 0.5) {
    ivec2 size = textureSize(uHeightV, 0);
    ivec2 c = clamp(ivec2(floor(pos - uTexOrigin)), ivec2(0), size - 1);
    float h = texelFetch(uHeightV, c, 0).r;
    if (uLakeOn > 0.5) {
      float l = texelFetch(uLakeV, c, 0).r;
      if (l > -20000.0 && l < 25000.0) h = max(h, l);
    }
    h = max(h, uSea);
    pos.y = uTiltPivot.x + (pos.y - uTiltPivot.x) * uTilt.y - (h - uTiltPivot.y) * uTilt.z;
  }
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(pos, 1.0)).xy, 0.0, 1.0);
}
`;

/**
 * Noise library. Every world-anchored noise lattice wraps exactly once
 * around the planet (its frequency is snapped so the circumference holds an
 * integer number of cells), so nothing shows a seam at the antimeridian.
 * Requires uniform vec2 uWorldSize.
 */
const NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
// lattice hashes that repeat every P cells horizontally
float hashP(vec2 c, float P) {
  return hash12(vec2(mod(c.x, P), c.y));
}
vec2 hash2P(vec2 c, float P) {
  return hash22(vec2(mod(c.x, P), c.y));
}
float vnoiseP(vec2 p, float P) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hashP(i, P);
  float b = hashP(i + vec2(1.0, 0.0), P);
  float c = hashP(i + vec2(0.0, 1.0), P);
  float d = hashP(i + vec2(1.0, 1.0), P);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float gnoiseP(vec2 p, float P) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 ga = hash2P(i, P) * 2.0 - 1.0;
  vec2 gb = hash2P(i + vec2(1.0, 0.0), P) * 2.0 - 1.0;
  vec2 gc = hash2P(i + vec2(0.0, 1.0), P) * 2.0 - 1.0;
  vec2 gd = hash2P(i + vec2(1.0, 1.0), P) * 2.0 - 1.0;
  float a = dot(ga, f);
  float b = dot(gb, f - vec2(1.0, 0.0));
  float c = dot(gc, f - vec2(0.0, 1.0));
  float d = dot(gd, f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 1.6;
}
// lattice cells per world width for a requested frequency (cycles per map cell)
float periodFor(float k) {
  return max(1.0, floor(uWorldSize.x * k + 0.5));
}
// value noise in [0,1] at ~k cycles per cell, seamless around the planet
float vn(vec2 w, float k, float off) {
  float P = periodFor(k);
  return vnoiseP(w * (P / uWorldSize.x) + off, P);
}
// gradient noise in [-1,1], seamless around the planet
float gn(vec2 w, float k, float off) {
  float P = periodFor(k);
  return gnoiseP(w * (P / uWorldSize.x) + off, P);
}
float fbmW(vec2 w, float k, float off, int octaves) {
  float s = 0.0;
  float a = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    s += a * vn(w, k, off + float(i) * 17.1);
    norm += a;
    k *= 2.0;
    a *= 0.5;
  }
  return s / norm;
}
`;

/**
 * Terrain fragment shader. Heights come from an r32float texture fetched
 * manually (float textures are not always filterable); biome weights from two
 * RGBA8 textures; colours from a palette ramp texture built per style.
 */
export const TERRAIN_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;

uniform sampler2D uHeight;
uniform sampler2D uBiomeA;
uniform sampler2D uBiomeB;
uniform sampler2D uWater;
// lakes: the level of the water's surface (metres, datum), or below -20000 where there is none
uniform sampler2D uLake;
// whether this tile has any lake near it
uniform float uLakeOn;
// rivers: per cell, for the nearest river (uRiver) and the next nearest (uRiver2), a piece of it:
// its point's offset from the cell's middle with how far its arcs reach ahead and behind, and the
// width slope's bits; half width and the curvature ahead; direction and the curvature behind, all
// packed (see RiverField); whether this tile has any; how visible rivers are
// Integer-packed channels need all 24 bits of the stored floats on every GPU.
uniform highp sampler2D uRiver;
uniform highp sampler2D uRiver2;
uniform float uRiverOn;
uniform float uRiverVis;
// the selected lake: its level, and its bounds (world cells)
uniform float uLakeSelLevel;
uniform vec4 uLakeSel;
// the picked land or water: which points are its own (1), on a grid over a part of the map
// (uPickedRect, world cells; over the whole map where uPickedLocal is 0), and whether one is
// picked (1: a land, 2: a water)
uniform sampler2D uPicked;
uniform float uPickedKind;
// asked only where the land is (MapRenderer.drawnLand): white on land, black on water
uniform float uProbe;
// the land's fine heights about the view (terrain/pyramid): fine cells, uFineScale of them to a
// cell of the map, the first one's corner at uFineOrigin (cells of the map), uFineSize of them in
// all; far under any land (-1e9) where there are none. On: the shore is drawn from them
uniform sampler2D uFine;
uniform float uFineOn;
uniform vec2 uFineOrigin;
uniform float uFineScale;
uniform vec2 uFineSize;
uniform vec4 uPickedRect;
uniform float uPickedLocal;
// (how broad it is, world cells: a small one's glow is as much narrower)
uniform float uPickedSpan;
uniform sampler2D uRamp;
uniform vec2 uTexOrigin;
uniform float uTexSize;
uniform vec2 uBioOrigin;
uniform float uBioSize;
uniform vec2 uWatOrigin;
uniform float uWatSize;

uniform float uSea;
uniform float uMaxElev;
uniform float uMinElev;
uniform float uZoom;
uniform float uHillshade;
uniform float uExaggeration;
uniform float uCellKm;
uniform float uContours;
uniform float uContourInterval;
uniform float uOverlay;
uniform float uGraticule;
uniform float uFlat;
uniform float uGridStep;
uniform float uRipples;
uniform float uBiomeOpacity;
uniform float uBiomePattern;
uniform vec3 uPaper;
uniform float uPaperAmount;
uniform float uGrain;
uniform float uStains;
uniform vec3 uCoastInk;
uniform float uCoastWidth;
uniform vec3 uRippleColor;
uniform float uRippleAlpha;
uniform vec3 uContourColor;
uniform vec3 uShadowTint;
uniform vec2 uWorldSize;
uniform float uSeed;
// where the patterns (paper, grass, trees, noise) are laid: a detail area draws on its own fine grid
// but lays its patterns in the world's cells, so they run on across its edge (the world: 1, 0)
uniform vec2 uPatScale;
uniform vec2 uPatOrigin;
// a detail area's own grid, in its cells: it fades out over the outer part of its frame, so its fine
// relief meets the world's smooth relief without a hard edge (the world: 0, no fade)
uniform vec2 uFrame;
// (the frame's near corner on the grid, cells; uFrame is its far corner: a place's middle level lies over more than the place)
uniform vec2 uFrameOrigin;
// (the breadth of that outer part, in the grid's cells; 0: a thirty-second of the frame)
uniform float uFrameEdge;
// the part of a detail area's grid the picture of its rivers' flow lies over (uFlow): its corner and its size, in the grid's cells
uniform vec4 uFlowBox;
// stylisation: cel-shaded light bands, colour levels, screen-pixel blocks, engraved hatching
uniform float uCel;
uniform float uPosterize;
uniform float uPixel;
uniform float uHatch;
// painted water: shown with the Rivers & roads layer (its opacity, 0 when hidden)
uniform float uWaterVis;
// biome edges: 0 crisp … 1 soft, wide fringes
uniform float uBiomeSoft;
// relief first (an experiment): under forest and snow the slope's light and shade are given as
// much weight as the cover's own pattern, so the land's form shows through it
uniform float uCoverRelief;
// cover by zoom (an experiment): a forest shows its glades once a pixel is some tens of metres of
// ground, and close up its symbols give way to trees of their true size, each at a place of its own
uniform float uCoverDetail;
// the ground close up (an experiment): one seamless drawing of 16 m of ground, a kind of ground to
// a channel (r grass, g a forest's floor, b specks: flowers, fallen leaves), each about a half;
// and how much of it is drawn (0: none)
uniform sampler2D uGround;
// (a second such drawing: r sand, g snow, b rock)
uniform sampler2D uGround2;
uniform float uGroundOn;
// the time the rivers' current is drawn at, seconds (it stands still while this does)
uniform float uFlowTime;
// A detail area's broad rivers stand in their beds as water, like lakes: which way that water runs
// (rg: its way, about a half; b: how far from the river's middle, 1 being two and a half of its
// half breadths; a: its half breadth, 1 being 510 m, nothing where no broad river is near), over
// the area's whole frame (see AreaLand.flowField)
uniform sampler2D uFlow;
uniform float uFlowOn;
// how much the forest's trees are drawn as objects over the map (0 … 1): by so much its crowns are left out here
uniform float uCoverObjects;
// whether the map has such objects at all (1): then the shader draws no trees of true size itself, the symbols give way straight to the objects
uniform float uCoverTakes;
// the fine relief of real land (see reliefGPU.ts)
uniform sampler2D uDetailAtlas;
uniform sampler2D uDetailInfo;
uniform sampler2D uDetailField;
uniform float uDetailOn;
uniform vec2 uDetailScale;
uniform float uDetailPatch;
uniform vec2 uFieldSize;
uniform vec4 uDetailRuns0;
uniform vec4 uDetailRuns1;
uniform vec4 uDetailRuns2;

${NOISE}

float hAt(vec2 w) {
  vec2 t = w - uTexOrigin - 0.5;
  vec2 i = floor(t);
  vec2 f = t - i;
  ivec2 p = ivec2(clamp(i, vec2(0.0), vec2(uTexSize - 2.0)));
  float a = texelFetch(uHeight, p, 0).r;
  float b = texelFetch(uHeight, p + ivec2(1, 0), 0).r;
  float c = texelFetch(uHeight, p + ivec2(0, 1), 0).r;
  float d = texelFetch(uHeight, p + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// cubic B-spline weights
vec4 bspline(float t) {
  float t2 = t * t;
  float t3 = t2 * t;
  return vec4(
    (1.0 - 3.0 * t + 3.0 * t2 - t3) / 6.0,
    (4.0 - 6.0 * t2 + 3.0 * t3) / 6.0,
    (1.0 + 3.0 * t + 3.0 * t2 - 3.0 * t3) / 6.0,
    t3 / 6.0);
}

// height and its gradient (m per cell) from the same B-spline, so close-up
// shading is smooth instead of faceted along cell edges
vec3 hSmoothGrad(vec2 w) {
  vec2 t = w - uTexOrigin - 0.5;
  vec2 i = floor(t);
  vec2 f = t - i;
  vec4 wx = bspline(f.x);
  vec4 wy = bspline(f.y);
  vec4 dx = vec4(-0.5 * (1.0 - f.x) * (1.0 - f.x), 1.5 * f.x * f.x - 2.0 * f.x, 0.5 + f.x - 1.5 * f.x * f.x, 0.5 * f.x * f.x);
  vec4 dy = vec4(-0.5 * (1.0 - f.y) * (1.0 - f.y), 1.5 * f.y * f.y - 2.0 * f.y, 0.5 + f.y - 1.5 * f.y * f.y, 0.5 * f.y * f.y);
  ivec2 p = ivec2(clamp(i, vec2(1.0), vec2(uTexSize - 3.0)));
  vec3 s = vec3(0.0);
  for (int y = 0; y < 4; y++) {
    float row = 0.0;
    float drow = 0.0;
    for (int x = 0; x < 4; x++) {
      float v = texelFetch(uHeight, p + ivec2(x - 1, y - 1), 0).r;
      row += wx[x] * v;
      drow += dx[x] * v;
    }
    s += vec3(wy[y] * row, wy[y] * drow, dy[y] * row);
  }
  return s;
}

// the land's height from the fine cells about the view: a cubic B-spline through them, as the
// ground is drawn through the map's own cells; far under any land where there are none
float fineHeight(vec2 wp) {
  // (a map that joins left to right: the fine cells may lie a turn of the world on)
  float span = uFineSize.x / uFineScale;
  if (wp.x < uFineOrigin.x) wp.x += uWorldSize.x;
  else if (wp.x >= uFineOrigin.x + span) wp.x -= uWorldSize.x;
  vec2 t = (wp - uFineOrigin) * uFineScale - 0.5;
  vec2 i = floor(t);
  if (i.x < 1.0 || i.y < 1.0 || i.x > uFineSize.x - 3.0 || i.y > uFineSize.y - 3.0) return -1e9;
  vec2 f = t - i;
  vec4 wx = bspline(f.x);
  vec4 wy = bspline(f.y);
  ivec2 p = ivec2(i);
  float s = 0.0;
  for (int y = 0; y < 4; y++) {
    float row = 0.0;
    for (int x = 0; x < 4; x++) row += wx[x] * texelFetch(uFine, p + ivec2(x - 1, y - 1), 0).r;
    s += wy[y] * row;
  }
  return s;
}

vec3 ramp(float row, float t) {
  return texture(uRamp, vec2(clamp(t, 0.0, 1.0) * (254.0 / 256.0) + 1.0 / 256.0, (row + 0.5) / 4.0)).rgb;
}
vec3 biomeColor(float i) {
  return texture(uRamp, vec2((i + 0.5) / 8.0, 3.5 / 4.0)).rgb;
}

// painted tree crowns on a lattice of P cells around the planet: crown colour + coverage,
// and how much the crowns shade the ground between them
vec4 trees(vec2 p, float P, float density, vec3 base, out float groundShadow) {
  vec2 cell = floor(p);
  vec4 best = vec4(0.0);
  float bestY = -1e9;
  float shadow = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(float(i), float(j));
      vec2 h = hash2P(c + vec2(0.0, uSeed), P);
      if (hashP(c + vec2(0.0, 3.1), P) > density) continue;
      vec2 ctr = c + 0.5 + (h - 0.5) * 0.75;
      float r = 0.46 + 0.14 * h.x;
      vec2 d = p - ctr;
      // cast shadow (down-right)
      float sd = length(d - vec2(0.16, 0.2) * r) / r;
      shadow = max(shadow, 1.0 - smoothstep(0.75, 1.05, sd));
      float dist = length(d * vec2(1.0, 1.08)) / r;
      if (dist < 1.0 && ctr.y > bestY) {
        bestY = ctr.y;
        float lit = 1.0 - length(d + vec2(0.28, 0.34) * r) / (r * 1.5);
        vec3 col = base * (0.72 + 0.55 * clamp(lit, 0.0, 1.0)) * (0.92 + 0.16 * h.y);
        float rim = smoothstep(0.78, 0.98, dist);
        col = mix(col, base * 0.38, rim * 0.85);
        best = vec4(col, 1.0 - smoothstep(0.96, 1.0, dist));
      }
    }
  }
  groundShadow = shadow;
  return best;
}

// how open a forest is at a place (cells of the map's patterns): 1 in a glade, 0 among the trees.
// Glades are some hundreds of metres across and fixed in the world
float gladeAt(vec2 wp) {
  // (a cell of the patterns is the world's: a detail area's own cell is uPatScale of it)
  return smoothstep(0.63, 0.74, fbmW(wp, uCellKm * 1000.0 / uPatScale.y / 320.0, 77.0, 3));
}

// trees of their true size on a lattice of P cells round the world (scale of them to a cell of
// the map): as trees(), but each tree stands or not by the glade at its own middle, so no crown is
// cut where a glade begins
vec4 ownTrees(vec2 p, float P, float scale, float density, vec3 base, out float groundShadow) {
  vec2 cell = floor(p);
  vec4 best = vec4(0.0);
  float bestY = -1e9;
  float shadow = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(float(i), float(j));
      vec2 h = hash2P(c + vec2(0.0, uSeed), P);
      vec2 ctr = c + 0.5 + (h - 0.5) * 0.75;
      if (hashP(c + vec2(0.0, 3.1), P) > density * (1.0 - 0.94 * gladeAt(ctr / scale))) continue;
      float r = 0.46 + 0.14 * h.x;
      vec2 d = p - ctr;
      float sd = length(d - vec2(0.16, 0.2) * r) / r;
      shadow = max(shadow, 1.0 - smoothstep(0.75, 1.05, sd));
      float dist = length(d * vec2(1.0, 1.08)) / r;
      if (dist < 1.0 && ctr.y > bestY) {
        bestY = ctr.y;
        float lit = 1.0 - length(d + vec2(0.28, 0.34) * r) / (r * 1.5);
        vec3 col = base * (0.72 + 0.55 * clamp(lit, 0.0, 1.0)) * (0.92 + 0.16 * h.y);
        float rim = smoothstep(0.78, 0.98, dist);
        col = mix(col, base * 0.38, rim * 0.85);
        best = vec4(col, 1.0 - smoothstep(0.96, 1.0, dist));
      }
    }
  }
  groundShadow = shadow;
  return best;
}

// patchwork fields; p is in lattice units with P lattice cells per world width
// rows across a field: -1 … 1, a row every period metres at across metres from the field's
// side; fainter as a row comes down to a few pixels (mpp: metres a pixel), so rows never shimmer
float rows(float across, float period, float mpp) {
  return sin(across * 6.28318 / period) * smoothstep(1.3, 3.5, period / mpp);
}

// Farmland lies in districts of a couple of kilometres, each with straight bounds and a way of
// its own: within a district the fields are a straight lattice turned one way, as fields are on
// the Earth, and where two districts meet, each one's fields end along the straight road between
// them. The district of a place (p: lattice units, P of them to the world's width): xy: the
// point its lattice is turned about, z: its turn, w: how far its bound is, lattice units; cell:
// which district it is.
vec4 fieldDistrict(vec2 p, float P, out vec2 cell) {
  float Pd = max(1.0, floor(P / 8.0));
  vec2 g = p / 8.0;
  vec2 c0 = floor(g);
  float d1 = 1e9;
  float d2 = 1e9;
  vec2 s1 = vec2(0.0);
  vec2 s2 = vec2(0.0);
  cell = c0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 c = c0 + vec2(float(i), float(j));
      vec2 cw = vec2(mod(c.x, Pd), c.y);
      vec2 site = c + 0.15 + 0.7 * vec2(hash12(cw + 3.0 + uSeed), hash12(cw + 19.0 + uSeed));
      vec2 r = site - g;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        s2 = s1;
        d1 = d;
        s1 = site;
        cell = cw;
      } else if (d < d2) {
        d2 = d;
        s2 = site;
      }
    }
  return vec4(s1 * 8.0, hash12(cell + 7.0 + uSeed) * 3.14159, (d2 - d1) / (2.0 * max(length(s2 - s1), 1e-4)) * 8.0);
}

// how much of a place is farmland, as the map's own biomes have it (wpC: cells of the world)
float farmAt(vec2 wpC) {
  vec2 wC = (wpC - uPatOrigin) / uPatScale;
  return texture(uBiomeA, (wC * 0.5 - uBioOrigin) / uBioSize).b;
}

// Patchwork fields; p is in lattice units with P lattice cells per world width, s0 of them to a
// cell of the world. A cell of a district's lattice is a field, or two or three strips side by side.
// From afar a field is a tint with a hint of furrows. Close up (close, 0 from afar) each field is
// a field of some kind, fixed by its place: ploughland, grain, beds of vegetables, a vineyard, a
// meadow, fallow, an orchard (its trees and a meadow's haystacks are things: see
// terrain/cover/farms.ts, which works the fields out as they are worked out here: change neither
// alone), its rows running one way, with a grassy verge along its bounds, a cart track along
// every third bound and a road between the districts. fieldM: a lattice cell's side, metres; det: what
// the ground's drawings give here (x: lighter and darker patches of tens of metres, y: the soil's
// crumbs, z: the grass's blades). whole (asked for with snap): whether the field is farmland, as a
// whole: it is, if its middle is, so farmland ends along its fields' bounds and no field is cut.
vec3 fields(vec2 p, float P, float s0, vec3 base, float lod, float fieldM, float mpp, float close, float snap, vec3 grassCol, vec3 det, out float whole) {
  whole = 1.0;
  vec2 cell;
  vec4 district = fieldDistrict(p, P, cell);
  float cs = cos(district.z);
  float sn = sin(district.z);
  vec2 dl = p - district.xy;
  vec2 q = vec2(cs * dl.x + sn * dl.y, -sn * dl.x + cs * dl.y) * 1.6 + cell * 7.0;
  // (the road between the districts: how far its middle is, m)
  float roadM = district.w * 1.6 * fieldM;
  vec2 fc = floor(q);
  vec2 fq = fract(q);
  float hs = hash12(fc + 23.0 + uSeed);
  float n = hs < 0.45 ? 1.0 : hs < 0.8 ? 2.0 : 3.0;
  // (the strips lie side by side along x, or along y)
  bool sx = hash12(fc + 31.0 + uSeed) < 0.5;
  float t = (sx ? fq.x : fq.y) * n;
  float sub = min(floor(t), n - 1.0);
  float su = t - sub;
  float so = sx ? fq.y : fq.x;
  vec2 fid = vec2(fc.x * 4.0 + sub, fc.y);
  float hv = hash12(fid + 11.0 + uSeed);
  // (the rows run along a strip; in a field that is a whole cell, one way or the other)
  bool turn = n < 1.5 && hv < 0.5;
  float acrossLen = fieldM / n;
  float across = (turn ? so : su) * acrossLen;
  float along = (turn ? su : so) * fieldM;
  float edgeM = min(min(su, 1.0 - su) * acrossLen, min(so, 1.0 - so) * fieldM);
  if (snap > 0.0) {
    // (the field's middle on the map: the district's turn undone)
    vec2 cl = (fc + (sx ? vec2((sub + 0.5) / n, 0.5) : vec2(0.5, (sub + 0.5) / n)) - cell * 7.0) / 1.6;
    vec2 pc = district.xy + vec2(cs * cl.x - sn * cl.y, sn * cl.x + cs * cl.y);
    whole = step(0.5, farmAt(pc / s0)) * clamp(min(edgeM, roadM) / mpp + 0.5, 0.0, 1.0);
    if (whole <= 0.0) return base;
  }
  vec3 tint = hv < 0.33 ? base * vec3(1.05, 1.02, 0.85) : hv < 0.66 ? base * vec3(0.85, 0.98, 0.78) : base * vec3(1.0, 0.9, 0.75);
  float furrow = 0.5 + 0.5 * sin(across / fieldM * 40.0);
  tint *= mix(1.0, 0.9 + 0.1 * furrow * (1.0 - close), lod);
  float hedge = 1.0 - smoothstep(0.0, 0.06, min(edgeM, roadM) / fieldM);
  vec3 far = mix(mix(base, tint, lod), base * 0.55, hedge * 0.7 * lod);
  if (close <= 0.0) return far;
  // ---- close up
  float kind = floor(hash12(fid + 41.0 + uSeed) * 7.0);
  // (the field's own unevenness: where the crop stood better, where the wind laid it)
  float stand = det.x;
  vec3 soil = base * vec3(0.66, 0.53, 0.43) * det.y;
  vec3 crop = mix(base, grassCol, 0.7) * vec3(0.82, 1.0, 0.72);
  vec3 col;
  if (kind < 1.0) {
    // ploughland: bare soil, a furrow every couple of metres
    col = soil * (0.92 + 0.13 * rows(across, 2.4, mpp)) * (0.95 + 0.1 * stand);
  } else if (kind < 2.0) {
    // grain: gold, sown in close rows, lighter and darker in patches
    col = base * vec3(1.13, 1.02, 0.68) * (0.97 + 0.045 * rows(across, 1.7, mpp)) * (0.9 + 0.2 * stand) * mix(1.0, det.z, 0.45);
  } else if (kind < 3.0) {
    // beds of vegetables: green rows with soil between
    col = mix(soil, crop, smoothstep(-0.25, 0.45, rows(across, 2.6, mpp)) * 0.85 + 0.08);
  } else if (kind < 4.0) {
    // a vineyard: rows of vines over pale ground, a vine every metre and a half
    float vine = smoothstep(0.3, 0.8, rows(across, 3.2, mpp)) * (0.62 + 0.38 * (0.5 + 0.5 * rows(along, 1.6, mpp)));
    col = mix(soil * 1.3, crop * 0.62, vine);
  } else if (kind < 5.0) {
    // a meadow: grazed, or mown for hay
    col = grassCol * (0.94 + 0.08 * stand);
  } else if (kind < 6.0) {
    // fallow: weeds coming up in clumps through last year's soil
    col = mix(soil * 1.18, grassCol * 0.94, clamp(0.5 + 0.5 * (stand - 0.5) + 1.2 * (det.z - 1.0), 0.0, 1.0));
  } else {
    // an orchard: grass kept short under the trees, a little darker along the rows where they shade it
    float rowM = acrossLen / floor(acrossLen / 8.0);
    float treeM = fieldM / floor(fieldM / 7.0);
    col = grassCol * (0.9 + 0.035 * rows(across, rowM, mpp));
    // (from the middle distance, before the trees themselves are drawn: their crowns as dots in the rows)
    float crowns = smoothstep(0.35, 0.8, (0.5 - 0.5 * cos(across * 6.28318 / rowM)) * (0.5 - 0.5 * cos(along * 6.28318 / treeM)));
    col = mix(col, grassCol * vec3(0.5, 0.66, 0.5), crowns * smoothstep(0.45, 0.62, mpp) * smoothstep(1.0, 2.5, treeM / mpp) * step(4.5, edgeM));
  }
  // (a verge of grass along the field's bounds, a couple of metres on each side)
  col = mix(col, grassCol * 0.86, 1.0 - smoothstep(1.4, 3.0, edgeM));
  // (along every third bound: a track of trodden earth, grass along it; between the districts a road, a little wider)
  vec2 tb = fract(q / 3.0);
  float trackM = min(min(min(tb.x, 1.0 - tb.x), min(tb.y, 1.0 - tb.y)) * 3.0 * fieldM, roadM - 0.7);
  col = mix(col, grassCol * 0.86, 1.0 - smoothstep(3.2, 4.6, trackM));
  col = mix(col, base * vec3(0.93, 0.84, 0.7) * det.y, (1.0 - smoothstep(1.1, 1.9, trackM)) * (0.75 + 0.25 * stand));
  return mix(far, col, close);
}

// A river's water close up: its depth and its current. inM: how far in from the bank, m; dir:
// which way the river runs; mpp: metres a pixel; worldM: a cell of the world, m; k: how close the
// view is (0 from afar).
vec3 riverCurrent(vec3 rcol, float inM, vec2 dir, float mpp, float worldM, vec2 wp, float k) {
  // (deeper, so darker, towards the middle)
  rcol *= 1.0 - 0.1 * k * smoothstep(3.0, 40.0, inM);
  // The current: pale strokes lying along the river, each at its own distance from the bank
  // (so they follow the bank's curve), more of them near the banks; and they run downstream.
  // Where each stroke begins and ends is told by a noise carried along with the water: drawn
  // twice, half a turn apart, each fading out as it is carried back to its start, so the water
  // runs on without end and without a jump.
  float turn = uFlowTime / 7.0;
  float ph1 = fract(turn);
  float ph2 = fract(turn + 0.5);
  vec2 drift = dir * (11.0 / worldM);
  float n1 = fbmW(wp - drift * ph1, worldM / 8.0, 121.0, 2);
  float n2 = fbmW(wp - drift * ph2 + 0.37, worldM / 8.0, 121.0, 2);
  float run = mix(n2, n1, 1.0 - abs(2.0 * ph1 - 1.0));
  float lane = inM / 3.2 + 1.6 * (fbmW(wp, worldM / 30.0, 127.0, 2) - 0.5);
  float li = floor(lane);
  float off = abs(fract(lane) - 0.5) * 3.2;
  float has = step(hash12(vec2(li, 7.0)), 0.22 + 0.36 * (1.0 - smoothstep(8.0, 50.0, inM)));
  float wide = 0.14 + 0.2 * hash12(vec2(li, 9.0));
  float stroke = (1.0 - smoothstep(wide, wide + max(mpp, 0.12), off)) * has * smoothstep(0.5, 0.6, run);
  // (not in the shallows, and not from so far that the strokes run together)
  stroke *= smoothstep(0.8, 2.2, inM) * smoothstep(2.0, 4.0, 3.2 / mpp);
  rcol = mix(rcol, ramp(1.0, 0.0) * 1.05, 0.42 * k * stroke);
  // (and the water's face, a little lighter and darker in patches that are carried along too: by the same noise)
  return rcol * (1.0 + 0.06 * k * (run - 0.5));
}

// A biome's share at a place, with its edge drawn as an edge. From afar one biome gives way to the
// next evenly, over a cell or two; close up that is a band hundreds of metres wide where two
// grounds are blended like two paints. There (k: how close, 0 from afar) the place is one ground or
// the other, along an uneven line: n, a noise fixed in the world, moves the line to and fro across
// the band, and only in the band (where the share is neither none nor all).
float edged(float w, float n, float k) {
  if (k <= 0.0) return w;
  float e = smoothstep(0.44, 0.56, w + (n - 0.5) * 6.4 * w * (1.0 - w));
  return mix(w, e, k);
}

// fractal coast detail; octaves finer than a few screen pixels are dropped
float coastDetail(vec2 w) {
  float s = 0.0;
  float a = 0.75;
  float f = 0.45;
  for (int i = 0; i < 9; i++) {
    float periodPx = uZoom / uPatScale.y / f;
    float fade = smoothstep(2.5, 7.0, periodPx);
    if (fade <= 0.0) break;
    s += a * fade * (vn(w, f, float(i) * 17.31 + uSeed) - 0.5);
    f *= 2.0;
    a *= 0.52;
  }
  return s;
}

// sub-cell relief for close-ups: gentle in lowlands, ridged in mountains
float reliefDetail(vec2 w, float mountain) {
  float s = 0.0;
  float a = 1.0;
  float f = 1.2;
  for (int i = 0; i < 6; i++) {
    float periodPx = uZoom / f;
    float fade = smoothstep(3.0, 10.0, periodPx);
    if (fade <= 0.0) break;
    float n = gn(w, f, float(i) * 13.7 + uSeed);
    float r = 1.0 - abs(n);
    s += a * fade * mix(n * 0.5, r * r - 0.45, mountain);
    f *= 2.0;
    a *= 0.5;
  }
  return s;
}

// ---------- the fine relief of real land ----------
/** How much the hillshade exaggerates the detail's slopes, next to the map's broad ones. */
const float DETAIL_SHADE = 0.12;
uint hashU(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x ^ v.y ^ v.z;
}
float hashN(ivec2 n, int k) {
  return float(hashU(uvec3(uvec2(n + 1000000), uint(k))) & 0xffffffu) / 16777216.0;
}
/** The run of the atlas holding the patches of a scale and a kind (0 alpine, 1 hills, 2 plateau): start, count. */
vec2 detailRun(int s, int kind) {
  int i = s * 3 + kind;
  vec4 r = i < 2 ? uDetailRuns0 : (i < 4 ? uDetailRuns1 : uDetailRuns2);
  return (i % 2 == 0) ? r.xy : r.zw;
}
/**
 * The relief detail (m) of scale s at world point w: patches of real land laid on a jittered
 * lattice, each of the kind of land where it lies, turned to fall the way the land falls, as
 * strong next to the land's relief as it was next to its own; blended keeping its strength.
 */
float realRelief(vec2 w, int s, float pc, float reliefK, int salt, float cellMy) {
  float sideM = uDetailPatch * pc;
  float spacing = 0.5 * sideM / cellMy;
  // planets: a cell is narrower than it is tall away from the equator
  float xs = uFlat > 0.5 ? 1.0 : max(0.05, cos((0.5 - w.y / uWorldSize.y) * 3.14159265));
  ivec2 b = ivec2(floor(w / spacing));
  float sumWV = 0.0;
  float sumW2 = 0.0;
  float atlasSide = 16.0 * uDetailPatch;
  for (int dj = -1; dj <= 1; dj++)
    for (int di = -1; di <= 1; di++) {
      ivec2 n = b + ivec2(di, dj);
      vec2 c = (vec2(n) + 0.5 + (vec2(hashN(n, salt + 1), hashN(n, salt + 2)) - 0.5) * 0.6) * spacing;
      vec2 d = w - c;
      if (uFlat < 0.5) d.x -= uWorldSize.x * floor(d.x / uWorldSize.x + 0.5);
      vec2 dm = vec2(d.x * xs, d.y) * cellMy;
      float dist = length(dm) / (0.5 * sideM);
      if (dist >= 1.0) continue;
      vec2 fc = floor(c / 4.0);
      if (uFlat < 0.5) fc.x = mod(fc.x, uFieldSize.x);
      vec4 f = texelFetch(uDetailField, ivec2(clamp(fc, vec2(0.0), uFieldSize - 1.0)), 0);
      float relief = (s == 0 ? f.g : f.b) * reliefK;
      float e = f.a;
      if (e <= 0.0) continue;
      float alpine = smoothstep(700.0, 2200.0, e) * smoothstep(120.0, 450.0, relief);
      float plateau = smoothstep(400.0, 1400.0, e) * (1.0 - smoothstep(60.0, 220.0, relief)) * (1.0 - alpine);
      float u = hashN(n, salt + 3);
      int kind = u < alpine ? 0 : (u < alpine + plateau ? 2 : 1);
      vec2 run = detailRun(s, kind);
      if (run.y < 0.5) run = detailRun(s, 1);
      if (run.y < 0.5) continue;
      float pi = run.x + min(run.y - 1.0, floor(hashN(n, salt + 4) * run.y));
      vec4 inf = texelFetch(uDetailInfo, ivec2(int(pi), 0), 0);
      bool mirror = hashN(n, salt + 5) < 0.5;
      float own = mirror ? -inf.x : inf.x;
      float ang = f.r - own + (hashN(n, salt + 7) - 0.5) * 0.6;
      float ca = cos(ang);
      float sa = sin(ang);
      vec2 pm = dm / pc;
      float lx = pm.x * ca + pm.y * sa;
      float ly = -pm.x * sa + pm.y * ca;
      if (mirror) lx = -lx;
      vec2 lp = clamp(vec2(lx, ly) + 0.5 * uDetailPatch, vec2(0.5), vec2(uDetailPatch - 0.5));
      vec2 tile = vec2(mod(pi, 16.0), floor(pi / 16.0));
      float v = texture(uDetailAtlas, (tile * uDetailPatch + lp) / atlasSide).r * 255.0 - 128.0;
      float cw = cos(dist * 1.5707963);
      float wt = cw * cw;
      // (plains, of little relief, keep only a little of it: their swells, not a texture of hills)
      float calm = 0.25 + 0.75 * smoothstep(40.0 * reliefK, 300.0 * reliefK, relief);
      sumWV += wt * v / 40.0 * inf.y * max(relief, 15.0 * reliefK) * calm;
      sumW2 += wt * wt;
    }
  return sumW2 > 0.0 ? sumWV / sqrt(sumW2) : 0.0;
}

// symbols kept at a readable screen size: blend two power-of-two densities
float lodLevel(float targetPx) {
  return log2(max(uZoom / uPatScale.y, 1e-3) / targetPx);
}

void main() {
  vec2 w = vWorld;
  if (uPixel > 0.0) {
    // pixel art: the whole map is sampled in blocks of uPixel screen pixels
    float cell = uPixel / uZoom;
    w = (floor(w / cell) + 0.5) * cell;
  }
  float W = uWorldSize.x;
  float px = 1.0 / uZoom; // cells per screen pixel
  // the patterns' place in the world's cells, and screen pixels per world cell
  vec2 wp = w * uPatScale + uPatOrigin;
  float zp = uZoom / uPatScale.y;

  // height and gradient (m per cell) for hillshade and coast detail
  float h;
  vec2 grad;
  if (px > 0.7) {
    // zoomed out (several cells per pixel): wide differences and a box-filtered
    // height so coasts don't alias
    float e = clamp(px, 0.75, 3.0);
    float hx = hAt(w + vec2(e, 0.0)) - hAt(w - vec2(e, 0.0));
    float hy = hAt(w + vec2(0.0, e)) - hAt(w - vec2(0.0, e));
    grad = vec2(hx, hy) / (2.0 * e);
    float o = 0.35 * px;
    h = 0.25 * (hAt(w + vec2(-o, -o * 0.4)) + hAt(w + vec2(o, o * 0.4)) + hAt(w + vec2(-o * 0.4, o)) + hAt(w + vec2(o * 0.4, -o)));
  } else {
    vec3 hg = hSmoothGrad(w);
    h = hg.x;
    grad = hg.yz;
  }
  // the fine relief of real land, where the screen shows finer than the map's cells hold (it
  // fades in as each scale's cells grow larger than a pixel); not at the coast or under water
  if (uDetailOn > 0.5 && uPixel <= 0.0) {
    float cellMy = uCellKm * 1000.0;
    float pxm = px * cellMy;
    float ed = 0.5 * px;
    float r0 = 0.0;
    float rx = 0.0;
    float ry = 0.0;
    // octaves: the library's 2 km and 250 m patches, then the 250 m patches again at a quarter
    // and a sixteenth of their size (real relief is self-affine: a hillside's gullies look like a
    // range's valleys, a quarter the size about a third as deep, H ≈ 0.8)
    for (int o = 0; o < 4; o++) {
      int sc = o == 0 ? 1 : 0;
      float pc = o == 0 ? uDetailScale.y : uDetailScale.x * pow(0.25, float(max(0, o - 1)));
      float k = pow(0.25, 0.8 * float(max(0, o - 1)));
      // only what is finer than the map's own cells (coarser, its heights hold it), and only once
      // a pixel shows it (no shimmer)
      float fade = (1.0 - smoothstep(pc * 1.5, pc * 4.0, pxm)) * (1.0 - smoothstep(cellMy * 0.5, cellMy * 1.0, pc));
      if (fade <= 0.0) continue;
      r0 += fade * realRelief(w, sc, pc, k, o * 16, cellMy);
      rx += fade * realRelief(w + vec2(ed, 0.0), sc, pc, k, o * 16, cellMy);
      ry += fade * realRelief(w + vec2(0.0, ed), sc, pc, k, o * 16, cellMy);
    }
    // light and shade only (the coast and the colours of height stay the map's own); the hillshade
    // exaggerates the map's broad slopes many times over, the real slopes of the detail it must not
    float onLand = smoothstep(5.0, 60.0, h - uSea);
    grad += vec2(rx - r0, ry - r0) / ed * onLand * DETAIL_SHADE;
  }
  float gmag = length(grad);
  // fractal detail so coastlines and contours stay crisp & organic when zoomed in;
  // it fades out in deeper water so steep undersea slopes never sprout phantom coasts
  float nearSurface = h < uSea ? 1.0 - smoothstep(15.0, 150.0, uSea - h) : 1.0;
  // (close up the shore is the fine tiles' land, which holds that detail as data; where there are
  // none, and from afar, it is worked out here)
  // ---------- dry land under the sea's level ----------
  // Ground marked dry in the lakes' layer (see DRY_LAND in the model) stands dry though it lies
  // under the sea's level: no sea is drawn on it. How much of it there is here, the cells' marks
  // blended between their middles.
  float dry = 0.0;
  if (uLakeOn > 0.5) {
    vec2 dt = w - uTexOrigin - 0.5;
    vec2 di = floor(dt);
    vec2 df = dt - di;
    ivec2 dp = ivec2(clamp(di, vec2(1.0), vec2(uTexSize - 3.0)));
    // (blended as the ground is, with the cubic B-spline: smooth, and reaching two cells from a marked one)
    vec4 mx = bspline(df.x);
    vec4 my = bspline(df.y);
    for (int k = 0; k < 16; k++) {
      float v = texelFetch(uLake, dp + ivec2(k % 4 - 1, k / 4 - 1), 0).r;
      dry += mx[k % 4] * my[k / 4] * step(27000.0, v) * step(v, 29000.0);
    }
  }
  // (land reaches a little past the marked cells: the ground crosses the sea's level between a
  // marked cell's middle and the next one's; and the shore's fretting ends before it, smoothly:
  // where the ground crosses the sea's level by dry lowland, no shore runs)
  // (a cell and a half past a marked cell: on a steep slope the ground as it is drawn, smoothed
  // between the cells, lies under the sea's level wider than the cells whose own heights do)
  float dryA = smoothstep(0.003, 0.05, dry);
  float fret = 1.0 - smoothstep(0.0, 0.003, dry);

  float hD = -1e9;
  if (uFineOn > 0.5 && uPatScale.y == 1.0 && px <= 0.7 && dry <= 0.0) hD = fineHeight(wp);
  // (the fretting moves the shore by a part of a cell of the grid drawn: in a detail area by a part
  // of the area's own cell, metres, so the shore stands where the area's ground puts it. Moved by
  // a part of the world's cell, hundreds of metres, a shore sculpted in an area was drawn far off
  // its place, and a dry pit there had the sea standing round it)
  if (hD < -1e7) hD = h + coastDetail(wp) * min(gmag, 3000.0) * 1.3 * nearSurface * fret;

  float s = hD - uSea;
  // in pixel art the height is constant inside a block, so measure the coast in blocks from the gradient
  float fw = uPixel > 0.0 ? max(gmag * px * uPixel, 1e-3) : max(fwidth(s), 1e-4);
  float distPx = s / fw;
  // (dry lowland is land, far from any shore: only where it gives way to the sea does a shore run)
  distPx = mix(distPx, 1000.0, dryA);
  float isLand = max(step(0.0, s), step(0.5, dryA));
  float landA = uPixel > 0.0 ? isLand : smoothstep(-0.5, 0.5, distPx);
  if (uProbe > 1.5) {
    // (asked how high the drawn ground stands here: whole centimetres over a level 32768 m under
    // the sea, in three bytes; the first's top bit says land, as the shore is drawn)
    float cm = floor(clamp(s + 32768.0, 0.0, 65535.0) * 100.0 + 0.5);
    float hi = floor(cm / 65536.0);
    float mid = floor((cm - hi * 65536.0) / 256.0);
    float lo = cm - hi * 65536.0 - mid * 256.0;
    finalColor = vec4((hi + 128.0 * isLand) / 255.0, mid / 255.0, lo / 255.0, 1.0);
    return;
  }
  if (uProbe > 0.5) {
    finalColor = vec4(vec3(isLand), 1.0);
    return;
  }

  // micro-relief bump: finite differences of a procedural height.
  // TODO: off until real fine detail comes from the heights themselves (a detail pyramid): this
  // texture draws bumps that are not in the terrain, strongest on high ground however flat it is.
  float elev0 = max(s, 0.0) / uMaxElev;
  float mtn = smoothstep(0.08, 0.45, elev0);
  const bool RELIEF_DETAIL = false;
  if (RELIEF_DETAIL && uZoom > 0.6) {
    // only where the terrain is actually uneven: flat plains stay flat
    float uneven = smoothstep(4.0, 60.0, gmag);
    float amp = (40.0 * uneven + 700.0 * mtn) * smoothstep(-20.0, 60.0, s);
    float ed = 0.5 * px;
    float dxp = reliefDetail(w + vec2(ed, 0.0), mtn);
    float dxm = reliefDetail(w - vec2(ed, 0.0), mtn);
    float dyp = reliefDetail(w + vec2(0.0, ed), mtn);
    float dym = reliefDetail(w - vec2(0.0, ed), mtn);
    grad += vec2(dxp - dxm, dyp - dym) / (2.0 * ed) * amp;
  }

  // ---------- hillshade ----------
  vec3 n = normalize(vec3(-grad * uExaggeration / uCellKm * 0.0035, 1.0));
  vec3 L = normalize(vec3(-0.62, -0.72, 0.6));
  float lambert = dot(n, L);
  float shade = (lambert - L.z) / (1.0 - L.z);
  if (uCel > 0.0) {
    // cel shading: three flat bands of light, as in hand-painted animation backgrounds
    float q = shade < -0.16 ? -0.55 : (shade > 0.2 ? 0.32 : 0.0);
    shade = mix(shade, q, uCel);
  }

  // ---------- land ----------
  float elev = max(s, 0.0) / uMaxElev;
  vec3 land = ramp(0.0, elev);
  land *= 0.96 + 0.08 * vn(wp, 0.35, 3.0);

  // biome weights are stored at half resolution
  vec2 bioUV = (w * 0.5 - uBioOrigin) / uBioSize;
  vec4 bA = texture(uBiomeA, bioUV);
  vec4 bB = texture(uBiomeB, bioUV);
  // ragged noise along biome edges; softer edges keep less of it
  float edgeN = fbmW(wp, 1.3, 41.0, 3) - 0.5;
  float edgeK = 0.9 * (1.0 - 0.75 * uBiomeSoft);
  bA = clamp(bA + edgeN * edgeK * bA * (1.0 - bA) * 2.0, 0.0, 1.0) * uBiomeOpacity;
  bB = clamp(bB + edgeN * edgeK * bB * (1.0 - bB) * 2.0, 0.0, 1.0) * uBiomeOpacity;
  // (how fast farmland's share changes from one pixel to the next: by it, how far its painted edge is)
  float farmStep = max(fwidth(bA.b), 1e-5);

  float lod = uBiomePattern;
  float lodFine = smoothstep(7.0, 22.0, zp) * uBiomePattern;

  // (the marks of tufts and reeds are symbols for the middle distance: close up, where each would
  // be a square of tens of pixels, they go)
  float lodTuft = lodFine * (1.0 - smoothstep(40.0, 110.0, zp));

  // ---------- the ground close up ----------
  // how much of it shows, by the ground a pixel covers; and the drawing here: two layings of it,
  // turned and of unlike sizes, each the stronger in patches of its own, so no grid of repeats shows
  float patM = uCellKm * 1000.0 / uPatScale.y;
  float gk = uGroundOn * (1.0 - smoothstep(0.5, 1.5, patM / zp));
  vec3 gd = vec3(0.5, 0.5, 0.0);
  vec3 g2 = vec3(0.5);
  if (gk > 0.0) {
    vec2 gm = wp * (patM / 16.0);
    // (which of its smaller copies: a pixel's breadth in the drawing's own points, 64 to a metre)
    float gl = log2(max(patM / zp * 64.0, 1.0));
    // Three layings of each drawing, of unlike sizes and turned, each the strongest in patches of
    // its own a few metres across: far less than the drawing's own 16 m, so no patch shows the
    // drawing twice and no grid of repeats can be seen. (The drawings hold fine marks only: the
    // ground's broad lights and darks are the map's own to give.)
    float pa = smoothstep(0.38, 0.62, fbmW(wp, patM / 9.0, 31.0, 2));
    float pb = (1.0 - pa) * smoothstep(0.38, 0.62, fbmW(wp, patM / 7.0, 57.0, 2));
    float pc = 1.0 - pa - pb;
    vec2 gt = vec2(gm.y, -gm.x) * 0.63 + vec2(0.37, 0.11);
    vec2 gu = vec2(0.8 * gm.x - 0.6 * gm.y, 0.6 * gm.x + 0.8 * gm.y) * 0.47 + vec2(0.71, 0.43);
    gd = pa * textureLod(uGround, gm, gl).rgb + pb * textureLod(uGround, gt, max(gl - 0.67, 0.0)).rgb + pc * textureLod(uGround, gu, max(gl - 1.09, 0.0)).rgb;
    // (the second drawing's layings are turned but little: the wind's ripples run nearly one way)
    vec2 ht = gm * 0.71 + vec2(0.41, 0.19);
    vec2 hu = vec2(0.956 * gm.x - 0.292 * gm.y, 0.292 * gm.x + 0.956 * gm.y) * 0.53 + vec2(0.13, 0.67);
    g2 = pa * textureLod(uGround2, gm, gl).rgb + pb * textureLod(uGround2, ht, max(gl - 0.5, 0.0)).rgb + pc * textureLod(uGround2, hu, max(gl - 0.92, 0.0)).rgb;
  }
  // ---------- the biomes' edges close up (see edged) ----------
  float ek = uGroundOn * (1.0 - smoothstep(3.0, 16.0, patM / zp));
  // (two noises fixed in the world: tongues a hundred metres long, and patches of some tens)
  float e1 = 0.5;
  float e2 = 0.5;
  if (ek > 0.0) {
    e1 = fbmW(wp, patM / 110.0, 13.0, 2);
    e2 = fbmW(wp, patM / 34.0, 29.0, 2);
  }
  // (grass: its clumps and blades lighten and darken the ground's own colour)
  float grassDetail = mix(1.0, 0.62 + 0.76 * gd.r, gk);
  // (flowers, in the meadows' own patches of some tens of metres)
  float flowers = gd.b * gk * 0.8 * smoothstep(0.5, 0.68, fbmW(wp, patM / 85.0, 47.0, 2));

  // grassland
  vec3 grass = biomeColor(0.0) * (0.9 + 0.2 * fbmW(wp, 2.3, 0.0, 3));
  grass *= 1.0 - 0.12 * lodTuft * step(0.82, hashP(floor(wp * 6.0), W * 6.0));
  grass = mix(grass * grassDetail, vec3(0.97, 0.92, 0.66), flowers);
  land = mix(land, grass, edged(bA.r, 0.6 * e1 + 0.4 * e2, ek));
  // steppe: dry, pale grass with wind-combed streaks and sparse tufts
  if (bB.a > 0.003) {
    vec3 steppe = biomeColor(7.0) * (0.92 + 0.14 * fbmW(wp * vec2(0.35, 1.6), 1.4, 23.0, 3));
    float tuft = step(0.9, hashP(floor(wp * 5.0), W * 5.0)) * lodTuft;
    steppe = mix(steppe, steppe * 0.78, tuft);
    // (dry grass close up: the grass's own drawing, fainter)
    steppe *= mix(1.0, grassDetail, 0.7);
    land = mix(land, steppe, edged(bB.a, 0.6 * (1.0 - e1) + 0.4 * e2, ek));
  }
  // farmland
  // From afar the fields are a pattern of a size to be read on the screen, finer as the view
  // comes nearer. But a field is a thing of a size of its own: the pattern stops growing finer
  // once its fields are true fields, some 110 to 220 m a side, and from there on they stay.
  float flMost = floor(log2(max(patM / 176.0, 1e-3)) + 0.5);
  // (and from there on farmland is its whole fields: see fields. But only where the biomes' grid
  // is coarser than a field, as the world's is on a great map. Where biomes are painted finer
  // than a field, as in a detail area, farmland is just what is painted, to the brush's own
  // edge, with a verge of grass along that edge: a small brush must change what is under it and
  // nothing else. The same rule as wholeFields in terrain/cover/farms.ts.)
  float fineGrid = 1.0 - step(50.0, uCellKm * 2000.0);
  float fsnap = uGroundOn * smoothstep(0.0, 0.6, lodLevel(26.0) - flMost) * (1.0 - fineGrid);
  if (bA.b > 0.003 || (fsnap > 0.0 && uCellKm * 2000.0 < 250.0)) {
    float fl = min(lodLevel(26.0), flMost);
    float f0 = floor(fl);
    float s0 = exp2(f0);
    float fieldM = patM / (1.6 * s0);
    float fclose = uGroundOn * (1.0 - smoothstep(2.5, 8.0, patM / zp));
    vec3 fgrass = biomeColor(0.0) * grassDetail;
    vec3 fdet = vec3(e2, mix(1.0, 0.8 + 0.4 * gd.g, gk), grassDetail);
    float fwhole;
    float fnone;
    vec3 fa = fields(wp * s0, W * s0, s0, biomeColor(2.0), lod, fieldM, patM / zp, fclose, fsnap, fgrass, fdet, fwhole);
    // (the next finer pattern, while the view is between the two: once the fields are true fields there is none, and it is not worked out)
    float ffiner = smoothstep(0.25, 0.75, fl - f0);
    vec3 fcol = fa;
    if (ffiner > 0.0) fcol = mix(fa, fields(wp * s0 * 2.0, W * s0 * 2.0, s0 * 2.0, biomeColor(2.0), lod, fieldM * 0.5, patM / zp, fclose, 0.0, fgrass, fdet, fnone), ffiner);
    // (on a fine grid: the verge along the painted edge, some metres in from where the share is a half)
    float fedgeM = (bA.b - 0.5) / farmStep * (patM / zp);
    fcol = mix(fcol, fgrass * 0.86, fineGrid * fclose * (1.0 - smoothstep(1.2, 2.6, fedgeM)));
    land = mix(land, fcol, mix(mix(bA.b, edged(bA.b, 0.5, ek), fineGrid), fwhole * uBiomeOpacity, fsnap));
  }
  // desert with dune ridges
  vec3 sand = biomeColor(3.0);
  float dl = exp2(floor(lodLevel(14.0)));
  float dune = sin(fbmW(wp, 0.08 * dl, 5.0, 2) * 40.0 + fbmW(wp, 0.8 * dl, 9.0, 3) * 6.0);
  sand *= 1.0 + lod * (0.08 * smoothstep(0.6, 1.0, dune) - 0.07 * smoothstep(0.2, -0.6, dune));
  // (sand close up: the wind's ripples, pebbles and stones)
  sand *= mix(1.0, 0.66 + 0.68 * g2.r, gk);
  land = mix(land, sand, edged(bA.a, 0.5 * e1 + 0.5 * (1.0 - e2), ek));
  // swamp: muddy greens, pools and reeds
  vec3 swamp = biomeColor(4.0) * (0.85 + 0.25 * fbmW(wp, 3.0, 0.0, 3));
  float pool = smoothstep(0.62, 0.66, fbmW(wp, 2.2, 9.0, 3));
  // (its pools are a symbol too: close up they are wet dark ground, not open water the map does not hold)
  swamp = mix(swamp, mix(ramp(1.0, 0.08) * 0.85, swamp * 0.66, ek), pool * (0.4 + 0.5 * lod));
  float reed = step(0.86, hashP(floor(wp * 7.0), W * 7.0)) * lodTuft;
  swamp = mix(swamp, swamp * 0.55, reed);
  // (a swamp close up: tussocks of sedge over wet dark ground)
  swamp *= mix(1.0, 0.68 + 0.64 * gd.r, gk);
  swamp = mix(swamp, swamp * 0.72, gk * smoothstep(0.5, 0.3, gd.g));
  land = mix(land, swamp, edged(bB.r, 0.3 * e1 + 0.7 * e2, ek));
  // rock
  vec3 rock = biomeColor(6.0) * (0.8 + 0.35 * fbmW(wp, 2.7, 2.0, 5));
  float crack = 1.0 - smoothstep(0.0, 0.05, abs(fbmW(wp, 1.6, 70.0, 3) - 0.5));
  // (the cracks are a symbol for the middle distance: close up each would be a dark band tens of metres wide)
  rock *= 1.0 - 0.25 * crack * lod * (1.0 - ek);
  // (rock close up: slabs, cracks, loose stones)
  rock *= mix(1.0, 0.55 + 0.9 * g2.b, gk);
  land = mix(land, rock, edged(bB.b, 0.5 * (1.0 - e1) + 0.5 * e2, ek));
  // snow & ice
  vec3 snow = biomeColor(5.0) * (0.97 + 0.04 * vn(wp, 5.0, 0.0));
  // (snow close up: drifts and wind-cut ridges, their lee sides in a cool shade; its edge in patches)
  snow *= mix(1.0, 0.86 + 0.28 * g2.g, gk);
  snow = mix(snow, snow * vec3(0.9, 0.95, 1.04), gk * smoothstep(0.5, 0.32, g2.g));
  land = mix(land, snow, edged(bB.g, 0.25 * e1 + 0.75 * e2, ek));
  // forest: painted crowns at a readable screen size
  float fd = bA.g;
  if (fd > 0.01) {
    vec3 fbase = biomeColor(1.0);
    // trees thin out towards the edge; how far the fringe reaches depends on the edge softness
    float fringe = mix(0.35, 0.85, uBiomeSoft);
    float dens = smoothstep(0.03, fringe, fd + (fbmW(wp, 0.9, 0.0, 3) - 0.5) * 0.3);
    // ---- cover by zoom: what a pixel shows of the forest goes by the ground it covers, metres
    // (a cell of the patterns, metres: the world's, in a detail area too)
    float cellM = uCellKm * 1000.0 / uPatScale.y;
    float mpp = cellM / zp;
    // glades: openings some hundreds of metres across, fixed in the world; from afar the forest is whole
    float glade = 0.0;
    // (the forest's own density, before its glades are cut in it)
    float whole = dens;
    if (uCoverDetail > 0.5) {
      glade = gladeAt(wp) * (1.0 - smoothstep(8.0, 30.0, mpp));
      // (the trees thin out into it, a few stand in it; its ground is a meadow's)
      dens *= 1.0 - 0.94 * glade;
      land = mix(land, mix(biomeColor(0.0) * (0.92 + 0.14 * fbmW(wp, 2.3, 0.0, 3)) * grassDetail, vec3(0.97, 0.92, 0.66), flowers), 0.8 * glade * smoothstep(0.05, fringe, fd));
    }
    float tl = lodLevel(9.0);
    float t0 = floor(tl);
    float sa = exp2(t0);
    float sha;
    float shb;
    vec4 ta = trees(wp * sa, W * sa, dens, fbase, sha);
    vec4 tb = trees(wp * sa * 2.0 + vec2(0.0, 0.37), W * sa * 2.0, dens, fbase, shb);
    float tm = smoothstep(0.3, 0.7, tl - t0);
    vec4 tr = mix(ta, tb, tm);
    float tsh = mix(sha, shb, tm);
    // trees of their true size, 11 m apart, each at its own place in the world: the symbols give
    // way to them once such a tree is as large on the screen as a symbol is (where the map's
    // cells are fine enough for a lattice of trees to be laid on them)
    if (uCoverDetail > 0.5) {
      float Pr = floor(W * cellM / 11.0 + 0.5);
      float sr = Pr / W;
      float real = smoothstep(7.0, 12.0, zp / sr) * step(Pr, 400000.0) * (1.0 - uCoverTakes);
      if (real > 0.0) {
        float shr;
        vec4 own = ownTrees(wp * sr, Pr, sr, whole, fbase, shr);
        tr = mix(tr, own, real);
        tsh = mix(tsh, shr, real);
      }
    }
    // the forest floor darkens gently and only where the forest is dense; at the edge the trees stand on the open land
    float floorAmt = smoothstep(0.1, mix(0.5, 0.95, uBiomeSoft), fd) * (1.0 - glade);
    // (where the trees are objects of their own, they cast their own shadows)
    tsh *= 1.0 - uCoverObjects;
    // (the forest's floor close up: moss and bare soil, ferns and tufts, twigs, and fallen leaves over them)
    // (and under a closed canopy it lies in shade, the darker the denser the forest)
    vec3 under = fbase * (0.74 - 0.16 * tsh) * mix(1.0, (0.4 + 1.2 * gd.g) * (1.0 - 0.2 * smoothstep(0.35, 0.9, whole)), gk);
    under = mix(under, vec3(0.66, 0.43, 0.2), gd.b * gk * 0.55);
    vec3 floorCol = mix(land, under, floorAmt);
    // (where the trees are objects of their own, drawn over the map, only the forest's floor is drawn here)
    vec3 withTrees = mix(floorCol, tr.rgb, tr.a * (1.0 - uCoverObjects));
    vec3 forestFlat = mix(land, fbase * (0.84 + 0.22 * fbmW(wp, 2.0, 0.0, 3)), smoothstep(0.05, fringe, fd));
    // (relief first: the crowns stay, but their own lights and darks are drawn nearer the forest's
    // even colour, the more so the steeper the land: on a slope it is the slope's shade that shows)
    float crowns = lod * (1.0 - uCoverRelief * (0.2 + 0.3 * smoothstep(0.05, 0.6, abs(shade))));
    vec3 fcol = mix(forestFlat, withTrees, crowns);
    // (a glade is open land: the forest's colour is not laid over it, but a tree that stands in it is drawn whole)
    land = mix(land, fcol, smoothstep(0.0, mix(0.35, 0.6, uBiomeSoft), fd) * (1.0 - 0.85 * glade * (1.0 - tr.a * (1.0 - uCoverObjects))));
  }

  // shading
  float sh = shade * uHillshade;
  // (relief first: forest and snow hide a faint shade, the one under its pattern, the other in its
  // brightness, so under them the shade is given more weight)
  float forestAmt = smoothstep(0.0, mix(0.35, 0.6, uBiomeSoft), bA.g);
  float snowAmt = bB.g;
  sh *= 1.0 + uCoverRelief * (1.7 * forestAmt + 0.8 * snowAmt);
  sh = sh / (1.0 + abs(sh) * 0.9);
  if (uHatch > 0.0) {
    // engraving: shadows drawn as diagonal hatching, crossed where darkest; lines are tied to the map
    vec2 fc = wp * zp;
    float S = 5.0;
    float dark = clamp(-sh * 1.7 + 0.12 * mtn, 0.0, 1.0);
    float d1 = abs(fract((fc.x + fc.y) / S) - 0.5) * S;
    float d2 = abs(fract((fc.x - fc.y) / S) - 0.5) * S;
    float w1 = dark * S * 0.42;
    float w2 = max(0.0, dark - 0.55) * S * 0.6;
    float ink = max(1.0 - smoothstep(w1 - 0.5, w1 + 0.5, d1), 1.0 - smoothstep(w2 - 0.5, w2 + 0.5, d2)) * step(0.04, dark);
    land *= 1.0 + max(sh, 0.0) * 0.25 * uHatch;
    land = mix(land, uShadowTint, ink * 0.8 * uHatch);
    sh *= 1.0 - uHatch;
  }
  // (snow's shade is cool, not the paper's brown: a shaded snowfield is blue-grey)
  float snowShade = uCoverRelief * snowAmt;
  land = mix(land, land * vec3(0.8, 0.88, 1.0), snowShade * clamp(-sh * 2.2, 0.0, 1.0));
  land *= 1.0 + sh * (sh < 0.0 ? 0.62 : 0.38);
  land = mix(land, uShadowTint, clamp(-sh, 0.0, 1.0) * 0.22 * (1.0 - 0.85 * snowShade));

  // ---------- rivers: the same water as the sea and lakes ----------
  float riverA = 0.0;
  vec3 rcol = vec3(0.0);
  float riverPx = 1e6;
  float riverHwPx = 0.0;
  // a river's bank close up: how far from it, metres (in the water: below zero), and how close the view is (0 from afar)
  float riverM = 1e6;
  float bankK = 0.0;
  if (uRiverOn > 0.5 && uRiverVis > 0.0) {
    // the nearest bank among the cells around: each holds a piece of a river (two arcs from a point
    // of it, as far as they stay on it); the distance is to the nearest point of the arcs, found by
    // a few Newton steps, or to their ends; estimates near the nearest are blended (over about the
    // arcs' tolerance), never adding water. The same as riverDistance in riverField.ts.
    vec2 rc = floor(w - uTexOrigin);
    float sds[18];
    float wts[18];
    float hws[18];
    float sd = 1e6;
    float rhw = 0.0;
    // (which way the nearest river runs here)
    vec2 rdir = vec2(1.0, 0.0);
    bool riverFades = false;
    // the half width on screen, px, under which a river is not drawn (and twice which it is drawn in
    // full): from afar a great map shows its great rivers, and the rest as one comes nearer
    const float RIVER_MIN_PX = ${RIVER_MIN_PX};
    // never thinner than a fine line when zoomed out
    float minHw = 0.7 * px * (uPixel > 0.0 ? uPixel : 1.0);
    for (int k = 0; k < 18; k++) {
      sds[k] = 1e6;
      wts[k] = 0.0;
      hws[k] = 0.0;
      int cellK = k / 2;
      ivec2 p = ivec2(clamp(rc + vec2(float(cellK % 3 - 1), float(cellK / 3 - 1)), vec2(0.0), vec2(uTexSize - 1.0)));
      vec4 v = (k % 2 == 0) ? texelFetch(uRiver, p, 0) : texelFetch(uRiver2, p, 0);
      if (v.z == 0.0) continue;
      // Exact packed integers: adding 0.5 here carries low bits on floats above 2^23.
      // Offsets with the arcs' reach and the slope's bits (see packOffset).
      float ax = floor(v.x / 8.0);
      float bx = v.x - ax * 8.0;
      float ox = floor(ax / 32.0);
      float ahead = (ax - ox * 32.0) / 31.0;
      float ay = floor(v.y / 8.0);
      float by = v.y - ay * 8.0;
      float oy = floor(ay / 32.0);
      float behind = (ay - oy * 32.0) / 31.0;
      vec2 off = (vec2(ox, oy) - 32768.0) / 1024.0;
      // half width (log scale) and the curvature ahead (see packWidth)
      float pw = abs(v.z) - 1.0;
      float hq = floor((pw + 0.5) / 4096.0);
      float hw0 = exp2(hq / 128.0) / 1024.0;
      float kA = (pw - hq * 4096.0) / 4094.0 * 32.0 - 16.0;
      // direction and the curvature behind (see packDirKappa)
      float aq = floor((v.w + 0.5) / 2048.0);
      float a = aq / 1000.0 - 3.14159265;
      float kB = (v.w - aq * 2048.0) / 2046.0 * 32.0 - 16.0;
      // Wide arcs reach in half-width units, with curvature in the reciprocal units.
      float arcScale = max(1.0, hw0);
      ahead *= arcScale;
      behind *= arcScale;
      kA /= arcScale;
      kB /= arcScale;
      // the width slope (see slopeOf)
      float sq = (min(bx * 8.0 + by, 62.0) - 31.0) / 31.0;
      float slope = 8.0 * sq * sq * sq * hw0;
      vec2 cc = uTexOrigin + vec2(p) + 0.5;
      vec2 d = w - cc - off;
      vec2 t = vec2(cos(a), sin(a));
      float x = dot(d, t);
      float y = dot(d, vec2(-t.y, t.x));
      float u = clamp(x, -behind, ahead);
      for (int i = 0; i < 3; i++) {
        float kk = u >= 0.0 ? kA : kB;
        float e = 0.5 * kk * u * u - y;
        float g = u - x + e * kk * u;
        float hh = 1.0 + kk * kk * u * u + e * kk;
        u = clamp(u - g / max(hh, 0.3), -behind, ahead);
      }
      float kk = u >= 0.0 ? kA : kB;
      // a river too thin to tell at this zoom is left out (the least of a great map's many rivers,
      // from afar), coming in as a line that thickens over a doubling of the zoom
      float shown = v.z < 0.0 ? smoothstep(RIVER_MIN_PX, 2.0 * RIVER_MIN_PX, (hw0 + slope * u) / px) : 1.0;
      if (shown <= 0.0) continue;
      sds[k] = length(vec2(x - u, y - 0.5 * kk * u * u)) - max(hw0 + slope * u, minHw * shown);
      hws[k] = hw0;
      vec2 o = abs(w - cc);
      float r = max(0.0, 1.0 - max(o.x, o.y) / 1.5);
      wts[k] = r * r;
      if (sds[k] < sd) {
        sd = sds[k];
        rhw = hw0;
        rdir = normalize(t + kk * u * vec2(-t.y, t.x));
        riverFades = v.z < 0.0;
      }
    }
    float acc = 0.0;
    float wsum = 0.0;
    for (int k = 0; k < 18; k++) {
      if (wts[k] <= 0.0) continue;
      float fade = clamp(0.1 * min(rhw, hws[k]), 0.003, 0.05);
      float near = max(0.0, 1.0 - (sds[k] - sd) / (2.0 * fade));
      float wk = wts[k] * (riverFades ? exp(-max(0.0, sds[k] - sd) / fade) : near * near);
      acc += min(sds[k], sd + 8.0 * fade) * wk;
      wsum += wk;
    }
    if (wsum > 1e-5) sd = acc / wsum;
    // ---------- a river's bank close up ----------
    // From afar a bank is a line. Close up a line ruled along the river's curve is no bank: it
    // wanders a metre or two, by a noise fixed in the world (and no more than a part of the
    // river's own breadth, so a brook keeps its bed).
    float riverCellM = uCellKm * 1000.0;
    bankK = uGroundOn * (1.0 - smoothstep(1.5, 8.0, riverCellM / uZoom)) * step(sd, 1e5);
    if (bankK > 0.0) {
      float wander = 0.7 * (fbmW(wp, riverCellM / uPatScale.y / 28.0, 71.0, 2) - 0.5) + 0.3 * (fbmW(wp, riverCellM / uPatScale.y / 7.0, 83.0, 2) - 0.5);
      sd += bankK * wander * 2.0 * min(2.5, 0.2 * rhw * riverCellM) / riverCellM;
      riverM = sd * riverCellM;
    }
    riverPx = sd / max(px * (uPixel > 0.0 ? uPixel : 1.0), 1e-4);
    riverHwPx = rhw / max(px * (uPixel > 0.0 ? uPixel : 1.0), 1e-4);
    riverA = (uPixel > 0.0 ? step(riverPx, 0.0) : 1.0 - smoothstep(-0.5, 0.5, riverPx)) * uRiverVis;
    // a thread of a river (a few pixels wide, without banks) is drawn in deeper water, so it reads
    rcol = ramp(1.0, 0.04 + 0.1 * clamp(rhw / 6.0, 0.0, 1.0) + 0.45 * (1.0 - smoothstep(1.2, 3.0, riverHwPx)));
    rcol *= 1.0 + shade * 0.05 * uHillshade;
    rcol *= 0.99 + 0.02 * fbmW(wp, 0.3, 100.0, 3);
    // (shallows along the bank: the water pales over its last metres, unevenly)
    if (bankK > 0.0) {
      float shelf = 2.0 + 5.0 * fbmW(wp, riverCellM / uPatScale.y / 19.0, 97.0, 2);
      rcol = mix(rcol, mix(rcol, ramp(1.0, 0.0), 0.55), bankK * smoothstep(-shelf, -0.3, riverM));
    }
    // ---------- a river's water close up: its depth and its current ----------
    if (bankK > 0.0 && riverM < 0.0) rcol = riverCurrent(rcol, -riverM, rdir, riverCellM / uZoom, riverCellM / uPatScale.y, wp, bankK);
  }

  // ---------- water ----------
  float depth = max(-s, 0.0) / 6000.0;
  vec3 water = ramp(1.0, pow(depth, 0.55));
  water *= 1.0 + shade * 0.12 * uHillshade;
  water *= 0.99 + 0.02 * fbmW(wp, 0.3, 100.0, 3);
  // coastline ripples
  float rip = 0.0;
  if (distPx < 0.0 && uRipples > 0.0) {
    float dp = -distPx;
    float k = (dp - 5.0) / 6.5;
    if (k > 0.0 && k < 4.0) {
      float band = abs(fract(k) - 0.5) * 6.5;
      rip = (1.0 - smoothstep(0.35, 1.0, band)) * (1.0 - k / 4.0);
    }
  }
  // (none across a river's mouth)
  water = mix(water, uRippleColor, rip * uRippleAlpha * uRipples * (1.0 - riverA));

  vec3 col = mix(water, land, landA);

  // ---------- painted water (rivers, streams, lakes) ----------
  if (uWaterVis > 0.0) {
    // the water grid is WATER_DETAIL (4) times finer than the terrain's
    vec2 ww = w * 4.0;
    float wv = texture(uWater, (ww - uWatOrigin) / uWatSize).r;
    if (wv > 0.02) {
      // slightly ragged banks
      wv += (vn(ww, 1.7, 33.0) - 0.5) * 0.16;
      float fwv = max(fwidth(wv), 1e-4);
      float wdist = (wv - 0.5) / fwv;
      float wa = uPixel > 0.0 ? step(0.5, wv) : smoothstep(-0.6, 0.6, wdist);
      vec3 rc = ramp(1.0, 0.1) * (0.97 + 0.05 * fbmW(wp, 0.6, 77.0, 2));
      col = mix(col, rc, wa * uWaterVis * landA);
      float bank = 1.0 - smoothstep(uCoastWidth * 0.4 - 0.35, uCoastWidth * 0.4 + 0.6, abs(wdist));
      col = mix(col, uCoastInk, bank * 0.7 * uWaterVis * landA);
    }
  }

  // rivers, on land only: in the sea it is the sea
  // (a river's bank close up: a strip of wet bare ground along the water, some metres wide, here broad, there none)
  if (bankK > 0.0 && riverM > 0.0 && riverM < 12.0) {
    float strand = 6.0 * smoothstep(0.35, 0.75, fbmW(wp, uCellKm * 1000.0 / uPatScale.y / 23.0, 113.0, 2));
    float wet = bankK * (1.0 - smoothstep(0.3 * strand, strand + 0.01, riverM)) * landA;
    col = mix(col, mix(col, biomeColor(3.0) * 0.8, 0.55), wet);
  }
  col = mix(col, rcol, riverA * landA);

  // ---------- lakes: water with its own level ----------
  float lakeA = 0.0;
  // pixels from the lake's smooth shore (no fractal detail), positive in the water
  float lakePx0 = -1e6;
  if (uLakeOn > 0.5) {
    // Cells under a lake hold its level. The water's edge is where phi, the depth of water over
    // the ground, crosses zero; phi is smoothed like the ground (the same cubic B-spline), so the
    // shore is the ground's own curve at the level, wherever the lake's cells end. Dry ground below
    // the level that is not part of the lake (past its outlet, a hollow beside it, a part rubbed
    // out) counts as standing as far above the water as it is below it, so no stray water shows.
    vec2 lt = w - uTexOrigin - 0.5;
    vec2 li = floor(lt);
    vec2 lf = lt - li;
    ivec2 lp = ivec2(clamp(li, vec2(1.0), vec2(uTexSize - 3.0)));
    float lvs[16];
    float lv = -30000.0;
    for (int k = 0; k < 16; k++) {
      float v = texelFetch(uLake, lp + ivec2(k % 4 - 1, k / 4 - 1), 0).r;
      lvs[k] = v;
      if (v > -20000.0 && v < 25000.0) lv = max(lv, v);
    }
    if (lv > -20000.0) {
      vec4 wx = bspline(lf.x);
      vec4 wy = bspline(lf.y);
      vec4 dx = vec4(-0.5 * (1.0 - lf.x) * (1.0 - lf.x), 1.5 * lf.x * lf.x - 2.0 * lf.x, 0.5 + lf.x - 1.5 * lf.x * lf.x, 0.5 * lf.x * lf.x);
      vec4 dy = vec4(-0.5 * (1.0 - lf.y) * (1.0 - lf.y), 1.5 * lf.y * lf.y - 2.0 * lf.y, 0.5 + lf.y - 1.5 * lf.y * lf.y, 0.5 * lf.y * lf.y);
      vec3 ph = vec3(0.0);
      // the level of the cell with the most weight here, for the selection
      float own = -30000.0;
      float ownW = 0.0;
      for (int y = 0; y < 4; y++) {
        float row = 0.0;
        float drow = 0.0;
        for (int x = 0; x < 4; x++) {
          float v = lvs[y * 4 + x];
          float gh = texelFetch(uHeight, lp + ivec2(x - 1, y - 1), 0).r;
          bool wet = v > -20000.0 && v < 25000.0;
          float c = wet ? v - gh : min(-abs(lv - gh), -0.5);
          row += wx[x] * c;
          drow += dx[x] * c;
          float cw = wx[x] * wy[y];
          if (wet && cw > ownW) {
            ownW = cw;
            own = v;
          }
        }
        ph += vec3(wy[y] * row, wy[y] * drow, dy[y] * row);
      }
      float pg = length(ph.yz);
      // A lake's shore is where its ground meets its level, and nowhere else. (It used to be
      // fretted as the sea's coasts are, the shore moved by a drawn detail: on a steep bed that
      // drew land, an island with its fields, over water metres deep, which the lake's own
      // figures and a click on it knew nothing of. Unevenness of a shore is to come from the
      // ground itself.)
      float phiD = ph.x;
      // measured from phi's own slope: fwidth is not defined inside a branch only some pixels take
      float lfw = max(pg * px * (uPixel > 0.0 ? uPixel : 1.0), 1e-3);
      float lpx = phiD / lfw;
      lakePx0 = ph.x / lfw;
      lakeA = uPixel > 0.0 ? step(0.0, phiD) : smoothstep(-0.5, 0.5, lpx);
      // deeper water is darker, as in the sea
      vec3 lc = ramp(1.0, 0.03 + 0.55 * pow(clamp(ph.x / 400.0, 0.0, 1.0), 0.6));
      lc *= 1.0 + shade * 0.05 * uHillshade;
      lc *= 0.99 + 0.02 * fbmW(wp, 0.3, 100.0, 3);
      // ripples along the shore, as at sea
      if (lpx > 0.0 && uRipples > 0.0) {
        float k = (lpx - 5.0) / 6.5;
        if (k > 0.0 && k < 4.0) {
          float band = abs(fract(k) - 0.5) * 6.5;
          lc = mix(lc, uRippleColor, (1.0 - smoothstep(0.35, 1.0, band)) * (1.0 - k / 4.0) * uRippleAlpha * uRipples * (1.0 - riverA));
        }
      }
      // the selected lake glows a little
      // (its bounds are told in the world's cells: a detail area's own grid draws a part of it, or all, as well)
      bool sel = own == uLakeSelLevel && wp.x >= uLakeSel.x && wp.y >= uLakeSel.y && wp.x <= uLakeSel.z && wp.y <= uLakeSel.w;
      if (sel) lc = mix(lc, vec3(1.0, 0.92, 0.55), 0.22);
      // (a broad river of a detail area stands in its bed as a lake's water does: it runs all the same)
      if (uFlowOn > 0.5 && lpx > 0.0) {
        float fmpp = uCellKm * 1000.0 / uZoom;
        float fk = uGroundOn * (1.0 - smoothstep(1.5, 8.0, fmpp));
        vec4 fway = texture(uFlow, (w - uFlowBox.xy) / uFlowBox.zw);
        float fhalf = fway.a * 510.0;
        // (how far in from the river's own bank, by its middle line: the lake's water tells how far
        // its shore is only close by it, so that is asked only to keep the strokes out of the shallows)
        float fin = (1.0 - fway.b * 2.5) * fhalf;
        if (fk > 0.0 && fhalf > 1.0 && fin > 0.0) lc = riverCurrent(lc, fin, normalize(fway.rg * 2.0 - 1.0 + 1e-4), fmpp, uCellKm * 1000.0 / uPatScale.y, wp, fk * smoothstep(0.8, 2.2, lpx * fmpp));
      }
      col = mix(col, lc, lakeA);
      // no shore line across the mouth of a river running in
      float lbank = (1.0 - smoothstep(uCoastWidth * 0.5 - 0.35, uCoastWidth * 0.5 + 0.6, abs(lpx))) * (1.0 - riverA);
      col = mix(col, sel ? vec3(0.95, 0.7, 0.15) : uCoastInk, lbank * 0.92);
      if (sel) col = mix(col, vec3(0.95, 0.7, 0.15), (1.0 - smoothstep(uCoastWidth * 0.5 + 1.5, uCoastWidth * 0.5 + 3.5, abs(lpx))) * 0.35);
    }
  }

  // ---------- contours ----------
  if (uContours > 0.5) {
    float c = s / uContourInterval;
    float cw = max(fwidth(c), 1e-5);
    float d = abs(fract(c + 0.5) - 0.5) / cw;
    float idx = floor(c + 0.5);
    bool major = mod(idx, 5.0) < 0.5;
    float lw = major ? 1.15 : 0.6;
    float a = (1.0 - smoothstep(lw - 0.5, lw + 0.6, d)) * (1.0 - smoothstep(0.12, 0.45, cw));
    a *= s > 0.0 ? (major ? 0.75 : 0.5) : 0.22;
    // lakes and rivers hide the land's contours under them
    a *= (1.0 - lakeA) * (1.0 - riverA);
    col = mix(col, uContourColor, a);
  }

  // ---------- coast ink ----------
  // (none across a river's mouth: the river and the sea are one water; and none under a lake's
  // water: where a lake stands over ground that lies under the sea's level, the sea has no shore)
  float coast = (1.0 - smoothstep(uCoastWidth * 0.5 - 0.35, uCoastWidth * 0.5 + 0.6, abs(distPx))) * (1.0 - riverA) * (1.0 - smoothstep(0.0, 2.0, lakePx0));
  col = mix(col, uCoastInk, coast * 0.92);
  // a river's banks, where it runs over land (its mouth opens into the sea or a lake without one)
  if (riverPx < 1e5) {
    float rbank = 1.0 - smoothstep(uCoastWidth * 0.5 - 0.35, uCoastWidth * 0.5 + 0.6, abs(riverPx));
    // a river a few pixels wide is a blue thread: its banks would swallow it
    rbank *= smoothstep(1.2, 3.0, riverHwPx);
    // it stops at the water's smooth edge (the fractal detail of a low shore flickers, and the
    // bank would break into dashes along it)
    float landPx0 = mix((h - uSea) / max(gmag * px * (uPixel > 0.0 ? uPixel : 1.0), 1e-3), 1000.0, dryA);
    float onLand = smoothstep(0.0, 1.5, landPx0) * (1.0 - smoothstep(-1.5, 0.0, lakePx0));
    col = mix(col, uCoastInk, rbank * 0.92 * onLand * uRiverVis);
  }

  // ---------- the picked land or water: its shore lit where the map draws it ----------
  if (uPickedKind > 0.5) {
    // (how surely this place is the picked one's: its own points and those beside them that lie
    // nearer to it than to a neighbour, through which its drawn shore runs; a grid over a part of
    // the map says nothing of the rest, one over the whole map goes on round a planet)
    vec2 pu = (wp - uPickedRect.xy) / (uPickedRect.zw - uPickedRect.xy);
    bool within = uPickedLocal < 0.5 || (pu.x >= 0.0 && pu.y >= 0.0 && pu.x <= 1.0 && pu.y <= 1.0);
    float mine = within ? smoothstep(0.35, 0.5, texture(uPicked, pu).r) : 0.0;
    if (mine > 0.0) {
      // how far inside it, px: over its land, or over its water. (A land's shore is the sea's or a
      // lake's: an island in a lake has no other, and a land by a lake ends at its water.)
      float inPx = uPickedKind < 1.5 ? min(distPx, -lakePx0) : -distPx;
      // (the line where the map's own shore ink is, no wider: where the ground only comes near the
      // water's level and does not cross it, a low neck, the map draws no shore and nothing is lit)
      float line = 1.0 - smoothstep(uCoastWidth * 0.5 - 0.35, uCoastWidth * 0.5 + 0.9, uPickedKind < 1.5 ? abs(inPx) : abs(distPx));
      // (and a glow outside the shore, over what is not it: never inside, where a neck that comes
      // near the water would light up as a shore; a small one's as much narrower)
      float reach = clamp(0.25 * uPickedSpan * zp, 1.5, 9.0);
      float glow = inPx < 0.0 ? 0.42 * (1.0 - smoothstep(0.0, reach, -inPx)) : 0.0;
      col = mix(col, vec3(0.95, 0.7, 0.15), max(line, glow) * mine * (1.0 - riverA));
    }
  }

  // ---------- height overlay ----------
  if (uOverlay > 0.0) {
    float t = (hD - uMinElev) / (uSea + uMaxElev - uMinElev);
    vec3 hyp = ramp(2.0, t) * (1.0 + shade * 0.45);
    col = mix(col, hyp, uOverlay);
  }

  // ---------- graticule ----------
  if (uGraticule > 0.5) {
    // planets: meridians and parallels every 15° with a stronger equator; flat maps: a km grid
    vec2 g = uFlat > 0.5 ? wp / uGridStep : vec2(wp.x / (uWorldSize.x / 24.0), wp.y / (uWorldSize.y / 12.0));
    vec2 gw = max(fwidth(g), vec2(1e-5));
    vec2 gd = abs(fract(g + 0.5) - 0.5) / gw;
    float l = 1.0 - smoothstep(0.3, 1.1, min(gd.x, gd.y));
    float eq = uFlat > 0.5 ? 0.0 : 1.0 - smoothstep(0.5, 1.6, abs(wp.y - uWorldSize.y * 0.5) / (1.0 / zp));
    col = mix(col, uCoastInk, max(l * 0.28, eq * 0.45));
  }

  // ---------- flat colour levels ----------
  if (uPosterize > 0.5) col = floor(col * uPosterize + 0.5) / uPosterize;

  // ---------- paper ----------
  col = mix(col, uPaper, uPaperAmount);
  float stain = fbmW(wp, 0.05, 11.0, 3);
  col *= 1.0 - uStains * smoothstep(0.45, 0.8, stain);
  float grain = hash12(floor(mod(wp, 256.0) * max(zp, 1.0)) + 0.5) - 0.5;
  col *= 1.0 + grain * uGrain;

  // ---------- a detail area's edge ----------
  float shown = 1.0;
  if (uFrame.x > 0.0) {
    vec2 band = uFrameEdge > 0.0 ? vec2(uFrameEdge) : (uFrame - uFrameOrigin) / 32.0;
    vec2 e = clamp(min(vWorld - uFrameOrigin, uFrame - vWorld) / band, 0.0, 1.0);
    e = e * e * (3.0 - 2.0 * e);
    shown = e.x * e.y;
  }
  finalColor = vec4(col * shown, shown);
}
`;

export const FOG_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vWorld;
out vec4 finalColor;

uniform sampler2D uFog;
uniform vec2 uTexOrigin;
uniform float uTexSize;
uniform float uPreview;
uniform vec3 uFogColor;
uniform vec3 uFogShade;
uniform float uZoom;
uniform float uFogOpacity;
uniform vec2 uWorldSize;

${NOISE}

// soft cloud noise (gradient noise, octaves fade once finer than a few pixels)
float cloud(vec2 w, float seed) {
  float s = 0.0;
  float norm = 0.0;
  float a = 0.5;
  float f = 1.0 / 48.0;
  for (int i = 0; i < 8; i++) {
    float periodPx = uZoom / f;
    float fade = smoothstep(3.0, 12.0, periodPx);
    s += a * fade * gn(w, f, seed + float(i) * 7.13);
    norm += a * fade;
    f *= 2.0;
    a *= 0.52;
  }
  return norm > 0.0 ? 0.5 + 0.5 * s / norm : 0.5;
}

void main() {
  vec2 w = vWorld;
  // fog is stored at half resolution
  float f = texture(uFog, (w * 0.5 - uTexOrigin) / uTexSize).r;
  if (f < 0.003) discard;
  // domain warp gives billowing, swirling mist
  vec2 q = vec2(cloud(w, 3.0), cloud(w, 7.0)) - 0.5;
  float n = cloud(w + q * 70.0, 13.0);
  float n2 = cloud(w + q * 40.0, 41.0);
  float edge = f * (1.0 - f) * 4.0;
  float a = clamp(f + (n - 0.5) * 1.1 * edge, 0.0, 1.0);
  a = smoothstep(0.02, 0.98, a);
  vec3 col = mix(uFogShade, uFogColor, smoothstep(0.2, 0.8, n * 0.65 + n2 * 0.45));
  // soft highlights on cloud tops
  col = mix(col, vec3(1.0), smoothstep(0.62, 0.9, n2) * 0.18);
  if (uPreview > 0.5) {
    float hatch = step(0.82, fract((gl_FragCoord.x + gl_FragCoord.y) / 9.0));
    col = mix(col, uFogShade * 0.6, hatch * 0.6);
    a *= 0.5;
  }
  a *= uFogOpacity;
  finalColor = vec4(col * a, a);
}
`;

/** Full-screen quad for the projected view: positions in CSS pixels. */
export const PROJECT_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
out vec2 vScreen;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vScreen = aPosition;
}
`;

/**
 * The projected view: every screen pixel is taken back through the inverse
 * of the map projection to a longitude and latitude, and coloured from an
 * equirectangular render of that part of the planet (src/core/projections.ts
 * has the same formulas in TypeScript).
 */
export const PROJECT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vScreen;
out vec4 finalColor;

uniform sampler2D uSrc;
uniform float uProj;      // 0 equirect, 1 Mercator, 2 Mollweide, 3 Equal Earth, 4 globe, 5 azimuthal, 6 Gott
uniform float uLon0;
uniform float uSinP0;
uniform float uCosP0;
uniform float uReach;     // azimuthal: radius of the map in radians
uniform float uGottCx;    // Gott: distance of each disk's centre from the middle
uniform vec2 uView;       // canvas size, CSS px
uniform vec2 uPlane;      // plane point at the centre of the view
uniform float uScale;     // CSS px per plane unit
uniform vec4 uSrcRect;    // first longitude, longitude span, top latitude, latitude span (radians)
uniform vec3 uBg;
uniform vec3 uRim;

const float PI = 3.141592653589793;
const float HALF = 1.5707963267948966;

float eeY(float t) { float t2 = t * t; return t * (1.340264 - 0.081106 * t2 + t2 * t2 * t2 * (0.000893 + 0.003796 * t2)); }
float eeDY(float t) { float t2 = t * t; return 1.340264 - 3.0 * 0.081106 * t2 + t2 * t2 * t2 * (7.0 * 0.000893 + 9.0 * 0.003796 * t2); }

vec2 azInverse(vec2 p, float c) {
  float rho = length(p);
  if (rho < 1e-9) return vec2(uLon0, asin(uSinP0));
  float sc = sin(c);
  float cc = cos(c);
  float lat = asin(clamp(cc * uSinP0 + p.y * sc * uCosP0 / rho, -1.0, 1.0));
  float lon = uLon0 + atan(p.x * sc, rho * uCosP0 * cc - p.y * uSinP0 * sc);
  return vec2(lon, lat);
}

// longitude and latitude of a plane point; .z = 1 when it's on the map
vec3 unproject(vec2 p) {
  int id = int(uProj + 0.5);
  if (id == 1) {
    if (abs(p.x) > PI || abs(p.y) > PI) return vec3(0.0);
    return vec3(p.x + uLon0, 2.0 * atan(exp(p.y)) - HALF, 1.0);
  }
  if (id == 2) {
    float S2 = 1.4142135623730951;
    if (abs(p.y) > S2) return vec3(0.0);
    float t = asin(p.y / S2);
    float ct = cos(t);
    float l = ct < 1e-6 ? 0.0 : PI * p.x / (2.0 * S2 * ct);
    if (abs(l) > PI) return vec3(0.0);
    return vec3(l + uLon0, asin(clamp((2.0 * t + sin(2.0 * t)) / PI, -1.0, 1.0)), 1.0);
  }
  if (id == 3) {
    float M = 0.8660254037844386;
    float yMax = eeY(asin(M));
    if (abs(p.y) > yMax) return vec3(0.0);
    float t = p.y / 1.340264;
    for (int i = 0; i < 6; i++) t -= (eeY(t) - p.y) / eeDY(t);
    float l = M * p.x * eeDY(t) / cos(t);
    if (abs(l) > PI) return vec3(0.0);
    return vec3(l + uLon0, asin(clamp(sin(t) / M, -1.0, 1.0)), 1.0);
  }
  if (id == 4) {
    float rho = length(p);
    if (rho > 1.0) return vec3(0.0);
    return vec3(azInverse(p, asin(rho)), 1.0);
  }
  if (id == 5) {
    float rho = length(p);
    if (rho > uReach) return vec3(0.0);
    return vec3(azInverse(p, rho), 1.0);
  }
  if (id == 6) {
    bool south = p.x > 0.0;
    float dx = south ? p.x - uGottCx : p.x + uGottCx;
    float c = length(vec2(dx, p.y));
    if (c > HALF) return vec3(0.0);
    float l = south ? atan(-dx, -p.y) : atan(dx, -p.y);
    return vec3(l + uLon0, south ? c - HALF : HALF - c, 1.0);
  }
  if (abs(p.x) > PI || abs(p.y) > HALF) return vec3(0.0);
  return vec3(p.x + uLon0, p.y, 1.0);
}

void main() {
  vec2 p = uPlane + vec2(vScreen.x - uView.x * 0.5, uView.y * 0.5 - vScreen.y) / uScale;
  vec3 ll = unproject(p);
  if (ll.z < 0.5) {
    finalColor = vec4(uBg, 1.0);
    return;
  }
  float lonRel = mod(ll.x - uSrcRect.x, 2.0 * PI);
  vec2 uv = vec2(lonRel / uSrcRect.y, (uSrcRect.z - ll.y) / uSrcRect.w);
  vec3 col = texture(uSrc, clamp(uv, vec2(0.0), vec2(1.0))).rgb;
  int id = int(uProj + 0.5);
  if (id == 4) {
    // a globe darkens a little towards its rim, like a sphere lit from the front
    col *= 0.8 + 0.2 * sqrt(max(0.0, 1.0 - dot(p, p)));
  }
  // a fine ink rim along the map's edge
  float edge = 1e9;
  if (id == 4) edge = (1.0 - length(p)) * uScale;
  else if (id == 5) edge = (uReach - length(p)) * uScale;
  else if (id == 6) edge = (HALF - length(vec2(p.x > 0.0 ? p.x - uGottCx : p.x + uGottCx, p.y))) * uScale;
  col = mix(col, uRim, (1.0 - smoothstep(0.6, 1.6, edge)) * 0.8);
  finalColor = vec4(col, 1.0);
}
`;
