import { Container, Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import { buildingsOf, type Building, type Scale } from '../model/buildings';
import type { DetailArea } from '../model/types';
import { plotsOf, type Plot } from '../model/plots';
import { buildingMeshes, massMeshes, outlineMesh, plotMeshes, type ColourMesh } from './buildingGeometry';
import { BLOCK_M } from './buildingDetails';
import { buildingsOfPieces, changedPieces, PIECE_M, type PieceGrid } from './buildingPieces';
import { festivePlace } from './festive';
import { StandingBuildings } from './StandingBuildings';
import type { WorldLayer } from './MapRenderer';
import { boxInView, boxOf, type Box, type ViewRect } from './vectorGeometry';

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aColor;
in vec3 aPattern;
in vec3 aExt;
out vec4 vColor;
out vec3 vPat;
out vec3 vExt;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vColor = aColor;
  vPat = aPattern;
  vExt = aExt;
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec4 vColor;
// metres along the eaves and down the slope, and the roofing's pattern (0: none, -1 and -2:
// stone and brick paving in local plan coordinates). On a plot: metres
// from its corner along it and across, and what it is (6 a kitchen garden, 7 an orchard, 8 a pen,
// 10 the green, 11 to 16 a strip of the common fields by its crop, 17 a woodyard, 18 an apiary,
// 19 drying racks, 20 a paddock, 21 a jetty, 22 a market square, 23 a town house's yard, 24 a churchyard,
// 25 a cloister's garden, 26 a great house's garden, 27 a vineyard, 28 a fairground, 29 a paved court)
in vec3 vPat;
// a plot's sides, metres, and a number of its own (its chances)
in vec3 vExt;
out vec4 fragColor;
uniform float uAlpha;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// a noise that changes smoothly, 0 to 1, a cell of it one unit wide; and one of several sizes laid together
float soft(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloud(vec2 p) {
  return 0.5 * soft(p) + 0.3 * soft(p * 2.1 + 17.0) + 0.2 * soft(p * 4.3 + 41.0);
}

// rows a period apart, -1 to 1 across each, fading out where a row is under a couple of pixels (mpp: metres a pixel)
float rows(float x, float period, float mpp) {
  return sin(x * 6.28318 / period) * clamp(1.0 - mpp * 2.2 / period, 0.0, 1.0);
}

const vec3 SOIL = vec3(0.41, 0.32, 0.235);
const vec3 GRASS = vec3(0.5, 0.56, 0.32);

// A plot's ground. p: metres from its corner; size: its sides; kind: what it is; base: its own
// colour (a crop's, a little lighter or darker strip by strip); mpp: metres a pixel. Returns the
// colour and how much of the ground under it is covered (a field has no ruled edge: its crop
// thins out into the balk of grass about it).
vec4 plotGround(vec2 p, vec2 size, float kind, vec3 base, float seed, float mpp) {
  vec2 q = p + seed * vec2(37.0, 91.0);
  // (how far in from the plot's bound, m; the bound wanders a little)
  float edge = min(min(p.x, size.x - p.x), min(p.y, size.y - p.y));
  float wander = (soft(q / 5.3) - 0.5) * 1.1 * clamp(1.0 - mpp / 3.0, 0.0, 1.0);
  // (where the crop stood better and worse, in patches of tens of metres; the ground's crumbs, close up)
  float stand = cloud(q / 16.0);
  float crumb = mix(0.5, soft(q / 0.55), clamp(1.0 - mpp / 0.6, 0.0, 1.0));
  float tuft = mix(0.5, soft(q / 1.9), clamp(1.0 - mpp / 2.0, 0.0, 1.0));
  vec3 soil = SOIL * (0.9 + 0.2 * crumb) * (0.93 + 0.14 * stand);
  vec3 grass = GRASS * (0.92 + 0.16 * tuft) * (0.95 + 0.1 * stand);
  vec3 col;
  float cover = 1.0;
  if (kind < 6.5) {
    // a kitchen garden: beds across the plot with trodden paths between, each bed of its own: heads
    // of cabbage in rows, a green crop, roots in thin lines, or dug earth
    float bedM = 2.6;
    float bed = floor(p.y / bedM);
    float in_ = fract(p.y / bedM) * bedM;
    float what = hash(vec2(bed, seed * 13.0 + 3.0));
    vec3 green = mix(vec3(0.33, 0.47, 0.22), vec3(0.47, 0.55, 0.27), hash(vec2(bed, seed * 7.0 + 1.0)));
    vec3 bedCol;
    if (what < 0.3) {
      vec2 c = vec2(fract(p.x / 0.8) - 0.5, fract(in_ / 0.8 - 0.3) - 0.5);
      float head = 1.0 - smoothstep(0.26, 0.4, length(c));
      bedCol = mix(soil, green * vec3(0.9, 1.05, 1.0) * (0.85 + 0.3 * hash(floor(vec2(p.x, in_) / 0.8) + bed)), head * clamp(1.0 - mpp / 0.5, 0.0, 1.0) + 0.55 * clamp(mpp / 0.5, 0.0, 1.0));
    } else if (what < 0.6) {
      bedCol = green * (0.9 + 0.2 * tuft) * (0.96 + 0.06 * rows(p.x, 0.5, mpp));
    } else if (what < 0.85) {
      bedCol = mix(soil, green, smoothstep(0.1, 0.7, rows(in_ - 0.35, 0.65, mpp)) * 0.8 + 0.12 * clamp(mpp / 0.4, 0.0, 1.0));
    } else {
      bedCol = soil * (0.95 + 0.08 * rows(p.x, 0.9, mpp));
    }
    float inBed = smoothstep(0.22, 0.42, in_) * (1.0 - smoothstep(bedM - 0.42, bedM - 0.22, in_));
    // (a path down the middle of a broad garden, and one about it inside the fence)
    float way = size.x > 11.0 ? smoothstep(0.35, 0.6, abs(p.x - size.x * 0.5)) : 1.0;
    inBed *= way * smoothstep(0.7, 1.0, edge);
    vec3 path = mix(SOIL * 1.32, GRASS * 0.95, 0.35 + 0.3 * tuft) * (0.95 + 0.1 * crumb);
    col = mix(path, bedCol, inBed);
  } else if (kind < 7.5) {
    // an orchard: short grass, trees in rows, each crown lit from the north-west with its shade beside it
    col = grass * 0.97;
    float gap = 5.6;
    vec2 cell = floor(p / gap);
    vec2 c = (fract(p / gap) - 0.5) * gap + (vec2(hash(cell + seed), hash(cell + seed + 5.0)) - 0.5) * 1.0;
    float r = 1.75 + 0.5 * hash(cell + seed + 9.0);
    float there = step(1.6, min(min(cell.x * gap + gap * 0.5, size.x - cell.x * gap - gap * 0.5), min(cell.y * gap + gap * 0.5, size.y - cell.y * gap - gap * 0.5)));
    float shade = (1.0 - smoothstep(r * 0.8, r * 1.15, length(c - vec2(0.9, 1.1)))) * there;
    col *= 1.0 - 0.3 * shade;
    float crown = (1.0 - smoothstep(r - 0.35, r, length(c) + 0.35 * (soft(q / 0.6) - 0.5))) * there;
    vec3 leaf = mix(vec3(0.23, 0.39, 0.19), vec3(0.33, 0.47, 0.22), hash(cell + seed + 2.0));
    leaf *= 0.82 + 0.36 * clamp(0.5 - dot(c, vec2(0.6, 0.75)) / (2.0 * r), 0.0, 1.0);
    leaf *= 0.92 + 0.16 * soft(q / 0.45);
    col = mix(col, leaf, crown);
  } else if (kind < 8.5) {
    // a pen: earth trodden bare, muddier in patches and by the fence where the beasts stand, straw strewn here and there
    vec3 earth = vec3(0.56, 0.48, 0.36) * (0.92 + 0.16 * crumb);
    float mud = smoothstep(0.45, 0.7, cloud(q / 5.0)) * 0.6 + (1.0 - smoothstep(0.5, 2.5, edge)) * 0.35;
    col = mix(earth, SOIL * 0.95, clamp(mud, 0.0, 0.8));
    col = mix(col, vec3(0.74, 0.67, 0.42), smoothstep(0.62, 0.8, soft(q / 1.3 + 50.0)) * 0.55);
    col = mix(col, grass, smoothstep(0.7, 0.85, soft(q / 2.7 + 90.0)) * 0.5);
  } else if (kind < 10.5) {
    // the green: grass grazed short, worn to earth where feet cross it
    col = mix(grass * 1.03, SOIL * 1.35, smoothstep(0.58, 0.8, cloud(q / 9.0)) * 0.55);
    cover = smoothstep(0.0, 2.5, edge + wander * 1.5);
  } else if (kind < 16.5) {
    // a strip of the common fields: its rows run along it; ploughed up into a ridge, a little lighter along its crown
    float across = p.y;
    float crop = kind - 11.0;
    if (crop < 0.5) {
      // ripe grain: gold, sown close, lighter and darker in patches, greener where it stood in the wet
      col = base * (0.97 + 0.05 * rows(across, 1.7, mpp)) * (0.88 + 0.24 * stand) * (0.94 + 0.12 * tuft);
      col = mix(col, col * vec3(0.9, 1.04, 0.86), smoothstep(0.55, 0.75, cloud(q / 31.0 + 7.0)));
    } else if (crop < 1.5) {
      // ploughland: bare soil, a furrow every couple of metres
      col = soil * (base / SOIL) * (0.92 + 0.13 * rows(across, 2.4, mpp));
    } else if (crop < 2.5) {
      // fallow: weeds coming up in clumps through last year's soil, grazed
      col = mix(soil * 1.2, grass * (base / GRASS), clamp(0.45 + 1.5 * (stand - 0.5) + 1.1 * (tuft - 0.5), 0.0, 1.0));
    } else if (crop < 3.5) {
      // young corn: green rows with the soil between them still showing
      col = mix(soil * 1.05, base * (0.9 + 0.2 * stand), smoothstep(-0.3, 0.5, rows(across, 1.9, mpp)) * 0.78 + 0.12);
    } else if (crop < 4.5) {
      // stubble: pale straw in rows after the harvest, the soil coming through
      col = mix(base * (0.95 + 0.06 * rows(across, 1.3, mpp)), soil * 1.25, 0.2 + 0.35 * tuft * (1.0 - 0.5 * stand));
    } else {
      // a meadow mown for hay: the swaths of the scythe, and the hay in cocks
      col = grass * (base / GRASS) * (1.02 + 0.04 * rows(across, 3.1, mpp));
      vec2 hc = floor(p / vec2(11.0, 7.5));
      vec2 hp = (fract(p / vec2(11.0, 7.5)) - 0.5) * vec2(11.0, 7.5) + (vec2(hash(hc + seed), hash(hc + seed + 3.0)) - 0.5) * 3.0;
      float cock = (1.0 - smoothstep(0.9, 1.4, length(hp))) * step(0.45, hash(hc + seed + 8.0)) * step(2.0, edge);
      col *= 1.0 - 0.25 * (1.0 - smoothstep(0.9, 1.9, length(hp - vec2(0.7, 0.8)))) * step(0.45, hash(hc + seed + 8.0)) * step(2.0, edge);
      col = mix(col, vec3(0.78, 0.69, 0.4) * (0.9 + 0.2 * soft(q / 0.4)), cock);
    }
    col *= 0.955 + 0.07 * sin(3.14159 * clamp(across / size.y, 0.0, 1.0));
    // (a balk of grass along its bounds, and the crop thinning out into it)
    col = mix(grass * 0.95, col, smoothstep(0.7, 2.0, edge + wander));
    cover = smoothstep(0.0, 1.1, edge + wander * 0.7);
  } else if (kind < 17.5) {
    // a woodyard: earth strewn with chips, logs cut to length and stacked in rows, each stack its own height of wood
    col = mix(SOIL * 1.45, vec3(0.72, 0.62, 0.44), 0.35 + 0.3 * soft(q / 0.8)) * (0.93 + 0.14 * crumb);
    vec2 cs = vec2(6.4, 3.4);
    vec2 sc = floor(p / cs);
    vec2 sp = (fract(p / cs) - 0.5) * cs;
    float has = step(0.4, hash(sc + seed * 3.0)) * step(1.0, min(min(sc.x * cs.x, size.x - (sc.x + 1.0) * cs.x), min(sc.y * cs.y, size.y - (sc.y + 1.0) * cs.y)) + 1.6);
    float inStack = (1.0 - smoothstep(2.3, 2.45, abs(sp.x))) * (1.0 - smoothstep(0.75, 0.9, abs(sp.y))) * has;
    col *= 1.0 - 0.28 * (1.0 - smoothstep(2.4, 3.0, abs(sp.x - 0.5))) * (1.0 - smoothstep(0.8, 1.4, abs(sp.y - 0.6))) * has;
    vec3 logs = mix(vec3(0.45, 0.33, 0.22), vec3(0.62, 0.5, 0.34), hash(vec2(floor(p.x / 0.32), sc.y + sc.x * 7.0))) * (0.9 + 0.2 * hash(sc + 4.0));
    col = mix(col, logs, inStack);
    cover = smoothstep(0.0, 1.6, edge + wander);
  } else if (kind < 18.5) {
    // an apiary: grass and flowers, the hives in rows, each under its cap of straw
    col = mix(grass * 1.02, vec3(0.74, 0.7, 0.42), smoothstep(0.7, 0.85, soft(q / 0.7)) * 0.5);
    vec2 hs = vec2(2.6, 3.0);
    vec2 hc = floor(p / hs);
    vec2 hp = (fract(p / hs) - 0.5) * hs;
    float there = step(0.3, hash(hc + seed * 5.0)) * step(1.2, edge);
    col *= 1.0 - 0.3 * (1.0 - smoothstep(0.35, 0.75, length(hp - vec2(0.3, 0.35)))) * there;
    float hive = (1.0 - smoothstep(0.36, 0.46, max(abs(hp.x), abs(hp.y)))) * there;
    col = mix(col, vec3(0.76, 0.66, 0.38) * (0.85 + 0.25 * (1.0 - smoothstep(0.0, 0.4, length(hp + 0.12)))), hive);
  } else if (kind < 19.5) {
    // drying racks: poles in rows over trodden ground, fish, hides or nets hung along them
    col = mix(SOIL * 1.5, grass, 0.25 + 0.4 * tuft) * (0.94 + 0.12 * crumb);
    float rowM = 3.2;
    float rr = (fract(p.y / rowM) - 0.5) * rowM;
    float inRows = step(1.2, min(p.x, size.x - p.x)) * step(1.0, min(p.y, size.y - p.y));
    col *= 1.0 - 0.22 * (1.0 - smoothstep(0.15, 0.6, abs(rr - 0.45))) * inRows;
    float hung = (1.0 - smoothstep(0.2, 0.32, abs(rr))) * step(0.3, hash(vec2(floor(p.x / 0.7), floor(p.y / rowM) + seed))) * inRows;
    col = mix(col, mix(vec3(0.8, 0.76, 0.66), vec3(0.6, 0.5, 0.4), hash(vec2(floor(p.x / 0.7), 2.0 + floor(p.y / rowM)))), hung * clamp(1.0 - mpp / 0.6, 0.3, 1.0));
    col = mix(col, vec3(0.3, 0.23, 0.16), (1.0 - smoothstep(0.05, 0.11, abs(rr))) * inRows * clamp(1.0 - mpp / 0.3, 0.0, 1.0));
    cover = smoothstep(0.0, 1.8, edge + wander);
  } else if (kind < 20.5) {
    // a paddock: grass grazed short and paler, trodden bare by the gate and along the fence, dung about
    vec3 grazed = mix(grass * 1.04, vec3(0.62, 0.6, 0.38), 0.3 + 0.3 * stand);
    float worn = (1.0 - smoothstep(2.0, 9.0, length(p - vec2(size.x * 0.5, 0.0)))) * 0.8 + (1.0 - smoothstep(0.4, 2.2, edge)) * 0.4 + smoothstep(0.62, 0.8, cloud(q / 7.0)) * 0.35;
    col = mix(grazed, SOIL * 1.4 * (0.92 + 0.16 * crumb), clamp(worn, 0.0, 0.85));
    col = mix(col, SOIL * 0.8, smoothstep(0.86, 0.93, soft(q / 0.5 + 70.0)) * 0.6);
  } else if (kind > 21.5 && kind < 22.5) {
    // a market square: cobbles, worn smooth and paler where the carts and the feet go, weeds at its edges
    vec2 cb = floor(p / 0.42 + vec2(0.5 * mod(floor(p.y / 0.42), 2.0), 0.0));
    float stone = 0.9 + 0.2 * hash(cb + seed);
    col = vec3(0.6, 0.57, 0.51) * mix(1.0, stone, clamp(1.0 - mpp / 0.35, 0.0, 1.0)) * (0.94 + 0.12 * stand);
    col = mix(col, vec3(0.68, 0.64, 0.56), smoothstep(0.45, 0.7, cloud(q / 11.0 + 20.0)) * 0.5);
    col = mix(col, grass * 0.9, smoothstep(0.6, 0.85, soft(q / 1.7 + 40.0)) * (1.0 - smoothstep(0.5, 3.5, edge)) * 0.7);
    cover = smoothstep(0.0, 1.0, edge + wander * 0.5);
  } else if (kind > 22.5 && kind < 23.5) {
    // the yard behind a town house: trodden earth, weeds along the walls, a midden; and, yard by yard, a woodpile stacked
    // along one side, a well, a hen run of trodden straw, or nothing more
    col = mix(SOIL * 1.45, vec3(0.58, 0.52, 0.4), 0.4 + 0.3 * stand) * (0.92 + 0.16 * crumb);
    col = mix(col, grass * 0.92, smoothstep(0.55, 0.8, soft(q / 1.9 + 30.0)) * 0.55);
    col = mix(col, SOIL * 0.8, smoothstep(0.8, 0.9, soft(q / 2.3 + 60.0)) * 0.6);
    float which = fract(seed * 0.618);
    float close = clamp(1.0 - mpp / 0.5, 0.0, 1.0);
    if (which < 0.35) {
      // (a woodpile along a side: logs end on, in a row a metre deep)
      float pile = step(p.x, 1.2) * step(1.0, p.y) * step(p.y, size.y * 0.6);
      vec3 logs = mix(vec3(0.45, 0.33, 0.22), vec3(0.64, 0.52, 0.36), hash(floor(p / 0.3) + seed)) * (0.9 + 0.15 * soft(q / 0.2));
      col = mix(col, logs, pile * (0.5 + 0.5 * close));
      col *= 1.0 - 0.25 * step(1.2, p.x) * step(p.x, 1.9) * step(1.0, p.y) * step(p.y, size.y * 0.6);
    } else if (which < 0.6) {
      // (a well, its stone ring and the dark water)
      vec2 wc = vec2(size.x * 0.7, size.y * 0.35);
      float r = length(p - wc);
      col = mix(col, vec3(0.6, 0.58, 0.54), 1.0 - smoothstep(0.75, 0.85, r));
      col = mix(col, vec3(0.12, 0.15, 0.16), (1.0 - smoothstep(0.42, 0.5, r)) * (0.4 + 0.6 * close));
    } else if (which < 0.78) {
      // (a hen run: straw strewn over the earth in the far half)
      col = mix(col, vec3(0.74, 0.67, 0.42) * (0.9 + 0.2 * soft(q / 0.4)), smoothstep(0.45, 0.7, soft(q / 0.9 + 11.0)) * step(size.y * 0.55, p.y) * 0.6);
    }
    cover = smoothstep(0.0, 0.8, edge);
  } else if (kind > 28.5) {
    // a paved court: setts laid in rows, worn in a way from the gate to the door, a gutter down the middle to the street, a well
    vec2 cb = floor(p / vec2(0.32, 0.22) + vec2(0.5 * mod(floor(p.y / 0.22), 2.0), 0.0));
    float sett = 0.88 + 0.22 * hash(cb + seed);
    col = vec3(0.56, 0.53, 0.47) * mix(1.0, sett, clamp(1.0 - mpp / 0.25, 0.0, 1.0)) * (0.95 + 0.1 * stand);
    col = mix(col, vec3(0.64, 0.6, 0.53), (1.0 - smoothstep(0.8, 1.6, abs(p.x - size.x * 0.5))) * 0.4);
    col = mix(col, vec3(0.4, 0.38, 0.35), (1.0 - smoothstep(0.1, 0.18, abs(p.x - size.x * 0.5))) * clamp(1.0 - mpp / 0.3, 0.0, 1.0));
    col = mix(col, grass * 0.85, smoothstep(0.65, 0.85, soft(q / 1.3 + 9.0)) * (1.0 - smoothstep(0.3, 1.2, edge)) * 0.6);
    vec2 wc = vec2(size.x * 0.25, size.y * 0.55);
    float r = length(p - wc);
    col = mix(col, vec3(0.62, 0.6, 0.56), 1.0 - smoothstep(0.75, 0.85, r));
    col = mix(col, vec3(0.12, 0.15, 0.16), 1.0 - smoothstep(0.42, 0.5, r));
    cover = smoothstep(0.0, 0.6, edge);
  } else if (kind > 23.5 && kind < 24.5) {
    // a churchyard: grass kept short, the graves in rows (a mound and a stone at its head), a path through, a yew or two
    col = grass * 1.02 * (0.95 + 0.08 * stand);
    vec2 gs = vec2(1.5, 2.9);
    vec2 gc = floor(p / gs);
    vec2 gp = fract(p / gs) * gs;
    float inner = step(1.6, edge);
    float path = 1.0 - smoothstep(0.7, 1.0, abs(p.x - size.x * 0.5));
    float grave = step(0.38, hash(gc + seed * 11.0)) * inner * (1.0 - path);
    float close = clamp(1.0 - mpp / 0.35, 0.0, 1.0);
    float mound = (1.0 - smoothstep(0.32, 0.42, abs(gp.x - 0.75))) * (1.0 - smoothstep(0.85, 1.0, abs(gp.y - 1.55))) * grave;
    col = mix(col, grass * 0.86, mound * (0.4 + 0.6 * close));
    float stone = (1.0 - smoothstep(0.24, 0.3, abs(gp.x - 0.75))) * (1.0 - smoothstep(0.08, 0.14, abs(gp.y - 0.45))) * grave;
    col = mix(col, vec3(0.66, 0.65, 0.62) * (0.88 + 0.2 * hash(gc + 3.0)), stone * (0.35 + 0.65 * close));
    col = mix(col, mix(SOIL * 1.4, vec3(0.62, 0.58, 0.5), 0.5), path * 0.85);
    // (a yew here and there, dark, with its shade)
    vec2 ys = vec2(9.0);
    vec2 yc = floor(p / ys);
    vec2 yp = (fract(p / ys) - 0.5) * ys;
    float yew = step(0.8, hash(yc + seed * 5.0)) * step(3.0, edge);
    col *= 1.0 - 0.3 * (1.0 - smoothstep(1.4, 2.2, length(yp - vec2(0.7, 0.8)))) * yew;
    col = mix(col, vec3(0.15, 0.27, 0.15) * (0.85 + 0.3 * soft(q / 0.5)), (1.0 - smoothstep(1.5, 1.9, length(yp))) * yew);
  } else if (kind > 24.5 && kind < 25.5) {
    // a cloister's garden: four quarters of beds of herbs within a path round and a cross of paths, a well in the middle
    vec2 m = size * 0.5;
    float paths = min(min(abs(p.x - m.x), abs(p.y - m.y)) - 0.8, edge - 1.5);
    float onPath = 1.0 - smoothstep(-0.1, 0.1, paths);
    float bedM = 1.6;
    float bed = floor((p.y < m.y ? p.y : size.y - p.y) / bedM);
    float inBed = smoothstep(0.2, 0.35, fract((p.y < m.y ? p.y : size.y - p.y) / bedM) * bedM) * (1.0 - smoothstep(bedM - 0.35, bedM - 0.2, fract((p.y < m.y ? p.y : size.y - p.y) / bedM) * bedM));
    float quarter = (p.x < m.x ? 0.0 : 1.0) + (p.y < m.y ? 0.0 : 2.0);
    vec3 herb = mix(vec3(0.36, 0.48, 0.27), vec3(0.5, 0.55, 0.33), hash(vec2(bed, quarter + seed)));
    herb = mix(herb, vec3(0.58, 0.48, 0.62), step(0.85, hash(vec2(bed + 7.0, quarter))) * 0.6);
    vec3 beds = mix(SOIL * 1.05, herb * (0.9 + 0.2 * tuft), mix(inBed, 0.7, clamp(mpp / 0.6, 0.0, 1.0)));
    col = mix(beds, mix(vec3(0.7, 0.66, 0.57), grass, 0.15) * (0.94 + 0.1 * crumb), onPath);
    float r = length(p - m);
    col = mix(col, vec3(0.6, 0.59, 0.56), 1.0 - smoothstep(1.3, 1.45, r));
    col = mix(col, vec3(0.16, 0.2, 0.22), 1.0 - smoothstep(0.7, 0.85, r));
  } else if (kind > 25.5 && kind < 26.5) {
    // a great house's garden: lawns about a cross of gravel walks, beds of flowers in each, trees along the walk round it, a fountain
    vec2 m = size * 0.5;
    vec3 lawn = GRASS * vec3(0.95, 1.08, 0.92) * (0.96 + 0.08 * tuft);
    float walks = min(min(abs(p.x - m.x), abs(p.y - m.y)) - 1.2, edge - 3.6);
    float onWalk = (1.0 - smoothstep(-0.1, 0.1, walks)) * step(2.2, edge);
    vec2 qd = abs(p - m) - vec2(1.2);
    vec2 qs = max(m - vec2(4.8), vec2(0.5));
    vec2 bc = (qd - qs * 0.5) / max(qs * 0.5, vec2(0.01));
    float inFlowers = step(max(abs(bc.x), abs(bc.y)), 0.55) * step(0.0, qd.x) * step(0.0, qd.y);
    vec3 bloom = mix(vec3(0.72, 0.3, 0.3), vec3(0.85, 0.8, 0.45), step(0.5, hash(floor(p / 0.5) + seed)));
    bloom = mix(bloom, vec3(0.85, 0.85, 0.82), step(0.75, hash(floor(p / 0.5) + seed + 9.0)));
    vec3 flowers = mix(vec3(0.3, 0.45, 0.24), bloom, step(0.55, hash(floor(p / 0.5) + seed + 4.0)) * clamp(1.0 - mpp / 0.4, 0.25, 1.0));
    col = mix(lawn, flowers, inFlowers);
    col = mix(col, vec3(0.74, 0.7, 0.6) * (0.94 + 0.1 * crumb), onWalk);
    // (the trees along the walk round it, a crown every six metres)
    float along = abs(edge - 2.4);
    float t = (p.x < 2.9 || size.x - p.x < 2.9) ? p.y : p.x;
    vec2 tp = vec2(along, (fract(t / 6.0) - 0.5) * 6.0);
    float crown = (1.0 - smoothstep(1.5, 1.9, length(tp))) * step(edge, 4.5);
    col *= 1.0 - 0.25 * (1.0 - smoothstep(1.4, 2.2, length(tp - vec2(0.6, 0.8)))) * step(edge, 5.0);
    col = mix(col, vec3(0.24, 0.4, 0.2) * (0.85 + 0.3 * soft(q / 0.5)), crown);
    float r = length(p - m);
    col = mix(col, vec3(0.66, 0.64, 0.6), 1.0 - smoothstep(2.0, 2.2, r));
    col = mix(col, vec3(0.3, 0.42, 0.5), 1.0 - smoothstep(1.4, 1.6, r));
  } else if (kind > 26.5 && kind < 27.5) {
    // a vineyard: the vines in rows on bare soil, grass between, each stock and its leaves a knot along the row
    float rowM = 1.9;
    float rr = (fract(p.y / rowM) - 0.5) * rowM;
    float stockAt = (fract(p.x / 1.15) - 0.5) * 1.15;
    vec3 ground = mix(SOIL * 1.12, grass * 0.95, 0.35 + 0.4 * tuft);
    float leaf = 1.0 - smoothstep(0.35, 0.6, length(vec2(stockAt * 0.7, rr)) + 0.25 * (soft(q / 0.4) - 0.5));
    float far = clamp(mpp / 0.5, 0.0, 1.0);
    leaf = mix(leaf, (1.0 - smoothstep(0.25, 0.6, abs(rr))) * 0.85, far);
    vec3 vine = mix(vec3(0.27, 0.4, 0.2), vec3(0.4, 0.5, 0.25), hash(floor(p / vec2(1.15, rowM)) + seed));
    col = mix(ground, vine, leaf * step(1.0, edge));
    cover = smoothstep(0.0, 1.0, edge + wander);
  } else if (kind > 27.5 && kind < 28.5) {
    // a fairground: grass worn by beasts and feet, ruts of the carts across it, hurdles penning the beasts in rows at one side
    col = mix(grass * 1.02, SOIL * 1.35 * (0.92 + 0.16 * crumb), clamp(smoothstep(0.42, 0.75, cloud(q / 8.0)) * 0.8 + 0.15, 0.0, 0.85));
    float rut = 1.0 - smoothstep(0.15, 0.35, abs(fract((p.x + 0.35 * p.y + 8.0 * soft(q / 30.0)) / 9.0) - 0.5) * 9.0 - 0.4);
    col = mix(col, SOIL * 0.9, rut * 0.4 * clamp(1.0 - mpp / 0.8, 0.0, 1.0));
    vec2 pen = vec2(4.2, 4.2);
    vec2 pp = fract(p / pen) * pen;
    float penned = step(p.y, size.y * 0.35) * step(2.0, edge);
    float hurdle = (1.0 - smoothstep(0.08, 0.16, min(pp.x, pp.y))) * penned * clamp(1.0 - mpp / 0.4, 0.0, 1.0);
    col = mix(col, vec3(0.4, 0.31, 0.2), hurdle);
    col = mix(col, vec3(0.74, 0.67, 0.42), smoothstep(0.7, 0.85, soft(q / 1.1 + 20.0)) * 0.45 * penned);
    cover = smoothstep(0.0, 2.0, edge + wander * 1.5);
  } else {
    // a jetty: planks laid across two beams, out over the water
    float plank = floor(p.x / 0.32);
    col = vec3(0.56, 0.45, 0.31) * (0.86 + 0.24 * hash(vec2(plank, seed))) * (0.95 + 0.08 * soft(q / 0.3));
    col *= 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.06, abs(fract(p.x / 0.32) - 0.5) - 0.44) ) * clamp(1.0 - mpp / 0.2, 0.0, 1.0);
    col *= 1.0 - 0.25 * (1.0 - smoothstep(0.1, 0.3, edge));
  }
  return vec4(col, cover);
}

// Paving on a wall walk. Measure the pixel footprint before staggering the courses:
// the jump of half a block at a joint must not be counted towards it.
float paving(vec2 p, bool brick) {
  vec2 block = brick ? vec2(${BLOCK_M.brick.join(', ')}) : vec2(${BLOCK_M.stone.join(', ')});
  float pixel = max(length(dFdx(p)), length(dFdy(p)));
  float near = 1.0 - smoothstep(0.15, 0.55, pixel / block.y);
  if (near <= 0.0) return 1.0;
  vec2 q = p / block;
  float row = floor(q.y);
  q.x += 0.5 * mod(row, 2.0) + (brick ? 0.0 : 0.32 * hash(vec2(row, 13.0)));
  vec2 d = (0.5 - abs(fract(q) - 0.5)) * block;
  float edge = min(d.x, d.y);
  float seam = 1.0 - smoothstep(0.006, 0.022 + pixel, edge);
  float lip = 1.0 - smoothstep(0.02, 0.065 + pixel, edge);
  float stone = 0.9 + 0.20 * hash(floor(q));
  return mix(1.0, stone + 0.11 * lip - 0.4 * seam, near);
}

void main() {
  vec3 rgb = vColor.rgb;
  float a = vColor.a * uAlpha;
  if (vPat.z > 5.5) {
    vec2 p = vPat.xy;
    vec4 g = plotGround(p, vExt.xy, vPat.z, rgb, vExt.z, max(length(dFdx(p)), length(dFdy(p))));
    rgb = g.rgb;
    a *= g.a;
  } else if (vPat.z < -0.5) {
    rgb *= paving(vPat.xy, vPat.z < -1.5);
  } else if (vPat.z > 0.5) {
    // a roofing close up: courses of tile or slate, streaks of thatch, boards of shingle, tufts of turf
    vec2 p = vPat.xy;
    float k = 1.0;
    if (vPat.z < 1.5) {
      float row = floor(p.y / 0.45);
      k = (0.9 + 0.12 * smoothstep(0.0, 0.3, fract(p.y / 0.45))) * (0.95 + 0.1 * hash(vec2(floor(p.x / 0.3 + 0.5 * mod(row, 2.0)), row)));
    } else if (vPat.z < 2.5) {
      k = (0.9 + 0.16 * hash(vec2(floor(p.x / 0.22), floor(p.y / 1.7)))) * (0.96 + 0.06 * fract(p.y / 2.3));
    } else if (vPat.z < 3.5) {
      float row = floor(p.y / 0.35);
      k = (0.94 + 0.08 * smoothstep(0.0, 0.3, fract(p.y / 0.35))) * (0.93 + 0.12 * hash(vec2(floor(p.x / 0.42 + 0.5 * mod(row, 2.0)), row)));
    } else if (vPat.z < 4.5) {
      k = 0.88 + 0.2 * hash(vec2(floor(p.x / 0.24), floor(p.y / 0.6)));
    } else {
      k = 0.84 + 0.3 * hash(floor(p / 0.7));
    }
    // (from afar, where a course is under a pixel, the pattern goes: it would only flicker)
    rgb *= mix(1.0, k, clamp(1.0 - fwidth(p.y) / 0.25, 0.0, 1.0));
  }
  fragColor = vec4(rgb * a, a);
}
`;

let program: GlProgram | null = null;

/** A building is drawn once a metre is this wide on the screen, px, and in full from twice that: from farther off a house is under a few pixels. A plot is far larger (a strip of the fields is 200 m long): drawn from much farther off. */
const SHOWN_FROM_PX_PER_M = 0.18;
const PLOTS_FROM_PX_PER_M = 0.035;
/** From afar, where the roofs are gone, the buildings are drawn as their mass (see massMeshes): from where a metre is this wide on the screen, px (a town of half a kilometre is then some six pixels across). */
const MASS_FROM_PX_PER_M = 0.012;

/**
 * One of the layer's meshes: triangles with a colour to a corner, made again whole when what it
 * shows changes. It is drawn only while it has triangles and is not held back (see `show`): a
 * mesh is a call to the graphics card of its own, on the screen or not, and a map has thousands.
 */
export class Part {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly uniforms = new UniformGroup({ uAlpha: { value: 1, type: 'f32' } });
  /** Where its triangles lie, cells of the world (null: it has none). */
  box: Box | null = null;
  private shown = true;

  constructor() {
    program ??= GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'buildings' });
    this.mesh = new Mesh({ geometry: Part.geometry({ pos: [], col: [], idx: [] }), shader: new Shader({ glProgram: program, resources: { part: this.uniforms } }) });
    this.mesh.visible = false;
    // (a mesh destroyed leaves its geometry and the geometry's buffers to the renderer, which lets
    // them go only after a minute unused: they go with the mesh, at once)
    this.mesh.once('destroyed', () => this.mesh.geometry.destroy(true));
  }

  private static geometry(m: ColourMesh): Geometry {
    return new Geometry({
      attributes: {
        aPosition: { buffer: new Float32Array(m.pos), format: 'float32x2' },
        aColor: { buffer: new Float32Array(m.col), format: 'float32x4' },
        // (a mesh with no pattern of its own: none at every corner)
        aPattern: { buffer: m.pat?.length ? new Float32Array(m.pat) : new Float32Array((m.pos.length / 2) * 3), format: 'float32x3' },
        aExt: { buffer: m.ext?.length ? new Float32Array(m.ext) : new Float32Array((m.pos.length / 2) * 3), format: 'float32x3' },
      },
      indexBuffer: new Uint32Array(m.idx),
    });
  }

  set(m: ColourMesh | null) {
    const old = this.mesh.geometry;
    this.mesh.geometry = Part.geometry(m ?? { pos: [], col: [], idx: [] });
    // (with its buffers: a geometry destroyed without them leaves them held for a minute more,
    // and a city's roofs are megabytes each time they are made again)
    old.destroy(true);
    this.box = m && m.idx.length > 0 ? boxOf(m.pos) : null;
    this.mesh.visible = !!this.box && this.shown;
  }

  /** Whether it is drawn where it has anything to draw: not while it is off the screen. */
  show(on: boolean) {
    this.shown = on;
    const visible = on && !!this.box;
    // (set only when it changes: every change has the renderer go over the layer's meshes anew)
    if (this.mesh.visible !== visible) this.mesh.visible = visible;
  }

  alpha(a: number) {
    this.uniforms.uniforms.uAlpha = a;
  }
}

/** The sheets a place is drawn in: its plots, its buildings' mass from afar, their roofs with their shadows close up. */
type Sheet = 'plots' | 'mass' | 'roofs';
const SHEETS: readonly Sheet[] = ['plots', 'mass', 'roofs'];

/** A place's sheet is made while the place lies within this share of the view's size about it: a little ahead of the view as it moves. */
const MAKE_AHEAD = 0.5;
/** A sheet of a place not wanted near the view for this long, ms, is let go of. */
const LET_GO_MS = 15_000;
/** How long a frame spends making the sheets newly wanted, ms; the rest follow in the frames after (a picture drawn to be kept makes all it shows at once). */
const MAKE_MS = 10;

/**
 * What is drawn of a place: its plots, its buildings' mass, and their roofs and shadows piece by
 * piece (see buildingPieces.ts). Each sheet of it is made when it is first to be drawn near the
 * view, and let go of when it has not been for a while: a map of 700 places held the meshes of
 * them all, some 140 MB on the page and as much on the graphics card, for the few on the screen.
 */
interface Group {
  content: unknown;
  /** Where the place lies, cells of the world. */
  area: Box;
  /** Its buildings and its plots as they are drawn. */
  buildings: Record<string, Building>;
  plotsOf: Record<string, Plot>;
  grid: PieceGrid;
  /** Where all that is drawn of it lies, cells of the world: its place, and what is made of it; and whether any of it was on the screen at the last frame. */
  box: Box;
  near: boolean;
  /** When each sheet made was last wanted (performance.now()); a sheet absent is not made. */
  made: Partial<Record<Sheet, number>>;
  plots: Part;
  mass: Part;
  pieces: Map<number, { roofs: Part; shadows: Part }>;
}

/** Where a place lies, cells of the world. */
const areaBox = (a: DetailArea): Box => ({ x0: a.x, y0: a.y, x1: a.x + a.w, y1: a.y + a.h });

/** Where all that is drawn of a place lies: the rectangle that holds the place, its plots, its buildings' mass and every piece of them. */
function bounds(group: Group): Box {
  let out: Box = group.area;
  const add = (b: Box | null) => {
    if (b) out = { x0: Math.min(out.x0, b.x0), y0: Math.min(out.y0, b.y0), x1: Math.max(out.x1, b.x1), y1: Math.max(out.y1, b.y1) };
  };
  add(group.plots.box);
  add(group.mass.box);
  for (const piece of group.pieces.values()) {
    add(piece.roofs.box);
    add(piece.shadows.box);
  }
  return out;
}

/** Whether a record holds nothing. */
function none(record: object): boolean {
  for (const _ in record) return false;
  return true;
}

/**
 * The buildings of the map's places, from above or standing: roofs with their slopes lit and shaded
 * and its shadow on the ground, all the shadows under all the roofs. Over them, the mark of the
 * building picked and the ghost of one about to be placed. Buildings are things of a close view:
 * from afar the layer fades out.
 */
export class BuildingLayer implements WorldLayer {
  readonly container = new Container();
  /** What is drawn of each place, by the place. A place is drawn again when its own content changes, and of its buildings only the pieces a change touched; the rest stay as they are drawn (a map of ten thousand buildings would else be made again whole for one house moved). */
  private groups = new Map<string, Group>();
  /** All the places' plots under all their buildings' mass, under all the shadows, under all the roofs. */
  private under = { plots: new Container(), mass: new Container(), shadows: new Container(), roofs: new Container() };
  private alphas = { plots: 1, mass: 0, shadows: 1, roofs: 1 };
  private rise = 0;
  private festive = false;
  private ink = '';
  private standing: StandingBuildings;
  private raisedDraft: StandingBuildings;
  private draftGroups = new Map<string, Pick<Group, 'box' | 'buildings'>>();
  private ghost = new Part();
  private ghostShadow = new Part();
  private mark = new Part();
  private shown: Record<string, DetailArea> | null = null;
  private picked: Building[] = [];
  private draft: { list: Building[]; ok: boolean } | null = null;
  private planDraft: Building | null = null;
  private markZoom = 0;
  private scale: (y: number) => Scale;
  private redraw: () => void;

  constructor(scale: (y: number) => Scale, redraw: () => void) {
    this.scale = scale;
    this.redraw = redraw;
    this.standing = new StandingBuildings(scale);
    this.raisedDraft = new StandingBuildings(scale);
    this.container.addChild(this.under.plots, this.under.mass, this.under.shadows, this.ghostShadow.mesh, this.under.roofs,
      this.standing.container, this.ghost.mesh, this.raisedDraft.container, this.mark.mesh);
  }

  setRise(rise: number) {
    if (rise === this.rise) return;
    this.rise = rise;
    this.redraw();
  }

  /** Whether the walls, the towers and the gates are drawn in their holiday dress: all of them, while the New Year's lights are up. */
  setFestive(on: boolean) {
    if (on === this.festive) return;
    const made = [...this.groups.values()].filter((g) => g.made.roofs !== undefined).map((group) => ({ group, was: this.seen(group.buildings) }));
    this.festive = on;
    for (const { group, was } of made) {
      const now = this.seen(group.buildings);
      this.makePieces(group, now, changedPieces(group.grid, was, now));
      group.box = bounds(group);
      group.near = true;
    }
    this.standing.setFestive(on);
    this.redraw();
  }

  /** A place's buildings as they are drawn. */
  private seen(buildings: Record<string, Building>) {
    return this.festive ? festivePlace(buildings, this.scale) : buildings;
  }

  setInk(ink: string) {
    if (ink === this.ink) return;
    this.ink = ink;
    this.redraw();
  }

  pickStanding(x: number, y: number) {
    return this.rise ? this.standing.pick(x, y) : null;
  }

  /** The places' buildings changed: each place whose content is another is drawn again (what is made of it), the rest are left. */
  sync(areas: Record<string, DetailArea>) {
    const was = this.shown;
    this.shown = areas;
    let changed = false;
    for (const id of new Set([...Object.keys(was ?? {}), ...Object.keys(areas)])) {
      const a = areas[id];
      const had = this.groups.get(id);
      if (had && had.content === a?.content) continue;
      const buildings = buildingsOf(a);
      const plots = plotsOf(a);
      if (none(buildings) && none(plots)) {
        if (!had) continue;
        this.drop(had);
        this.groups.delete(id);
        changed = true;
        continue;
      }
      let group = had;
      if (!group) {
        group = { content: null, area: areaBox(a), buildings: {}, plotsOf: {}, grid: { ox: a.x, oy: a.y, cells: PIECE_M / this.scale(a.y + a.h / 2).my }, box: areaBox(a), near: true, made: {}, plots: new Part(), mass: new Part(), pieces: new Map() };
        this.groups.set(id, group);
        this.under.plots.addChild(group.plots.mesh);
        this.under.mass.addChild(group.mass.mesh);
        group.plots.alpha(this.alphas.plots);
        group.mass.alpha(this.alphas.mass);
      }
      group.content = a.content;
      group.area = areaBox(a);
      if (plots !== group.plotsOf) {
        group.plotsOf = plots;
        if (group.made.plots !== undefined) group.plots.set(plotMeshes(Object.values(plots), this.scale));
      }
      const touched = changedPieces(group.grid, group.buildings, buildings);
      if (group.made.roofs !== undefined) {
        const seen = this.seen(buildings);
        this.makePieces(group, seen, this.festive ? changedPieces(group.grid, this.seen(group.buildings), seen) : touched);
      }
      if (touched.size && group.made.mass !== undefined) group.mass.set(massMeshes(Object.values(buildings), (b) => this.scale(b.y)));
      group.buildings = buildings;
      group.box = bounds(group);
      // (what was made now is held back or shown at the next frame, with the rest of the place)
      group.near = true;
      changed = true;
    }
    if (changed) {
      this.standing.invalidate();
      this.redraw();
    }
  }

  /** The roofs and shadows of these pieces of a place made again (made, or taken away where none stands any more). */
  private makePieces(group: Group, buildings: Record<string, Building>, keys: Set<number>) {
    for (const [key, list] of buildingsOfPieces(group.grid, buildings, keys)) {
      let piece = group.pieces.get(key);
      if (!list.length) {
        if (piece) {
          piece.roofs.mesh.destroy();
          piece.shadows.mesh.destroy();
          group.pieces.delete(key);
        }
        continue;
      }
      if (!piece) {
        piece = { roofs: new Part(), shadows: new Part() };
        group.pieces.set(key, piece);
        this.under.shadows.addChild(piece.shadows.mesh);
        this.under.roofs.addChild(piece.roofs.mesh);
        piece.shadows.alpha(this.alphas.shadows);
        piece.roofs.alpha(this.alphas.roofs);
      }
      const { roofs, shadows } = buildingMeshes(list, (b) => this.scale(b.y));
      piece.roofs.set(roofs);
      piece.shadows.set(shadows);
    }
  }

  /** A sheet of a place made, as it is now. */
  private make(group: Group, sheet: Sheet) {
    if (sheet === 'plots') group.plots.set(plotMeshes(Object.values(group.plotsOf), this.scale));
    else if (sheet === 'mass') group.mass.set(massMeshes(Object.values(group.buildings), (b) => this.scale(b.y)));
    else this.makePieces(group, this.seen(group.buildings), changedPieces(group.grid, {}, group.buildings));
    group.box = bounds(group);
    // (shown or held back at this frame, with the rest of the place)
    group.near = true;
  }

  /** A sheet of a place let go of. */
  private unmake(group: Group, sheet: Sheet) {
    if (sheet === 'plots') group.plots.set(null);
    else if (sheet === 'mass') group.mass.set(null);
    else {
      for (const piece of group.pieces.values()) {
        piece.roofs.mesh.destroy();
        piece.shadows.mesh.destroy();
      }
      group.pieces.clear();
    }
    delete group.made[sheet];
    group.box = bounds(group);
  }

  /** What is drawn of a place, taken away. */
  private drop(group: Group) {
    group.plots.mesh.destroy();
    group.mass.mesh.destroy();
    for (const piece of group.pieces.values()) {
      piece.roofs.mesh.destroy();
      piece.shadows.mesh.destroy();
    }
  }

  /** The buildings picked, each marked with a line about it. */
  setPicked(list: Building[]) {
    this.picked = list;
    this.markZoom = 0;
    this.redraw();
  }

  /** The outline of a plot about to be laid (null: none). */
  setPlanDraft(plan: Building | null) {
    if (plan === this.planDraft || (plan && this.planDraft && plan.x === this.planDraft.x && plan.y === this.planDraft.y && plan.w === this.planDraft.w && plan.d === this.planDraft.d && plan.rot === this.planDraft.rot)) return;
    this.planDraft = plan;
    this.markZoom = 0;
    this.redraw();
  }

  /** The ghosts of what is about to be placed: a building, or several at a stroke (a wall with its towers, a row along a road); null or none: nothing. `ok`: whether they may stand there. */
  setDraft(what: Building | Building[] | null, ok = true) {
    const list = !what ? [] : Array.isArray(what) ? what : [what];
    this.draft = list.length ? { list, ok } : null;
    this.raisedDraft.invalidate();
    this.draftGroups.clear();
    if (!list.length) {
      this.ghost.set(null);
      this.ghostShadow.set(null);
    } else {
      const { roofs, shadows } = buildingMeshes(list, (x) => this.scale(x.y));
      this.ghost.set(roofs);
      this.ghostShadow.set(shadows);
      if (this.ghost.box) this.draftGroups.set('', { box: this.ghost.box, buildings: Object.fromEntries(list.map((b, i) => [i, b])) });
    }
    this.markZoom = 0;
    this.redraw();
  }

  prepare(zoom: number, _zoomChanged: boolean, view: ViewRect) {
    // (how wide a metre is on the screen, at the middle of the view)
    const s = this.scale((view.y0 + view.y1) / 2);
    const pxPerM = zoom / s.my;
    const now = performance.now();
    let k = Math.min(1, Math.max(0, (pxPerM - SHOWN_FROM_PX_PER_M) / SHOWN_FROM_PX_PER_M));
    // Once roofs replace the distant mass, use the standing buildings. A
    // first visit keeps the town's mass until the whole new sheet is ready.
    const raised = this.rise > 0 && k > 0;
    if (raised) {
      const ready = this.standing.prepare(this.groups, view, pxPerM, this.rise, this.ink, view.whole ? Infinity : now + MAKE_MS);
      if (!ready) {
        this.redraw();
        if (!this.standing.container.visible) k = 0;
      }
      this.standing.container.alpha = k;
      this.raisedDraft.prepare(this.draftGroups, view, pxPerM, this.rise, this.ink);
      this.raisedDraft.container.alpha = 0.75 * k;
    } else {
      this.standing.clear();
      this.raisedDraft.clear();
    }
    const far = Math.min(1, Math.max(0, (pxPerM - PLOTS_FROM_PX_PER_M) / PLOTS_FROM_PX_PER_M));
    // (the mass in place of the roofs from afar: it comes as they go)
    const seen = Math.min(1, Math.max(0, (pxPerM - MASS_FROM_PX_PER_M) / MASS_FROM_PX_PER_M));
    this.container.visible = seen > 0;
    const alphas = { plots: far, mass: seen * (1 - k) * 0.9, shadows: k, roofs: k };
    if (alphas.plots !== this.alphas.plots || alphas.mass !== this.alphas.mass || alphas.roofs !== this.alphas.roofs) {
      this.alphas = alphas;
      for (const g of this.groups.values()) {
        g.plots.alpha(alphas.plots);
        g.mass.alpha(alphas.mass);
        for (const piece of g.pieces.values()) {
          piece.shadows.alpha(alphas.shadows);
          piece.roofs.alpha(alphas.roofs);
        }
      }
    }
    // ---- only what shows is drawn. Of the four sheets (plots, mass, shadows, roofs), those that have
    // faded out at this zoom; of the places, those on the screen; of such a place's pieces, those on it
    // (a place may be 10 km across, and close up a few of its pieces are in view).
    this.under.plots.visible = alphas.plots > 0;
    this.under.mass.visible = alphas.mass > 0;
    this.under.shadows.visible = !raised && alphas.shadows > 0;
    this.under.roofs.visible = !raised && alphas.roofs > 0;
    // ---- what is made: of the places about the view, the sheets drawn at this zoom, a few milliseconds' worth a frame; a sheet not drawn near the view a while is let go of
    const wanted: Record<Sheet, boolean> = { plots: this.container.visible && alphas.plots > 0, mass: this.container.visible && alphas.mass > 0, roofs: this.under.roofs.visible };
    const ahead = Math.max(view.x1 - view.x0, view.y1 - view.y0) * MAKE_AHEAD;
    let more = false;
    for (const g of this.groups.values()) {
      const close = boxInView(g.box, view, ahead);
      for (const sheet of SHEETS) {
        const at = g.made[sheet];
        if (close && wanted[sheet]) {
          if (at === undefined) {
            if (!view.whole && (more || performance.now() - now > MAKE_MS)) {
              more = true;
              continue;
            }
            this.make(g, sheet);
          }
          g.made[sheet] = now;
        } else if (at !== undefined && now - at > LET_GO_MS) this.unmake(g, sheet);
      }
    }
    if (more) this.redraw();
    if (this.container.visible)
      for (const g of this.groups.values()) {
        const near = boxInView(g.box, view);
        if (!near && !g.near) continue;
        g.near = near;
        g.plots.show(near);
        g.mass.show(near);
        for (const piece of g.pieces.values()) {
          piece.shadows.show(near && boxInView(piece.shadows.box ?? g.box, view));
          piece.roofs.show(near && boxInView(piece.roofs.box ?? g.box, view));
        }
      }
    this.ghost.alpha(0.75 * k);
    this.ghostShadow.alpha(0.6 * k);
    this.ghost.show(!raised);
    this.ghostShadow.show(!raised);
    this.mark.alpha(1);
    // (the mark is a line of two pixels whatever the zoom: made again when the zoom changes)
    if (zoom !== this.markZoom) {
      this.markZoom = zoom;
      const width = 2 / zoom;
      const line: ColourMesh = { pos: [], col: [], idx: [] };
      const add = (m: ColourMesh) => {
        const base = line.pos.length / 2;
        line.pos.push(...m.pos);
        line.col.push(...m.col);
        for (const i of m.idx) line.idx.push(base + i);
      };
      for (const b of this.picked) add(outlineMesh(b, this.scale(b.y), width, 0.8, [1, 0.86, 0.35, 1]));
      for (const b of this.draft?.list ?? []) add(outlineMesh(b, this.scale(b.y), width, 0.5, this.draft!.ok ? [1, 1, 1, 0.9] : [0.95, 0.3, 0.25, 1]));
      if (this.planDraft) add(outlineMesh(this.planDraft, this.scale(this.planDraft.y), width, 0.5, [1, 1, 1, 0.9]));
      this.mark.set(line.idx.length ? line : null);
    }
  }

  destroy() {
    this.standing.clear();
    this.raisedDraft.clear();
    this.container.destroy({ children: true });
  }
}
