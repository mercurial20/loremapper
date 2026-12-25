import { roofPanels, sweptRoof } from './regionalRoofs';
import { planOf, type Plot, type PlotUse } from '../model/plots';
import { COVER_TONES, ROOF_PITCH, corners, eavesM, isFence, isFenceGate, isWall, isWallJoint, onFigure, outline, partsOf, roofFaces, roofRiseM, toWorld, type Building, type RoofCover, type Scale } from '../model/buildings';
import { isDressed } from '../model/holidayDress';
import { fan, tintOf, type ColourMesh } from './colourMesh';
import { details, specialBuilding, type Material, type Point } from './buildingDetails';
import { fenceMesh } from './fenceGeometry';
import { holidayDressPlan } from './holidayDressPlan';

export type { ColourMesh } from './colourMesh';

/*
 * Buildings as they are drawn from above: for each, the dark line of its eaves, the faces of its
 * roof lit and shaded by the way each faces the sun, and its shadow on the ground. All as plain
 * triangles with a colour to a corner, so that a town is one mesh.
 */

/** Whence the sun shines: a unit vector towards it, east, south and up (from the north-west, as the map's relief is lit). */
const SUN: [number, number, number] = (() => {
  const v = [-1, -1, 1.3];
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
})();
/** Metres of shadow to a metre of height, and the way it falls (east, south): away from the sun. */
const SHADOW_PER_M = 1;
const SHADOW_DIR: [number, number] = [Math.SQRT1_2, Math.SQRT1_2];
/** How dark a shadow is. */
export const SHADOW_ALPHA = 0.3;
/** How far the eaves stand out past the walls, metres: the dark line about a roof. */
const EAVES_M = 0.35;
/** A dark line about a building's plan, beyond its eaves, metres: what tells one roof from the next in a row. */
const RIM_M = 0.4;

/** What a roof is covered with: its colours in the light, a tone to a variant (see COVER_TONES). */
export const COVER: Record<RoofCover, [number, number, number][]> = {
  tile: [[0.68, 0.37, 0.27], [0.74, 0.44, 0.28], [0.6, 0.33, 0.26], [0.55, 0.38, 0.3], [0.7, 0.5, 0.36], [0.52, 0.3, 0.24]],
  thatch: [[0.64, 0.55, 0.35], [0.58, 0.5, 0.34], [0.7, 0.62, 0.42], [0.5, 0.46, 0.36], [0.6, 0.52, 0.3], [0.46, 0.42, 0.32]],
  slate: [[0.45, 0.48, 0.53], [0.38, 0.41, 0.47], [0.5, 0.52, 0.52], [0.42, 0.46, 0.44], [0.34, 0.36, 0.4], [0.55, 0.56, 0.6]],
  shingle: [[0.52, 0.42, 0.32], [0.45, 0.38, 0.3], [0.6, 0.5, 0.38], [0.4, 0.35, 0.3], [0.55, 0.48, 0.4], [0.48, 0.4, 0.28]],
  turf: [[0.42, 0.5, 0.3], [0.46, 0.52, 0.28], [0.38, 0.46, 0.3], [0.5, 0.54, 0.34], [0.36, 0.44, 0.26], [0.44, 0.48, 0.36]],
  // (cloth: undyed linen in its shades, and a lord's colours: red, blue)
  canvas: [[0.86, 0.82, 0.7], [0.8, 0.76, 0.64], [0.9, 0.87, 0.78], [0.74, 0.7, 0.58], [0.72, 0.3, 0.26], [0.3, 0.4, 0.6]],
  // (beaten clay and mud brick: the colour of the ground it was dug from, sand to ochre to a reddish earth)
  clay: [[0.8, 0.68, 0.5], [0.74, 0.61, 0.44], [0.85, 0.74, 0.57], [0.7, 0.56, 0.42], [0.78, 0.6, 0.45], [0.66, 0.54, 0.4]],
  // (lime wash: white, a little warm or a little cool, here and there a wall left ochre or rose)
  plaster: [[0.95, 0.94, 0.9], [0.9, 0.89, 0.84], [0.97, 0.96, 0.94], [0.88, 0.9, 0.9], [0.92, 0.84, 0.74], [0.9, 0.8, 0.76]],
  // (glazed tile: turquoise, a deeper blue, the blue of a sea chapel's dome, green, and gilt)
  glaze: [[0.2, 0.66, 0.68], [0.16, 0.42, 0.66], [0.22, 0.44, 0.78], [0.2, 0.56, 0.42], [0.84, 0.68, 0.26], [0.3, 0.72, 0.74]],
  // (felt: white for a lord, grey and smoke-brown for the rest)
  felt: [[0.88, 0.86, 0.8], [0.78, 0.76, 0.7], [0.94, 0.93, 0.89], [0.68, 0.64, 0.57], [0.82, 0.78, 0.68], [0.6, 0.56, 0.5]],
};
/** The pattern each roofing is drawn with close up (see the fragment shader of BuildingLayer): courses of tile, streaks of thatch, and so on; cloth has none. */
export const PATTERN: Record<RoofCover, number> = { tile: 1, thatch: 2, slate: 3, shingle: 4, turf: 5, canvas: 0, clay: 0, plaster: 0, glaze: 0, felt: 0 };

/** Kept below zero so the shader can distinguish paving from roofing and plots. */
export const PAVING = { stone: -1, brick: -2 } as const;

function paving(whole: Building, part: Building) {
  if (part.roof !== 'flat') return 0;
  if (whole.kind === 'wall-brick') return PAVING.brick;
  if (whole.kind === 'wall' || whole.kind === 'wall-buttress') return PAVING.stone;
  if ((isWallJoint(whole) || whole.kind === 'castle') && part.cover === 'slate') return PAVING.stone;
  return 0;
}

/** The convex hull of points, round it. */
function hull(pts: [number, number][]): [number, number][] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of p.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** How light a face of a roof is: by the way it faces the sun (`normal`: along the ridge, across it, up; `rot`: the building's turn). */
export function faceLight(normal: [number, number, number], rot: number): number {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const nx = normal[0] * c - normal[1] * s;
  const ny = normal[0] * s + normal[1] * c;
  return 0.55 + 0.62 * Math.max(0, nx * SUN[0] + ny * SUN[1] + normal[2] * SUN[2]);
}

/** A building's shadow on level ground: its plan, and its plan moved off by its height, as one shape. */
export function shadowOf(b: Building, s: Scale): [number, number][] {
  const h = (eavesM(b) + roofRiseM(b) / 2) * SHADOW_PER_M;
  const dx = (SHADOW_DIR[0] * h) / s.mx;
  const dy = (SHADOW_DIR[1] * h) / s.my;
  const c = b.figure ? outline(b).map(([u, v]) => toWorld(b, s, u, v)) : corners(b, s);
  return hull([...c, ...c.map(([x, y]): [number, number] => [x + dx, y + dy])]);
}

/** A building that is not whole casts the shadow of what stands of it: its walls to the eaves where it is being built, a man's height of wall where it is a ruin. */
const RUIN_WALL_M = 1.8;
/** What a building being built is drawn in: new timber, new masonry, and the bare ground within; a ruin: weathered stone, and what has grown within. */
const NEW_TIMBER: [number, number, number] = [0.84, 0.72, 0.5];
const NEW_WALL: [number, number, number] = [0.76, 0.7, 0.6];
const BARE_FLOOR: [number, number, number] = [0.43, 0.38, 0.32];
const OLD_STONE: [number, number, number] = [0.6, 0.58, 0.54];
const OVERGROWN: [number, number, number] = [0.46, 0.49, 0.35];

/**
 * A part of a building that is not whole, from above. Being built: its walls stand to the eaves, pale and new, the
 * ground within bare; the joists and rafters lie across it, timber by timber, with the ridge beam along them, nothing
 * laid on them yet; along one side a scaffold on its poles. A ruin: its walls stand in lengths, broken off where they
 * fell, weeds within and a few stones of them lying there, a charred beam or two.
 */
function unwhole(roofs: ColourMesh, shadows: ColourMesh, whole: Building, b: Building, s: Scale, tint: number) {
  const at = (u: number, v: number) => toWorld(b, s, ...onFigure(b, u, v));
  const tone = (c: [number, number, number], k = 1): [number, number, number, number] => [Math.min(1, c[0] * tint * k), Math.min(1, c[1] * tint * k), Math.min(1, c[2] * tint * k), 1];
  const box = (u0: number, v0: number, u1: number, v1: number, rgba: [number, number, number, number]) => fan(roofs, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], rgba);
  const lit = faceLight([0, 0, 1], b.rot);
  const hw = b.w / 2;
  const hd = b.d / 2;
  // (its shadow: of its walls, not of a roof)
  const h = (whole.state === 'ruin' ? RUIN_WALL_M : eavesM(b)) * SHADOW_PER_M;
  const c = b.figure ? outline(b).map(([u, v]) => toWorld(b, s, u, v)) : corners(b, s);
  fan(shadows, hull([...c, ...c.map(([x, y]): [number, number] => [x + (SHADOW_DIR[0] * h) / s.mx, y + (SHADOW_DIR[1] * h) / s.my])]), [0, 0, 0, SHADOW_ALPHA * (whole.state === 'ruin' ? 0.7 : 1)]);
  const chance = (k: number) => tintOf(`${whole.id}/${b.w.toFixed(1)}/${k}`);
  if (whole.state === 'site') {
    const wall = Math.min(0.6, Math.min(hw, hd) * 0.3);
    fan(roofs, outline(b, RIM_M * 0.6).map(([u, v]) => toWorld(b, s, u, v)), tone(NEW_WALL, 0.3));
    fan(roofs, outline(b).map(([u, v]) => toWorld(b, s, u, v)), tone(NEW_WALL, lit));
    fan(roofs, outline(b, -wall).map(([u, v]) => toWorld(b, s, u, v)), tone(BARE_FLOOR, 0.9));
    if (b.figure === 'round') return;
    // (the roof's timbers: one across every stride and a half, the ridge along them; none where the frame is not yet raised, at one end)
    const raised = 0.55 + 0.45 * chance(1);
    const from = chance(2) < 0.5 ? -hw : hw - 2 * hw * raised;
    for (let u = from + 0.5; u <= from + 2 * hw * raised - 0.3; u += 1.5) box(u - 0.14, -hd, u + 0.14, hd, tone(NEW_TIMBER, lit));
    box(from, -0.17, from + 2 * hw * raised, 0.17, tone(NEW_TIMBER, lit * 1.06));
    // (the scaffold: planks on poles along the side away from the street as likely as not)
    const side = chance(3) < 0.5 ? 1 : -1;
    const v0 = side * (hd + 0.5);
    const v1 = side * (hd + 1.5);
    box(-hw - 0.4, Math.min(v0, v1), hw + 0.4, Math.max(v0, v1), tone(NEW_TIMBER, 0.38));
    box(-hw - 0.3, Math.min(v0, v1) + 0.12, hw + 0.3, Math.max(v0, v1) - 0.12, tone(NEW_TIMBER, lit * 0.86));
    for (let u = -hw - 0.2; u <= hw + 0.21; u += Math.max(1.6, (2 * hw + 0.4) / Math.max(1, Math.round((2 * hw + 0.4) / 2.6)))) box(u - 0.2, side * (hd + 1.45) - 0.2, u + 0.2, side * (hd + 1.45) + 0.2, tone(NEW_TIMBER, 0.5));
    return;
  }
  // ---- a ruin
  fan(roofs, outline(b, 0.3).map(([u, v]) => toWorld(b, s, u, v)), tone(OVERGROWN, 0.82));
  fan(roofs, outline(b, -0.5).map(([u, v]) => toWorld(b, s, u, v)), tone(OVERGROWN, 1));
  if (b.figure === 'round') {
    // (a round one: its wall in sides, some fallen)
    const ring = outline(b);
    for (let k = 0; k < ring.length; k++) {
      if (chance(10 + k) < 0.38) continue;
      const p = ring[k];
      const q = ring[(k + 1) % ring.length];
      fan(roofs, [toWorld(b, s, ...p), toWorld(b, s, ...q), toWorld(b, s, q[0] * 0.8, q[1] * 0.8), toWorld(b, s, p[0] * 0.8, p[1] * 0.8)], tone(OLD_STONE, lit));
    }
    return;
  }
  const thick = Math.min(0.8, Math.min(hw, hd) * 0.35);
  // (each side in lengths, some standing: a dark line under each and the stone on it)
  const length = (u0: number, v0: number, u1: number, v1: number) => {
    box(Math.min(u0, u1) - 0.18, Math.min(v0, v1) - 0.18, Math.max(u0, u1) + 0.18, Math.max(v0, v1) + 0.18, tone(OLD_STONE, 0.32));
    box(Math.min(u0, u1), Math.min(v0, v1), Math.max(u0, u1), Math.max(v0, v1), tone(OLD_STONE, lit * (0.9 + 0.2 * chance(u0 * 7 + v0 * 13))));
  };
  let k = 0;
  for (const [long, fixed, sign] of [[hw, hd, -1], [hw, hd, 1], [hd, hw, -1], [hd, hw, 1]] as const) {
    const along = k < 2;
    const parts = Math.max(2, Math.round((2 * long) / 3.2));
    for (let i = 0; i < parts; i++, k += 7) {
      // (the corners stand longest; a length in the middle of a side has fallen as often as not)
      const corner = i === 0 || i === parts - 1;
      if (chance(20 + k + i) < (corner ? 0.22 : 0.55)) continue;
      const a0 = -long + (2 * long * i) / parts + (corner ? 0 : 0.5 * chance(40 + k + i));
      const a1 = -long + (2 * long * (i + 1)) / parts - (corner ? 0 : 0.5 * chance(60 + k + i));
      const f0 = sign * fixed;
      const f1 = sign * (fixed - thick);
      if (along) length(a0, f0, a1, f1);
      else length(f0, a0, f1, a1);
    }
    k++;
  }
  // (stones of it lying within, and a charred beam fallen across)
  for (let i = 0; i < 3 + Math.round(4 * chance(80)); i++) {
    const u = (chance(90 + i) * 2 - 1) * (hw - thick - 0.6);
    const v = (chance(110 + i) * 2 - 1) * (hd - thick - 0.6);
    const r = 0.25 + 0.3 * chance(130 + i);
    box(u - r, v - r * 0.8, u + r, v + r * 0.8, tone(OLD_STONE, lit * 0.86));
  }
  if (chance(150) < 0.6 && hw > 2.5) {
    const v = (chance(151) - 0.5) * hd;
    const lean = (chance(152) - 0.5) * hd * 0.8;
    fan(roofs, [at(-hw * 0.6, v - 0.16), at(hw * 0.5, v + lean - 0.16), at(hw * 0.5, v + lean + 0.16), at(-hw * 0.6, v + 0.16)], [0.2, 0.17, 0.15, 1]);
  }
}

function fittings(mesh: ColourMesh, b: Building, s: Scale, tint: number) {
  const at = ([x, y]: Point) => toWorld(b, s, x * b.w, y * b.d);
  const colour = (mat: Material, k: number): [number, number, number, number] => {
    const c = mat === 'ink' ? [0.2, 0.15, 0.11] : mat === 'stone' ? [0.74, 0.69, 0.6] : mat === 'water' ? [0.32, 0.65, 0.74] : mat === 'light' ? [1, 0.95, 0.75] : COVER[mat][(b.tone ?? 0) % COVER_TONES];
    return [Math.min(1, c[0] * tint * k), Math.min(1, c[1] * tint * k), Math.min(1, c[2] * tint * k), 1];
  };
  details(b, {
    plan: true,
    face: (pts, mat, light = 1, finish) => {
      const pat = finish === 'paving' ? pts.map(([x, y]): [number, number, number] => [x * b.w, y * b.d, PAVING.stone]) : undefined;
      fan(mesh, pts.map(at), colour(mat, light), pat);
    },
    beam: (a, c, width, mat) => {
      const x = (c[0] - a[0]) * b.w;
      const y = (c[1] - a[1]) * b.d;
      const length = Math.hypot(x, y);
      if (length < 1e-6) return;
      const dx = (-y * width) / (2 * length * b.w);
      const dy = (x * width) / (2 * length * b.d);
      const edge = (p: Point, side: number) => at([p[0] + side * dx, p[1] + side * dy, 0]);
      fan(mesh, [edge(a, 1), edge(c, 1), edge(c, -1), edge(a, -1)], colour(mat, 1));
    },
  });
}

/** The roofs of buildings, and their shadows (drawn under all the roofs), as meshes. `scale`: metres to a cell where a building stands. */
export function buildingMeshes(buildings: Iterable<Building>, scale: (b: Building) => Scale): { roofs: ColourMesh; shadows: ColourMesh } {
  const roofs: ColourMesh = { pos: [], col: [], idx: [], pat: [] };
  const shadows: ColourMesh = { pos: [], col: [], idx: [] };
  const list = [...buildings];
  // (the fences first: where one comes to a house it goes in under the eaves)
  // (a gate after them, for its posts stand over the ends of the fence it is in)
  for (const gates of [false, true]) for (const b of list) if (isFence(b) && isFenceGate(b) === gates) fenceMesh(roofs, shadows, b, scale(b), shadowOf(b, scale(b)));
  for (const whole of list) {
    if (isFence(whole)) continue;
    const s = scale(whole);
    const tint = 0.95 + 0.1 * tintOf(whole.id);
    if (specialBuilding(whole)) {
      for (const p of partsOf(whole, s)) fan(shadows, shadowOf(p, s), [0, 0, 0, SHADOW_ALPHA]);
      fittings(roofs, whole, s, tint);
      if (isDressed(whole)) holidayDressPlan(roofs, whole, partsOf(whole, s), s);
      continue;
    }
    // (a building of several parts: the lower parts first, so a tower stands over a nave)
    for (const b of partsOf(whole, s).sort((a, c) => a.storeys - c.storeys)) {
      // (a part may be roofed with something of its own: a dome of glazed tile over a hall of clay)
      const base = COVER[b.cover][(b.tone ?? 0) % COVER_TONES];
      const rgb = (k: number): [number, number, number, number] => [Math.min(1, base[0] * tint * k), Math.min(1, base[1] * tint * k), Math.min(1, base[2] * tint * k), 1];
      const walk = paving(whole, b);
      const pattern = walk || PATTERN[b.cover];
      const paved = ([u, v]: [number, number]): [number, number, number] => [u, v, walk];
      // (one being built, or a ruin: its walls and what is within them, no roof)
      if (whole.state) {
        unwhole(roofs, shadows, whole, b, s, tint);
        continue;
      }
      fan(shadows, shadowOf(b, s), [0, 0, 0, SHADOW_ALPHA]);
      // (a dark line about the plan, then the eaves: the plan and a little more, darker than the roof, under its faces)
      const at = (u: number, v: number) => toWorld(b, s, ...onFigure(b, u, v));
      fan(roofs, outline(b, EAVES_M + RIM_M).map(([u, v]) => toWorld(b, s, u, v)), rgb(0.24));
      fan(roofs, outline(b, EAVES_M).map(([u, v]) => toWorld(b, s, u, v)), rgb(0.42));
      if (b.figure === 'round') {
        // (a round plan: a cone, each of its sides lit by the way it faces; or a flat top with its parapet)
        const ring = outline(b);
        if (b.roof === 'dome') {
          // (a dome: steep at its foot and nearly level at its crown, in three bands, each lit by the way it faces)
          const bands: [number, number, number][] = [[1, 0.72, 1.9], [0.72, 0.4, 0.85], [0.4, 0, 0.3]];
          for (const [outer, inner, pitch] of bands)
            for (let k = 0; k < ring.length; k++) {
              const p = ring[k];
              const q = ring[(k + 1) % ring.length];
              const mid = ((k + 0.5) / ring.length) * 2 * Math.PI;
              const len = Math.hypot(1, pitch);
              const light = rgb(faceLight([(Math.cos(mid) * pitch) / len, (Math.sin(mid) * pitch) / len, 1 / len], b.rot));
              fan(roofs, [toWorld(b, s, p[0] * outer, p[1] * outer), toWorld(b, s, q[0] * outer, q[1] * outer), toWorld(b, s, q[0] * inner, q[1] * inner), toWorld(b, s, p[0] * inner, p[1] * inner)], light);
            }
          continue;
        }
        const pitch = b.roof === 'flat' ? 0 : ROOF_PITCH;
        for (let k = 0; k < ring.length; k++) {
          const p = ring[k];
          const q = ring[(k + 1) % ring.length];
          const mid = ((k + 0.5) / ring.length) * 2 * Math.PI;
          const len = Math.hypot(1, pitch);
          const normal: [number, number, number] = [(Math.cos(mid) * pitch) / len, (Math.sin(mid) * pitch) / len, 1 / len];
          const r = Math.min(b.w, b.d) / 2;
          fan(roofs, [toWorld(b, s, 0, 0), toWorld(b, s, ...p), toWorld(b, s, ...q)], rgb(faceLight(normal, b.rot)), walk ? [paved([0, 0]), paved(p), paved(q)] : [[(k + 0.5) * 0.9, 0, pattern], [k * 0.9, r, pattern], [(k + 1) * 0.9, r, pattern]]);
        }
        if (b.roof === 'flat') {
          const inner = ring.map(([u, v]): [number, number] => [u * 0.78, v * 0.78]);
          fan(roofs, inner.map(([u, v]) => toWorld(b, s, u, v)), rgb(faceLight([0, 0, 1], b.rot) * 0.9), walk ? inner.map(paved) : undefined);
        }
        continue;
      }
      if (sweptRoof(whole.kind, b.roof)) {
        for (const panel of roofPanels(whole.kind, b.w, b.d, b.rot, b.storeys)) {
          fan(roofs, panel.points.map(([u, v]) => at(u, v)), rgb(panel.trim ? 0.48 : panel.light),
            panel.points.map(([u, v]) => [u, v, pattern || PATTERN.slate]));
        }
        continue;
      }
      for (const f of roofFaces(b)) {
        // (the pattern runs along the eaves and down the slope: a face that slopes along the ridge has them the other way about)
        const end = Math.abs(f.normal[0]) > Math.abs(f.normal[1]);
        fan(roofs, f.points.map(([u, v]) => at(u, v)), rgb(faceLight(f.normal, b.rot)), f.points.map(([u, v]): [number, number, number] => (end ? [v, u, pattern] : [u, v, pattern])));
      }
      // (a flat roof has a parapet: its middle a little lower in tone)
      if (b.roof === 'flat') {
        const iw = Math.max(0.3, b.w / 2 - 0.6);
        const id = Math.max(0.3, b.d / 2 - 0.6);
        const inner: [number, number][] = [[-iw, -id], [iw, -id], [iw, id], [-iw, id]];
        fan(roofs, inner.map(([u, v]) => at(u, v)), rgb(faceLight([0, 0, 1], b.rot) * 0.9), walk ? inner.map(paved) : undefined);
      }
    }
    fittings(roofs, whole, s, tint);
    if (isDressed(whole)) holidayDressPlan(roofs, whole, partsOf(whole, s), s);
  }
  return { roofs, shadows };
}

/** How far about a building its mass is drawn from afar, metres: houses in a row run together into the street's line, a town into its shape. */
const MASS_PAD_M = 5;

/**
 * The buildings as they are seen from afar, where a roof is under a pixel: each its plan and a
 * little more in one flat tone of its roofing, a wall's in stone, so that a town is seen as its
 * shape with its wall about it and a village as a few marks, and one is told from the other by
 * its size before either is near enough for its roofs.
 */
export function massMeshes(buildings: Iterable<Building>, scale: (b: Building) => Scale): ColourMesh {
  const mesh: ColourMesh = { pos: [], col: [], idx: [] };
  for (const b of buildings) {
    // (a fence is too thin to be seen from there)
    if (isFence(b)) continue;
    const s = scale(b);
    const wall = isWall(b) || isWallJoint(b) || b.kind === 'castle';
    const base = COVER[b.cover][(b.tone ?? 0) % COVER_TONES];
    // (one being built is seen from afar as its new timber, a ruin as its grey stone, and a ruin as less than its plan)
    const rgba: [number, number, number, number] = wall ? [0.34, 0.33, 0.33, 1] : b.state === 'site' ? [0.66, 0.58, 0.44, 1] : b.state === 'ruin' ? [0.47, 0.47, 0.42, 1] : [base[0] * 0.62 + 0.14, base[1] * 0.62 + 0.11, base[2] * 0.62 + 0.09, 1];
    fan(mesh, outline({ ...b, figure: b.figure === 'skew' ? undefined : b.figure }, wall ? 2.5 : MASS_PAD_M).map(([u, v]) => toWorld(b, s, u, v)), rgba);
  }
  return mesh;
}

/** A line about a building's plan, `width` of the world's cells wide and `pad` metres off it: the mark of the building picked, or of one about to be placed. */
export function outlineMesh(b: Building, s: Scale, width: number, pad: number, rgba: [number, number, number, number]): ColourMesh {
  const mesh: ColourMesh = { pos: [], col: [], idx: [] };
  const hw = b.w / 2 + pad;
  const hd = b.d / 2 + pad;
  const ow = width * s.mx;
  const ring: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  const outer: [number, number][] = [[-hw - ow, -hd - ow], [hw + ow, -hd - ow], [hw + ow, hd + ow], [-hw - ow, hd + ow]];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    fan(mesh, [toWorld(b, s, ...ring[i]), toWorld(b, s, ...ring[j]), toWorld(b, s, ...outer[j]), toWorld(b, s, ...outer[i])], rgba);
  }
  return mesh;
}

/** What a plot is drawn with: its ground's colour, and its kind for the shader (see plotGround in BuildingLayer: a garden's beds, an orchard's trees, a pen's trodden earth, the green). */
const PLOT: Record<PlotUse, { rgb: [number, number, number]; pattern: number }> = {
  garden: { rgb: [0.41, 0.32, 0.235], pattern: 6 },
  orchard: { rgb: [0.5, 0.56, 0.32], pattern: 7 },
  pen: { rgb: [0.56, 0.48, 0.36], pattern: 8 },
  strip: { rgb: [0.71, 0.63, 0.33], pattern: 11 },
  green: { rgb: [0.5, 0.56, 0.32], pattern: 10 },
  woodyard: { rgb: [0.6, 0.5, 0.36], pattern: 17 },
  apiary: { rgb: [0.5, 0.56, 0.32], pattern: 18 },
  racks: { rgb: [0.56, 0.48, 0.36], pattern: 19 },
  paddock: { rgb: [0.55, 0.57, 0.35], pattern: 20 },
  jetty: { rgb: [0.56, 0.45, 0.31], pattern: 21 },
  square: { rgb: [0.62, 0.58, 0.5], pattern: 22 },
  yard: { rgb: [0.56, 0.48, 0.36], pattern: 23 },
  churchyard: { rgb: [0.5, 0.56, 0.32], pattern: 24 },
  cloister: { rgb: [0.45, 0.48, 0.3], pattern: 25 },
  pleasance: { rgb: [0.5, 0.58, 0.32], pattern: 26 },
  vineyard: { rgb: [0.42, 0.45, 0.27], pattern: 27 },
  fair: { rgb: [0.56, 0.52, 0.36], pattern: 28 },
  court: { rgb: [0.55, 0.52, 0.46], pattern: 29 },
};
/** The plots with a bound about them, and what it is: a fence of wattle about a house's own ground and where beasts or bees are kept; a low wall of stone about a churchyard and a cloister's garden; a clipped hedge about a great house's garden. */
const BOUNDS: Partial<Record<PlotUse, { m: number; rgba: [number, number, number, number] }>> = {
  garden: { m: 0.45, rgba: [0.3, 0.23, 0.16, 1] },
  orchard: { m: 0.45, rgba: [0.3, 0.23, 0.16, 1] },
  pen: { m: 0.45, rgba: [0.3, 0.23, 0.16, 1] },
  apiary: { m: 0.45, rgba: [0.3, 0.23, 0.16, 1] },
  paddock: { m: 0.45, rgba: [0.3, 0.23, 0.16, 1] },
  churchyard: { m: 0.7, rgba: [0.58, 0.56, 0.52, 1] },
  cloister: { m: 0.7, rgba: [0.58, 0.56, 0.52, 1] },
  pleasance: { m: 1, rgba: [0.2, 0.33, 0.16, 1] },
};
/** A strip of the common fields by what stands on it (see Plot.crop): ripe grain, ploughland, fallow, young corn, stubble, a hay meadow. */
const CROP: [number, number, number][] = [[0.71, 0.63, 0.33], [0.41, 0.32, 0.235], [0.5, 0.56, 0.32], [0.44, 0.56, 0.27], [0.74, 0.68, 0.46], [0.53, 0.6, 0.33]];

/** A number of a plot's own, 0 to 1, by its id: what its chances are drawn by (which bed bears what, how light its crop is). */
function chanceOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 4096) / 4096;
}

/** The plots of a place as a mesh: each one's ground, drawn by its kind, and a fence about a house's own. */
export function plotMeshes(plots: Iterable<Plot>, scale: (y: number) => Scale): ColourMesh {
  const mesh: ColourMesh = { pos: [], col: [], idx: [], pat: [], ext: [] };
  // (every corner of the mesh says how large its plot is and which it is: a fence's too, though it is not asked)
  const fill = () => {
    while (mesh.ext!.length < (mesh.pos.length / 2) * 3) mesh.ext!.push(0, 0, 0);
  };
  for (const p of plots) {
    const s = scale(p.y);
    const b = planOf(p);
    const hw = p.w / 2;
    const hd = p.d / 2;
    const chance = chanceOf(p.id);
    // (a strip's crop is a little lighter or darker than its neighbour's: no two were sown and grew alike)
    const tone = 0.94 + 0.12 * ((chance * 7) % 1);
    const crop = (p.crop ?? 0) % CROP.length;
    const look = p.use === 'strip' ? { rgb: CROP[crop].map((c) => c * tone) as [number, number, number], pattern: 11 + crop } : PLOT[p.use];
    // (the common fields and the green have no fence: a strip is bounded by the balk of grass between it and the next)
    const bound = BOUNDS[p.use];
    const FENCE_M = bound?.m ?? 0;
    const ring: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    fan(mesh, ring.map(([u, v]) => toWorld(b, s, u, v)), [...look.rgb, 1], ring.map(([u, v]): [number, number, number] => [u + hw, v + hd, look.pattern]));
    for (let i = 0; i < 4; i++) mesh.ext!.push(p.w, p.d, chance * 97);
    const inner: [number, number][] = [[-hw + FENCE_M, -hd + FENCE_M], [hw - FENCE_M, -hd + FENCE_M], [hw - FENCE_M, hd - FENCE_M], [-hw + FENCE_M, hd - FENCE_M]];
    for (let i = 0; bound && i < 4; i++) {
      const j = (i + 1) % 4;
      fan(mesh, [toWorld(b, s, ...ring[i]), toWorld(b, s, ...ring[j]), toWorld(b, s, ...inner[j]), toWorld(b, s, ...inner[i])], bound.rgba);
    }
    fill();
  }
  return mesh;
}
