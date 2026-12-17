/*
 * Plain triangles with a colour to a corner: what buildings, plots and fences seen from above are
 * made of.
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

/** A number in 0 … 1 told by a building's id: each has a tint of its own, the same every time. */
export function tintOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 999;
}

/** A convex figure of one colour added to a mesh. `pat`: what each corner is patterned with. */
export function fan(mesh: ColourMesh, pts: [number, number][], rgba: [number, number, number, number], pat?: [number, number, number][]) {
  const base = mesh.pos.length / 2;
  pts.forEach(([x, y], i) => {
    mesh.pos.push(x, y);
    mesh.col.push(rgba[0], rgba[1], rgba[2], rgba[3]);
    if (mesh.pat) mesh.pat.push(...(pat ? pat[i] : [0, 0, 0]));
  });
  for (let i = 1; i + 1 < pts.length; i++) mesh.idx.push(base, base + i, base + i + 1);
}
