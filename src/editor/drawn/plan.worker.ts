import { biomeOf, SOFTNESS, worldBiome } from '../../model/drawn/biomes';
import { coverField, groundField, readField, type Lattice } from '../../model/drawn/fields';
import { wayOf } from '../../model/drawn/lines';
import type { DrawnDoc, DrawnPlace, Pt } from '../../model/drawn/types';
import type { Building } from '../../model/buildings';
import { planSettlement } from '../../model/planSettlement';
import { FAITH_OF } from '../../model/styles';
import { planFields } from '../../model/village';
import type { VillageEnv } from '../../model/villageStreets';

/*
 * Lays out a settlement on a drawn map. It is the planner of the world's maps, told that the
 * ground is level and a metre is a cell: where the shore runs, which biomes lie about and what
 * roads come by it reads from what was drawn.
 */

export interface PlanAsk {
  id: number;
  doc: DrawnDoc;
  place: DrawnPlace;
}
export interface PlanAnswer {
  id: number;
  plan: Pick<DrawnPlace, 'buildings' | 'plots' | 'streets'> | null;
  error?: string;
}

function plan({ doc, place }: PlanAsk): PlanAnswer['plan'] {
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
  const inPlace = (x: number, y: number) => x > place.x + 6 && y > place.y + 6 && x < place.x + place.w - 6 && y < place.y + place.h - 6;

  // what lies about it, on a coarse lattice
  const land: Record<string, number> = {};
  const mid: Pt = [place.x + place.w / 2, place.y + place.h / 2];
  let wet = 0;
  let dry = 0;
  let still = Infinity;
  let centre: Pt | null = null;
  let near = Infinity;
  for (let j = 0; j < 40; j++)
    for (let i = 0; i < 40; i++) {
      const x = place.x + ((i + 0.5) / 40) * place.w;
      const y = place.y + ((j + 0.5) / 40) * place.h;
      const d = Math.hypot(x - mid[0], y - mid[1]);
      if (wetAt(x, y)) {
        wet++;
        still = Math.min(still, d);
      } else {
        dry++;
        const b = biomeAt(x, y);
        land[b] = (land[b] ?? 0) + 1;
        // (its middle: dry ground nearest the frame's middle, with dry ground about it)
        if (d < near && [0, 1, 2, 3, 4, 5].every((k) => !wetAt(x + Math.cos(k) * 45, y + Math.sin(k) * 45))) {
          near = d;
          centre = [x, y];
        }
      }
    }
  if (!centre) return null;
  for (const b in land) land[b] /= dry;

  const roads: VillageEnv['roads'] = [];
  let river = Infinity;
  const box = { x0: place.x, y0: place.y, x1: place.x + place.w, y1: place.y + place.h };
  for (const l of Object.values(doc.lines)) {
    if (l.kind === 'border') continue;
    for (const run of wayOf(l, box, 12) ?? []) {
      if (l.kind === 'road') roads.push({ id: l.id, pts: run.pts, halfM: Math.min(6, l.width / 2) });
      else for (const p of run.pts) river = Math.min(river, Math.hypot(p[0] - centre[0], p[1] - centre[1]));
    }
  }
  const others = Object.values(doc.places).filter((p) => p.id !== place.id);
  const buildings: Building[] = others.flatMap((p) => p.buildings).filter((b) => inPlace(b.x, b.y));
  let n = 0;
  const env: VillageEnv = {
    centre,
    scale: { mx: 1, my: 1 },
    seed: `${place.id}-${place.seed}`,
    groundAt: () => 0,
    wetAt,
    inPlace,
    roads,
    buildings,
    newId: () => `${place.id.slice(0, 8)}-${n++}`,
    about: { land, wet: wet / 1600, riverM: river, stillM: still, slope: 0, reliefM: 0 },
    biomeAt,
    size: place.size,
    style: { culture: place.culture, faith: FAITH_OF[place.culture] },
  };
  const made = planSettlement(place.what, env);
  if (!made) return null;
  const { strips } = planFields(env, made, [...roads, ...made.streets.map((s) => ({ id: s.id, pts: s.points, halfM: s.widthM / 2 }))]);
  return { buildings: made.buildings, plots: [...strips, ...made.plots], streets: made.streets.map((s) => ({ pts: s.points, width: s.widthM, main: s.main })) };
}

self.onmessage = (e: MessageEvent<PlanAsk>) => {
  const answer: PlanAnswer = { id: e.data.id, plan: null };
  try {
    answer.plan = plan(e.data);
  } catch (err) {
    answer.error = err instanceof Error ? (err.stack ?? err.message) : String(err);
  }
  (self as unknown as Worker).postMessage(answer);
};
