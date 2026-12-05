import { corners, eavesM, roofFaces, roofRiseM, toWorld, type Building, type RoofCover, type Scale } from '../model/buildings';

/*
 * Buildings as they are drawn from above: for each, the dark line of its eaves, the faces of its
 * roof lit and shaded by the way each faces the sun, and its shadow on the ground. All as plain
 * triangles with a colour to a corner, so that a town is one mesh.
 */

/** Triangles with a colour to each corner: positions in the world's cells (x, y), colours (r, g, b, a, not multiplied by a). */
export interface ColourMesh {
  pos: number[];
  col: number[];
  idx: number[];
}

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

/** What a roof is covered with: its colour in the light. */
const COVER: Record<RoofCover, [number, number, number]> = {
  tile: [0.68, 0.37, 0.27],
  thatch: [0.64, 0.55, 0.35],
  slate: [0.45, 0.48, 0.53],
};

/** A number in 0 … 1 told by a building's id: each has a tint of its own, the same every time. */
function tintOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 999;
}

function fan(mesh: ColourMesh, pts: [number, number][], rgba: [number, number, number, number]) {
  const base = mesh.pos.length / 2;
  for (const [x, y] of pts) {
    mesh.pos.push(x, y);
    mesh.col.push(rgba[0], rgba[1], rgba[2], rgba[3]);
  }
  for (let i = 1; i + 1 < pts.length; i++) mesh.idx.push(base, base + i, base + i + 1);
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
  const c = corners(b, s);
  return hull([...c, ...c.map(([x, y]): [number, number] => [x + dx, y + dy])]);
}

/** The roofs of buildings, and their shadows (drawn under all the roofs), as meshes. `scale`: metres to a cell where a building stands. */
export function buildingMeshes(buildings: Iterable<Building>, scale: (b: Building) => Scale): { roofs: ColourMesh; shadows: ColourMesh } {
  const roofs: ColourMesh = { pos: [], col: [], idx: [] };
  const shadows: ColourMesh = { pos: [], col: [], idx: [] };
  for (const b of buildings) {
    const s = scale(b);
    fan(shadows, shadowOf(b, s), [0, 0, 0, SHADOW_ALPHA]);
    const base = COVER[b.cover];
    const tint = 0.93 + 0.14 * tintOf(b.id);
    const rgb = (k: number): [number, number, number, number] => [Math.min(1, base[0] * tint * k), Math.min(1, base[1] * tint * k), Math.min(1, base[2] * tint * k), 1];
    // (the eaves: the plan and a little more, dark, under the roof's faces)
    const hw = b.w / 2 + EAVES_M;
    const hd = b.d / 2 + EAVES_M;
    fan(roofs, [toWorld(b, s, -hw, -hd), toWorld(b, s, hw, -hd), toWorld(b, s, hw, hd), toWorld(b, s, -hw, hd)], rgb(0.42));
    for (const f of roofFaces(b)) fan(roofs, f.points.map(([u, v]) => toWorld(b, s, u, v)), rgb(faceLight(f.normal, b.rot)));
    // (a flat roof has a parapet: its middle a little lower in tone)
    if (b.roof === 'flat') {
      const iw = Math.max(0.3, b.w / 2 - 0.6);
      const id = Math.max(0.3, b.d / 2 - 0.6);
      fan(roofs, [toWorld(b, s, -iw, -id), toWorld(b, s, iw, -id), toWorld(b, s, iw, id), toWorld(b, s, -iw, id)], rgb(faceLight([0, 0, 1], b.rot) * 0.9));
    }
  }
  return { roofs, shadows };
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
