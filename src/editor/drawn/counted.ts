import { realmBand, track, type EventProps, type ProductEvent } from '../../analytics';
import type { DrawnDoc, DrawnLine, PlaceWish } from '../../model/drawn/types';
import { isEncampment } from '../../model/steads';
import type { FreshMap } from '../../persistence/drawnMaps';
import type { DrawnTool, Pick } from '../../store/drawn';
import { scaleOf } from '../../terrain/drawn/scale';
import type { SketchWish } from '../../terrain/drawn/wish';

/*
 * What is counted of drawn maps (see analytics.ts): the events the worlds' maps have, by the same
 * names, so that the two kinds can be set side by side, `map_type` telling them apart; and the few
 * a drawn map alone has. Never anything of a map itself, only what kind it is and which of the
 * fixed choices it was made with.
 */

const yes = (v: boolean) => (v ? 'yes' : 'no');
type Value<E extends ProductEvent, K extends keyof EventProps<E>> = NonNullable<EventProps<E>[K]>;

const isRealm = (l: DrawnLine) => l.kind === 'border' && !!l.closed;

/** A map opened. One just made or read in from a file is told of now: the page that did it was left at once. */
export function countOpened(doc: DrawnDoc, fresh: FreshMap | undefined) {
  if (!fresh) return track('project_reopened');
  if (fresh === 'imported') return track('project_imported');
  const planet = doc.kind === 'planet';
  track('map_created', { kind: planet ? 'planet' : 'flat', size: scaleOf(doc.w, doc.h, planet).id, start: fresh === 'blank' ? 'empty' : fresh });
  if (fresh === 'generate') countGenerated(doc, false);
}

/** A map generated: `anew`, over what an open one had. */
export function countGenerated(doc: DrawnDoc, anew: boolean) {
  const { world, shape, realms = 0 } = (doc.wish ?? {}) as Partial<SketchWish>;
  const built = Object.values(doc.places).some((p) => p.settled.length > 0);
  track('world_generated', { world, shape, size: scaleOf(doc.w, doc.h, doc.kind === 'planet').id, built: yes(built), anew: yes(anew) });
  // (neighbours share a border, so no realm is a ring of its own: where there are borders, there are the realms asked for)
  track('world_peopled', { realms: realmBand(Object.values(doc.lines).some((l) => l.kind === 'border') ? realms : 0) });
}

/** The tools both kinds of maps have, by the names they have on a world's map. */
const SAME: Partial<Record<DrawnTool, Value<'tool_used', 'tool'>>> = { biome: 'paint', place: 'area', build: 'building', stamp: 'object' };
export const toolName = (tool: DrawnTool) => SAME[tool] ?? (tool as Value<'tool_used', 'tool'>);
export const countTool = (tool: DrawnTool) => track('tool_used', { tool: toolName(tool) });

/** What sort of things these are. */
export function kindOf(doc: DrawnDoc, list: Pick[]): Value<'secret_marked', 'kind'> {
  const kinds = new Set(list.map((p): Value<'secret_marked', 'kind'> => (p.kind === 'line' ? (isRealm(doc.lines[p.id]) ? 'territory' : 'path') : p.kind === 'stamp' ? 'object' : p.kind)));
  return kinds.size > 1 ? 'several' : [...kinds][0];
}

/** Things kept from the players, or no longer. */
export function countSecret(doc: DrawnDoc, list: Pick[], keep: boolean) {
  if (list.length) track('secret_marked', { kind: kindOf(doc, list), action: keep ? 'keep' : 'end' });
}

/** A settlement built, and what was asked for it: its people and faith where the user chose them. */
export function countSettlement(w: PlaceWish) {
  const town = w.what === 'town';
  const culture = isEncampment(w.what) ? 'nomad' : w.culture;
  track('settlement_generated', {
    what: town && w.villages ? 'country' : w.what,
    ...(town ? { size: w.size, farms: yes(w.farms) } : {}),
    ...(culture === 'auto' ? {} : { people: culture }),
    ...(w.faith === 'auto' ? {} : { faith: w.faith }),
    by: culture === 'auto' ? 'land' : 'user',
  });
}
