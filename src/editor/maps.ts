import { say } from '../i18n/drawn';
import type { PlanetSettings } from '../core/planet';
import { emptyDocument, type MapDocument } from '../model/types';
import { deleteDrawn, duplicateDrawn, listDrawn, renameDrawn } from '../persistence/drawnMaps';
import { setSetting } from '../persistence/db';
import { deleteProject, duplicateProject, listProjects, putProjectRecord, renameProject, saveDirtyTiles } from '../persistence/projects';
import { normalizeMeta } from '../persistence/serialization';
import { useDoc } from '../store/docStore';
import { useDrawn } from '../store/drawn';
import { useEditor } from '../store/editorStore';
import { buildingRiseOf, keepBuildingRise } from '../store/viewInfo';
import { TerrainModel, type RasterLayer } from '../terrain/TerrainModel';
import { drawnInAddress, goToDrawn, goToWorlds } from './drawn/address';
import { editor } from './Editor';
import { importProject, storeProjectFile } from './export/projectFile';
import { generateWorld } from './generation/generateWorld';
import type { GenerateOptions } from './generation/request';
import { addWorldFeatures, type WorldFeatures } from './worldFeatures';

/*
 * The user's maps, all of them alike: each is of a kind, a world with its heights or a drawing,
 * and whichever is open, any may be opened, copied, renamed, deleted or begun from there. The two
 * kinds are two pages (see address.ts), so what is begun on the one for the other is written down
 * first, and the other page opens it.
 */

export type MapKind = 'world' | 'drawn';
export interface MapEntry {
  kind: MapKind;
  id: string;
  name: string;
  updatedAt: number;
  thumb?: Blob;
}

/** All maps, the last changed first. */
export async function listMaps(): Promise<MapEntry[]> {
  const [worlds, drawn] = await Promise.all([listProjects(), listDrawn()]);
  return [
    ...worlds.map(({ id, name, updatedAt, thumbnail }): MapEntry => ({ kind: 'world', id, name, updatedAt, thumb: thumbnail })),
    ...drawn.map(({ id, name, updatedAt, thumb }): MapEntry => ({ kind: 'drawn', id, name, updatedAt, thumb })),
  ].sort((a, b) => b.updatedAt - a.updatedAt);
}

const onDrawn = () => drawnInAddress() !== null;
/** The open map's id, whatever it is. */
export const openedMap = (): string | undefined => (onDrawn() ? useDrawn.getState().doc?.id : useDoc.getState().meta?.id);

/** What is open is written down, with its small picture. */
export async function keepOpened() {
  if (onDrawn()) await (await import('./drawn/session')).session.save(true);
  else await editor.saveNow();
}

export async function openMap(m: Pick<MapEntry, 'kind' | 'id'>) {
  if (m.id === openedMap()) return;
  if (m.kind === 'world' && !onDrawn()) return editor.openProject(m.id);
  await keepOpened();
  if (m.kind === 'drawn') return goToDrawn(m.id);
  await setSetting('lastProject', m.id);
  goToWorlds();
}

export async function renameMap(m: MapEntry, name: string) {
  const open = m.id === openedMap();
  if (m.kind === 'world') {
    if (open) useDoc.getState().setMeta({ name });
    else await renameProject(m.id, name);
  } else if (open) useDrawn.getState().apply(say('Name of the map'), (d) => ({ ...d, name }));
  else await renameDrawn(m.id, name);
  if (open) await keepOpened();
}

export async function copyMap(m: MapEntry) {
  const name = say('{name} copy', { name: m.name });
  if (m.kind === 'world') {
    const copy = await duplicateProject(m.id, name);
    if (copy) keepBuildingRise(copy, buildingRiseOf(m.id));
  } else await duplicateDrawn(m.id, name);
}

/** Deletes a map. Where it was the open one, another is opened: one of the same kind first. False: there is none left. */
export async function deleteMap(m: MapEntry): Promise<boolean> {
  const open = m.id === openedMap();
  if (m.kind === 'world') {
    await deleteProject(m.id);
    keepBuildingRise(m.id, null);
  } else if (open) await (await import('./drawn/session')).session.remove(m.id);
  else await deleteDrawn(m.id);
  if (!open) return true;
  const left = await listMaps();
  const next = left.find((v) => v.kind === m.kind) ?? left[0];
  if (next) {
    if (next.kind === 'world' && !onDrawn()) await editor.openProject(next.id);
    else if (next.kind === 'drawn') goToDrawn(next.id);
    else {
      await setSetting('lastProject', next.id);
      goToWorlds();
    }
    return true;
  }
  if (onDrawn()) goToWorlds();
  else editor.closeMap();
  return false;
}

/** Opens a file of either kind as a new map. */
export async function openFile(f: File) {
  if (f.name.endsWith('.loredraw')) {
    const { importDrawnFile } = await import('./drawn/create');
    const id = await importDrawnFile(f);
    await keepOpened();
    return goToDrawn(id);
  }
  if (!onDrawn()) return importProject(f);
  const { id } = await storeProjectFile(f);
  await openMap({ kind: 'world', id });
}

// ---------------------------------------------------------------- a new world

/** What is done with a new world as soon as it is open: the generator's window is shown, or the world is generated as it is told here. Plain data: it may be carried to the other page. */
export type FirstStep = { kind: 'ask' } | { kind: 'build'; options: Partial<GenerateOptions>; features?: WorldFeatures; sample?: boolean };

export interface NewWorld {
  name: string;
  planet: PlanetSettings;
  /** Its layers, each whole; and what is drawn on it. */
  land?: Partial<Record<RasterLayer, ArrayLike<number>>>;
  doc?: MapDocument;
  source?: string;
  start: 'generate' | 'builtin' | 'real' | 'empty';
  first?: FirstStep;
}

const FIRST = 'loremapper.firstStep';

/** Makes a new world and opens it, from either page. `onOpened`: it is open, and its first step only begins. */
export async function makeWorld(o: NewWorld, onOpened?: () => void) {
  if (!onDrawn()) {
    const { name, planet, first, ...rest } = o;
    await editor.createMap(name, planet, rest);
    onOpened?.();
    if (first) await take(first);
    return;
  }
  const now = Date.now();
  const meta = normalizeMeta({ id: crypto.randomUUID(), name: o.name, createdAt: now, updatedAt: now, seed: Math.floor(Math.random() * 1e9), planet: o.planet, source: o.source });
  const model = new TerrainModel(meta.planet);
  for (const [layer, full] of Object.entries(o.land ?? {}) as [RasterLayer, ArrayLike<number>][]) {
    model.grid(layer).loadFull(full);
    model.persistReset.add(layer);
  }
  await putProjectRecord(meta, o.doc ?? emptyDocument(), model);
  if (o.land) await saveDirtyTiles(meta.id, model);
  if (o.first) sessionStorage.setItem(FIRST, JSON.stringify({ map: meta.id, step: o.first }));
  await openMap({ kind: 'world', id: meta.id });
}

/** The page of the worlds has opened its map: what was to be done first with it, if it was begun elsewhere. */
export async function takeFirstStep() {
  const told = sessionStorage.getItem(FIRST);
  const open = useDoc.getState().meta?.id;
  // (nothing is open yet: it is asked again when something is)
  if (!told || !open) return;
  sessionStorage.removeItem(FIRST);
  const { map, step } = JSON.parse(told) as { map: string; step: FirstStep };
  if (map === open) await take(step);
}

async function take(step: FirstStep) {
  if (step.kind === 'ask') return useEditor.getState().set({ dialog: 'generate' });
  await generateWorld(
    {
      type: 'continents',
      template: 'none',
      realism: 'medium',
      seed: 1,
      landFraction: 0.35,
      mountains: 0.75,
      roughness: 0.4,
      warmth: 0,
      wetness: 0,
      biomes: true,
      rivers: 'normal',
      settlements: true,
      region: 'world',
      ...step.options,
    },
    { sample: step.sample },
  );
  if (step.features) addWorldFeatures(step.features);
}
