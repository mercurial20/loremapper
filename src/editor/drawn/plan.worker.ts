import { biomeOf, SOFTNESS, worldBiome } from '../../model/drawn/biomes';
import { coverField, groundField, readField, type Lattice } from '../../model/drawn/fields';
import { wayOf } from '../../model/drawn/lines';
import { FLAT, roadsIn } from '../../model/drawn/places';
import type { DrawnDoc, DrawnLine, DrawnPlace, Pt } from '../../model/drawn/types';
import { planSettlement } from '../../model/planSettlement';
import { styleOf } from '../../model/styles';
import { drawnAny, drawnGround } from '../../model/territory';
import { planFields } from '../../model/village';
import { lineOf, type VillageEnv } from '../../model/villageStreets';

/*
 * Lays out a settlement on a drawn map. It is the planner of the world's maps, told that the
 * ground is level and a metre is a cell: where the shore runs, which biomes lie about and what
 * roads come by it reads from what was drawn. All that a world's map lets one choose (its size,
 * its people and faith, its fields, the ground drawn for it) is chosen here alike.
 */

export interface PlanAsk {
  id: number;
  doc: DrawnDoc;
  place: DrawnPlace;
}
/** Why there is no plan: no dry land, no room in the ground drawn, a mark of a town's part too far from it. */
export type PlanRefusal = 'water' | 'room' | 'ground' | 'centre' | 'harbour';
export interface PlanAnswer {
  id: number;
  plan: { place: DrawnPlace; streets: DrawnLine[] } | null;
  refused?: PlanRefusal;
  error?: string;
}

/** What lies within this of its middle tells what a settlement lives by, metres. */
const ABOUT_M = 800;
/** Houses keep so far off the open water's edge, metres: what high water covers (quays and boathouses stand there). */
const SHORE_M = 7;

function plan({ doc, place }: PlanAsk): Pick<PlanAnswer, 'plan' | 'refused'> {
  const step = Math.max(2, Math.min(8, Math.max(place.w, place.h) / 700));
  const g: Lattice = { x0: place.x - 60, y0: place.y - 60, step, nx: Math.ceil((place.w + 120) / step) + 1, ny: Math.ceil((place.h + 120) / step) + 1 };
  const ground = groundField(doc, g, { reach: 60, riverFrom: 2 });
  const cover = coverField(doc, g, (id) => SOFTNESS[biomeOf(doc, id)?.edge ?? 'soft']);
  const kinds = cover.ids.map((id) => worldBiome(biomeOf(doc, id)));
  const wetAt = (x: number, y: number) => readField(ground, g, x, y) < 0;
  const biomeAt = (x: number, y: number) => {
    let at = -1;
    let most = 0.4;
    cover.share.forEach((s, i) => {
      const v = readField(s, g, x, y);
      if (v > most) {
        most = v;
        at = i;
      }
    });
    return at < 0 ? 'grass' : kinds[at];
  };
  const within = (x: number, y: number) => x > place.x + 6 && y > place.y + 6 && x < place.x + place.w - 6 && y < place.y + place.h - 6 && x > 0 && y > 0 && x < doc.w && y < doc.h;

  // ---- its ground as it was drawn by hand, if it was
  const drawn = place.ground && drawnAny(place.ground) ? drawnGround(place.ground, FLAT, within, (x, y) => !wetAt(x, y)) : null;
  if (drawn && place.ground!.built.length && !drawn.parts.length) return { plan: null, refused: 'ground' };
  if (drawn?.away && place.what === 'town') return { plan: null, refused: drawn.away };

  // ---- its middle: where it was set, or the dry ground nearest there with dry ground about it
  const mid: Pt = (place.what === 'town' && place.ground?.centre) || drawn?.parts[0]?.heart || place.at || [place.x + place.w / 2, place.y + place.h / 2];
  const roomy = (x: number, y: number) => within(x, y) && !wetAt(x, y) && [0, 1, 2, 3, 4, 5].every((k) => !wetAt(x + Math.cos(k) * 30, y + Math.sin(k) * 30));
  let centre: Pt | null = drawn?.parts.length || roomy(...mid) ? mid : null;
  for (let r = 15, far = Math.max(place.w, place.h); !centre && r < far; r += 15)
    for (let k = 0, n = Math.ceil(r / 4); !centre && k < n; k++) {
      const a = (k / n) * 2 * Math.PI;
      const q: Pt = [mid[0] + Math.cos(a) * r, mid[1] + Math.sin(a) * r];
      if (roomy(...q)) centre = q;
    }
  if (!centre) return { plan: null, refused: 'water' };
  const [cx, cy] = centre;

  // ---- what lies about it, on a coarse lattice
  const land: Record<string, number> = {};
  let wet = 0;
  let dry = 0;
  let still = Infinity;
  for (let j = -20; j <= 20; j++)
    for (let i = -20; i <= 20; i++) {
      const x = cx + (i / 20) * ABOUT_M;
      const y = cy + (j / 20) * ABOUT_M;
      const d = Math.hypot(x - cx, y - cy);
      if (d > ABOUT_M || !within(x, y)) continue;
      if (wetAt(x, y)) {
        wet++;
        still = Math.min(still, d);
      } else {
        dry++;
        const b = biomeAt(x, y);
        land[b] = (land[b] ?? 0) + 1;
      }
    }
  for (const b in land) land[b] /= dry;
  const box = { x0: place.x, y0: place.y, x1: place.x + place.w, y1: place.y + place.h };
  let river = Infinity;
  for (const l of Object.values(doc.lines)) if (l.kind === 'river') for (const run of wayOf(l, box, 12) ?? []) for (const p of run.pts) river = Math.min(river, Math.hypot(p[0] - cx, p[1] - cy));
  const about: NonNullable<VillageEnv['about']> = { land, wet: wet / Math.max(1, wet + dry), riverM: river, stillM: still, slope: 0, reliefM: 0 };

  const others = Object.values(doc.places).filter((p) => p.id !== place.id && p.x < box.x1 + 1500 && p.x + p.w > box.x0 - 1500 && p.y < box.y1 + 1500 && p.y + p.h > box.y0 - 1500);
  const roads = roadsIn(doc, box, place.id);
  let n = 0;
  const env: VillageEnv = {
    centre,
    scale: FLAT,
    seed: `${place.id}-${place.seed}`,
    groundAt: () => 0,
    wetAt,
    floodAt: (x, y) => {
      const d = readField(ground, g, x, y);
      return d >= 0 && d < SHORE_M;
    },
    inPlace: drawn?.inPlace ?? within,
    roads,
    buildings: others.flatMap((p) => p.buildings),
    fields: others.flatMap((p) => p.plots.filter((q) => q.use === 'strip')),
    newId: () => `${place.id}.${n++}`,
    about,
    biomeAt,
    ...(place.form === 'auto' ? {} : { form: place.form }),
    ...(place.what === 'town' ? { size: place.size, ...(place.farms ? {} : { country: false }) } : {}),
    ...(place.walls === 'auto' ? {} : { walls: place.walls === 'yes' }),
    style: styleOf(about, place.culture === 'auto' ? undefined : place.culture, place.faith === 'auto' ? undefined : place.faith),
    drawn: drawn ?? undefined,
  };
  const made = planSettlement(place.what, env);
  if (!made) return { plan: null, refused: drawn ? 'room' : 'water' };
  const { strips } = planFields(env, made, [...roads, ...made.streets.map((s) => lineOf(s, FLAT))]);
  const paved = place.what === 'town' && env.style?.culture !== 'nomad';
  return {
    plan: {
      place: { ...place, at: centre, buildings: made.buildings, plots: [...strips, ...made.plots] },
      streets: made.streets.map((s, i) => ({ id: `${place.id}.s${i}`, kind: 'road', pts: s.points, width: s.widthM, wind: 0, place: place.id, main: s.main, ...(paved ? { paved } : {}) })),
    },
  };
}

self.onmessage = (e: MessageEvent<PlanAsk>) => {
  let answer: PlanAnswer = { id: e.data.id, plan: null };
  try {
    answer = { id: e.data.id, ...plan(e.data) };
  } catch (err) {
    answer.error = err instanceof Error ? (err.stack ?? err.message) : String(err);
  }
  (self as unknown as Worker).postMessage(answer);
};
