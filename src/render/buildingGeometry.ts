import { planOf, type Plot, type PlotUse } from '../model/plots';
import { COVER_TONES, ROOF_PITCH, corners, eavesM, onFigure, outline, partsOf, roofFaces, roofRiseM, toWorld, type Building, type RoofCover, type Scale } from '../model/buildings';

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
  /** To each corner, what the surface there is patterned with: metres along the eaves, metres down the slope, and the pattern (0: none; see PATTERN). */
  pat?: number[];
  /** To each corner of a plot's ground: the plot's sides, metres, and a number of its own. */
  ext?: number[];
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
/** A dark line about a building's plan, beyond its eaves, metres: what tells one roof from the next in a row. */
const RIM_M = 0.4;

/** What a roof is covered with: its colours in the light, a tone to a variant (see COVER_TONES). */
const COVER: Record<RoofCover, [number, number, number][]> = {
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

/** A number in 0 … 1 told by a building's id: each has a tint of its own, the same every time. */
function tintOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 999;
}

function fan(mesh: ColourMesh, pts: [number, number][], rgba: [number, number, number, number], pat?: [number, number, number][]) {
  const base = mesh.pos.length / 2;
  pts.forEach(([x, y], i) => {
    mesh.pos.push(x, y);
    mesh.col.push(rgba[0], rgba[1], rgba[2], rgba[3]);
    if (mesh.pat) mesh.pat.push(...(pat ? pat[i] : [0, 0, 0]));
  });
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
  const c = b.figure ? outline(b).map(([u, v]) => toWorld(b, s, u, v)) : corners(b, s);
  return hull([...c, ...c.map(([x, y]): [number, number] => [x + dx, y + dy])]);
}

/** The roofs of buildings, and their shadows (drawn under all the roofs), as meshes. `scale`: metres to a cell where a building stands. */
export function buildingMeshes(buildings: Iterable<Building>, scale: (b: Building) => Scale): { roofs: ColourMesh; shadows: ColourMesh } {
  const roofs: ColourMesh = { pos: [], col: [], idx: [], pat: [] };
  const shadows: ColourMesh = { pos: [], col: [], idx: [] };
  for (const whole of buildings) {
    const s = scale(whole);
    const tint = 0.95 + 0.1 * tintOf(whole.id);
    // (a building of several parts: the lower parts first, so a tower stands over a nave)
    for (const b of partsOf(whole, s).sort((a, c) => a.storeys - c.storeys)) {
      // (a part may be roofed with something of its own: a dome of glazed tile over a hall of clay)
      const base = COVER[b.cover][(b.tone ?? 0) % COVER_TONES];
      const rgb = (k: number): [number, number, number, number] => [Math.min(1, base[0] * tint * k), Math.min(1, base[1] * tint * k), Math.min(1, base[2] * tint * k), 1];
      const pattern = PATTERN[b.cover];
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
          fan(roofs, [toWorld(b, s, 0, 0), toWorld(b, s, ...p), toWorld(b, s, ...q)], rgb(faceLight(normal, b.rot)), [[(k + 0.5) * 0.9, 0, pattern], [k * 0.9, r, pattern], [(k + 1) * 0.9, r, pattern]]);
        }
        if (b.roof === 'flat') fan(roofs, ring.map(([u, v]) => toWorld(b, s, u * 0.78, v * 0.78)), rgb(faceLight([0, 0, 1], b.rot) * 0.9));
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
        fan(roofs, [at(-iw, -id), at(iw, -id), at(iw, id), at(-iw, id)], rgb(faceLight([0, 0, 1], b.rot) * 0.9));
      }
    }
  }
  return { roofs, shadows };
}

/** How far about a building its mass is drawn from afar, metres: houses in a row run together into the street's line, a town into its shape. */
const MASS_PAD_M = 5;
const WALL_KINDS: ReadonlySet<string> = new Set(['wall', 'tower', 'roundtower', 'gatehouse', 'castle']);

/**
 * The buildings as they are seen from afar, where a roof is under a pixel: each its plan and a
 * little more in one flat tone of its roofing, a wall's in stone, so that a town is seen as its
 * shape with its wall about it and a village as a few marks, and one is told from the other by
 * its size before either is near enough for its roofs.
 */
export function massMeshes(buildings: Iterable<Building>, scale: (b: Building) => Scale): ColourMesh {
  const mesh: ColourMesh = { pos: [], col: [], idx: [] };
  for (const b of buildings) {
    const s = scale(b);
    const wall = WALL_KINDS.has(b.kind ?? '');
    const base = COVER[b.cover][(b.tone ?? 0) % COVER_TONES];
    const rgba: [number, number, number, number] = wall ? [0.34, 0.33, 0.33, 1] : [base[0] * 0.62 + 0.14, base[1] * 0.62 + 0.11, base[2] * 0.62 + 0.09, 1];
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
};
/** The plots with a fence about them: a house's own ground, and where beasts or bees are kept. */
const FENCED: ReadonlySet<PlotUse> = new Set(['garden', 'orchard', 'pen', 'apiary', 'paddock']);
/** A strip of the common fields by what stands on it (see Plot.crop): ripe grain, ploughland, fallow, young corn, stubble, a hay meadow. */
const CROP: [number, number, number][] = [[0.71, 0.63, 0.33], [0.41, 0.32, 0.235], [0.5, 0.56, 0.32], [0.44, 0.56, 0.27], [0.74, 0.68, 0.46], [0.53, 0.6, 0.33]];
/** A fence's breadth, metres, and its colour. */
const FENCE_M = 0.45;
const FENCE: [number, number, number, number] = [0.3, 0.23, 0.16, 1];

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
    const fenced = FENCED.has(p.use);
    const ring: [number, number][] = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    fan(mesh, ring.map(([u, v]) => toWorld(b, s, u, v)), [...look.rgb, 1], ring.map(([u, v]): [number, number, number] => [u + hw, v + hd, look.pattern]));
    for (let i = 0; i < 4; i++) mesh.ext!.push(p.w, p.d, chance * 97);
    const inner: [number, number][] = [[-hw + FENCE_M, -hd + FENCE_M], [hw - FENCE_M, -hd + FENCE_M], [hw - FENCE_M, hd - FENCE_M], [-hw + FENCE_M, hd - FENCE_M]];
    for (let i = 0; fenced && i < 4; i++) {
      const j = (i + 1) % 4;
      fan(mesh, [toWorld(b, s, ...ring[i]), toWorld(b, s, ...ring[j]), toWorld(b, s, ...inner[j]), toWorld(b, s, ...inner[i])], FENCE);
    }
    fill();
  }
  return mesh;
}
