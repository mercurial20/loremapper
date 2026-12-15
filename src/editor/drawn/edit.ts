import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { movedPlace, withoutPlace } from '../../model/drawn/places';
import type { DrawnBiome, DrawnDoc, DrawnLabel, DrawnLine, DrawnPlace, Pt, Stamp } from '../../model/drawn/types';
import { useDrawn, type Pick } from '../../store/drawn';

/** The steps a drawn map is changed by, beside the brushes' own. */

const TABLE = { stamp: 'stamps', line: 'lines', label: 'labels', place: 'places' } as const;
interface Things {
  stamp: Stamp;
  line: DrawnLine;
  label: DrawnLabel;
  place: DrawnPlace;
}

export const withThing = <K extends Pick['kind']>(d: DrawnDoc, kind: K, v: Things[K]): DrawnDoc => ({ ...d, [TABLE[kind]]: { ...d[TABLE[kind]], [v.id]: v } });

export function changeThing<K extends Pick['kind']>(kind: K, id: string, patch: Partial<Things[K]>, label = say('Change')) {
  useDrawn.getState().apply(label, (d) => {
    const v = d[TABLE[kind]][id] as Things[K] | undefined;
    return v ? withThing(d, kind, { ...v, ...patch }) : d;
  });
}

/** The same while a slider is dragged: shown at once, one step when let go (see `commit`). */
export function liveThing<K extends Pick['kind']>(kind: K, id: string, patch: Partial<Things[K]>) {
  useDrawn.getState().live((d) => {
    const v = d[TABLE[kind]][id] as Things[K] | undefined;
    return v ? withThing(d, kind, { ...v, ...patch }) : d;
  });
}

export function removePicked() {
  const { pick, apply } = useDrawn.getState();
  if (!pick) return;
  apply(say('Delete'), (d) => {
    if (pick.kind === 'place') return withoutPlace(d, pick.id);
    const rows = { ...d[TABLE[pick.kind]] };
    delete rows[pick.id];
    return { ...d, [TABLE[pick.kind]]: rows };
  });
  useDrawn.setState({ pick: null });
}

const moved = (pts: Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y]) => [x + dx, y + dy]);

/** A thing moved by so many metres. */
export function movedThing(d: DrawnDoc, p: Pick, dx: number, dy: number): DrawnDoc {
  if (p.kind === 'line') return withThing(d, 'line', { ...d.lines[p.id], pts: moved(d.lines[p.id].pts, dx, dy) });
  if (p.kind === 'stamp') return withThing(d, 'stamp', { ...d.stamps[p.id], x: d.stamps[p.id].x + dx, y: d.stamps[p.id].y + dy });
  if (p.kind === 'label') return withThing(d, 'label', { ...d.labels[p.id], x: d.labels[p.id].x + dx, y: d.labels[p.id].y + dy });
  const lines = { ...d.lines };
  for (const id in lines) if (lines[id].place === p.id) lines[id] = { ...lines[id], pts: moved(lines[id].pts, dx, dy) };
  return { ...withThing(d, 'place', movedPlace(d.places[p.id], dx, dy)), lines };
}

export function duplicatePicked() {
  const { pick, doc, apply, mpp } = useDrawn.getState();
  if (!pick || !doc || pick.kind === 'place') return;
  const id = uid('c-');
  apply(say('Duplicate'), (d) => {
    const copy = { ...structuredClone(d[TABLE[pick.kind]][pick.id]), id } as never;
    return movedThing(withThing(d, pick.kind, copy), { kind: pick.kind, id }, 24 * mpp, 18 * mpp);
  });
  useDrawn.setState({ pick: { kind: pick.kind, id } });
}

export function saveBiome(b: DrawnBiome) {
  useDrawn.getState().apply(say('Biome'), (d) => ({ ...d, biomes: { ...d.biomes, [b.id]: b } }));
}

/** Takes an own biome away, and what was painted with it. */
export function removeBiome(id: string) {
  useDrawn.getState().apply(say('Delete biome'), (d) => {
    const biomes = { ...d.biomes };
    delete biomes[id];
    return { ...d, biomes, cover: d.cover.filter((s) => s.biome !== id) };
  });
}
