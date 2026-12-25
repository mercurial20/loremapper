import { eavesM, outline, toWorld, type Building, type Scale } from '../model/buildings';
import { dressOf, type Gnome } from '../model/holidayDress';
import { fan, type ColourMesh } from './colourMesh';

/*
 * The holiday dress of a wall, a tower or a gate on the plan (see model/holidayDress.ts): snow along
 * the edges of the roofs, the strings of lamps about them, and the gnomes at the posts from above, a
 * little larger than they are, or they would be lost among the roofs.
 */

type Rgba = [number, number, number, number];

const SNOW: Rgba = [0.95, 0.97, 1, 1];
const WIRE: Rgba = [0.12, 0.32, 0.18, 1];
const INK: Rgba = [0.2, 0.15, 0.11, 1];
const LAMPS: readonly Rgba[] = [[1, 0.8, 0.28, 1], [0.93, 0.24, 0.2, 1], [0.32, 0.62, 1, 1], [0.27, 0.8, 0.4, 1]];
/** How wide the snow lies in from a roof's edge, how thick a wire and how large a lamp is drawn, metres. */
const SNOW_M = 0.42;
const WIRE_M = 0.14;
const LAMP_M = 0.25;
/** A lamp this far under the eaves is under the roof as it is seen from above, metres. */
const UNDER_M = 1.3;
/** How much larger than he is a gnome is drawn. */
const GNOME_SCALE = 1.7;

/** What a gnome wears: his coat, his hat, the brim of it. */
const WEAR: Record<Gnome['kind'], { coat: Rgba; hat: Rgba; brim: Rgba }> = {
  guard: { coat: [0.18, 0.42, 0.25, 1], hat: [0.82, 0.16, 0.14, 1], brim: [0.97, 0.96, 0.93, 1] },
  lantern: { coat: [0.34, 0.41, 0.52, 1], hat: [0.82, 0.16, 0.14, 1], brim: [0.62, 0.1, 0.09, 1] },
  sleeper: { coat: [0.6, 0.25, 0.21, 1], hat: [0.27, 0.52, 0.37, 1], brim: [0.97, 0.96, 0.93, 1] },
};
const BEARD: Rgba = [0.96, 0.95, 0.92, 1];
const NOSE: Rgba = [0.92, 0.58, 0.47, 1];
const FLAME: Rgba = [1, 0.8, 0.36, 1];

/** Drawn over the building's roofs. `parts`: the building's own, in their order (see partsOf). */
export function holidayDressPlan(mesh: ColourMesh, whole: Building, parts: readonly Building[], s: Scale) {
  const gnomes: { part: Building; g: Gnome }[] = [];
  parts.forEach((part, index) => {
    const at = (u: number, v: number) => toWorld(part, s, u, v);
    const dress = dressOf(whole, parts, index);
    const eaves = eavesM(part);
    const rim = outline(part, part.roof === 'flat' ? 0 : 0.3);
    const inner = outline(part, (part.roof === 'flat' ? 0 : 0.3) - SNOW_M);
    rim.forEach((p, i) => {
      const j = (i + 1) % rim.length;
      fan(mesh, [at(...p), at(...rim[j]), at(...inner[j]), at(...inner[i])], SNOW);
    });
    for (const wire of dress.wires)
      for (let i = 0; i + 1 < wire.length; i++) {
        const [a, b] = [wire[i], wire[i + 1]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const du = (-(b[1] - a[1]) / len) * (WIRE_M / 2);
        const dv = ((b[0] - a[0]) / len) * (WIRE_M / 2);
        fan(mesh, [at(a[0] + du, a[1] + dv), at(b[0] + du, b[1] + dv), at(b[0] - du, b[1] - dv), at(a[0] - du, a[1] - dv)], WIRE);
      }
    for (const l of dress.lamps) if (l.at[2] > eaves - UNDER_M) round(mesh, at, l.at[0], l.at[1], LAMP_M, LAMP_M, LAMPS[l.hue], 6);
    for (const g of dress.gnomes) gnomes.push({ part, g });
  });
  for (const { part, g } of gnomes) gnome(mesh, part, s, g);
}

type At = (u: number, v: number) => [number, number];

function round(mesh: ColourMesh, at: At, u: number, v: number, ru: number, rv: number, col: Rgba, sides = 12) {
  fan(mesh, Array.from({ length: sides }, (_, i) => at(u + ru * Math.cos((i / sides) * 2 * Math.PI), v + rv * Math.sin((i / sides) * 2 * Math.PI))), col);
}

function gnome(mesh: ColourMesh, part: Building, s: Scale, g: Gnome) {
  const wear = WEAR[g.kind];
  const k = GNOME_SCALE;
  // (in his own measure: ahead of him is where v grows)
  const at: At = (u, v) => toWorld(part, s, g.at[0] + u * k * g.facing, g.at[1] + v * k * g.facing);
  const rod = (a: [number, number], b: [number, number], w: number, col: Rgba) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const du = (-(b[1] - a[1]) / len) * (w / 2);
    const dv = ((b[0] - a[0]) / len) * (w / 2);
    fan(mesh, [at(a[0] + du, a[1] + dv), at(b[0] + du, b[1] + dv), at(b[0] - du, b[1] - dv), at(a[0] - du, a[1] - dv)], col);
  };
  // (a thin dark line about him, as the buildings have)
  round(mesh, at, 0, 0, 0.62, 0.58, INK);
  round(mesh, at, 0, 0, 0.55, 0.51, wear.coat);
  round(mesh, at, 0, 0.36, 0.3, 0.26, BEARD, 10);
  round(mesh, at, 0, 0.5, 0.1, 0.1, NOSE, 8);
  if (g.kind === 'guard') {
    const side = 0.66 * g.hand * g.facing;
    rod([side, -0.1], [side, 0.85], 0.12, BEARD);
    rod([side, 0.55], [side, 1.05], 0.16, [0.62, 0.66, 0.72, 1]);
  } else {
    rod([0.62, 0.1], [0.62, 0.62], 0.1, [0.42, 0.3, 0.2, 1]);
    round(mesh, at, 0.62, 0.72, 0.2, 0.2, INK, 6);
    round(mesh, at, 0.62, 0.72, 0.13, 0.13, FLAME, 6);
  }
  round(mesh, at, 0, -0.06, 0.45, 0.42, wear.brim);
  round(mesh, at, 0, -0.06, 0.35, 0.33, wear.hat);
  // (the hat's tip hangs aside)
  fan(mesh, [at(-0.12, -0.32), at(0.02, 0.22), at(0.62, -0.3)], [wear.hat[0] * 1.1, wear.hat[1] * 1.1, wear.hat[2] * 1.1, 1]);
  round(mesh, at, 0.62, -0.3, 0.12, 0.12, wear.brim, 8);
}
