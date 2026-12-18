import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { forgetPlans } from './drawnPlans';
import { readPlaces } from '../model/drawn/places';
import { readLandforms } from '../model/drawn/landforms';
import { DRAWN_FORMAT, emptyDrawn, type DrawnDoc } from '../model/drawn/types';

/*
 * Drawn maps in the browser, in a database of their own: a world's maps and these know nothing of
 * one another, and neither can harm the other. A map's own pictures (its trace picture, the
 * drawings and textures its user brought) lie beside it, and go with it into its file.
 */

export interface DrawnAsset {
  id: string;
  map: string;
  kind: 'drawing' | 'texture' | 'underlay';
  name: string;
  blob: Blob;
  /** Width by height. */
  aspect: number;
  flat: boolean;
}

/** How a map that was not opened yet came to be. */
export type FreshMap = 'generate' | 'blank' | 'trace' | 'imported';

interface DrawnRecord {
  id: string;
  name: string;
  updatedAt: number;
  doc: DrawnDoc;
  thumb?: Blob;
  /** Told until the map is first opened. */
  fresh?: FreshMap;
}

export type DrawnSummary = Omit<DrawnRecord, 'doc'>;

interface DrawnDB extends DBSchema {
  maps: { key: string; value: DrawnRecord };
  assets: { key: string; value: DrawnAsset; indexes: { map: string } };
}

let opened: Promise<IDBPDatabase<DrawnDB>> | null = null;
const db = () =>
  (opened ??= openDB<DrawnDB>('loremapper-drawn', 1, {
    upgrade(d) {
      d.createObjectStore('maps', { keyPath: 'id' });
      d.createObjectStore('assets', { keyPath: 'id' }).createIndex('map', 'map');
    },
  }));

export async function listDrawn(): Promise<DrawnSummary[]> {
  const all = await (await db()).getAll('maps');
  return all.map(({ doc: _doc, ...rest }) => rest).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** A map as this version reads it: what an older one did not have is filled in. */
export function readDrawn(raw: DrawnDoc): DrawnDoc {
  if (!raw || typeof raw !== 'object' || !(raw.format >= 1) || !Array.isArray(raw.ground)) throw new Error('not a drawn map');
  if (raw.format > DRAWN_FORMAT) throw new Error('made by a newer version');
  const blank = emptyDrawn(raw.name, raw.w, raw.h, raw.base);
  const read = { ...blank, ...raw, ...readPlaces(raw), format: DRAWN_FORMAT, view: { ...blank.view, ...raw.view } };
  return raw.format < 4 ? readLandforms(read) : read;
}

export async function loadDrawn(id: string): Promise<{ doc: DrawnDoc; assets: DrawnAsset[]; fresh?: FreshMap } | null> {
  const d = await db();
  const r = await d.get('maps', id);
  if (!r) return null;
  return { doc: readDrawn(r.doc), assets: await d.getAllFromIndex('assets', 'map', id), fresh: r.fresh };
}

/** A map made but not opened yet. */
export async function saveFresh(doc: DrawnDoc, fresh?: FreshMap) {
  await (await db()).put('maps', { id: doc.id, name: doc.name, updatedAt: Date.now(), doc, fresh });
}
/** It is opened now. */
export async function noLongerFresh(id: string) {
  const d = await db();
  const r = await d.get('maps', id);
  if (r?.fresh) await d.put('maps', { ...r, fresh: undefined });
}

/** `changed` false: only its small picture is new, and it was last edited when it was. */
export async function saveDrawn(doc: DrawnDoc, thumb?: Blob, changed = true) {
  const d = await db();
  const had = thumb && changed ? undefined : await d.get('maps', doc.id);
  await d.put('maps', { id: doc.id, name: doc.name, updatedAt: (!changed && had?.updatedAt) || Date.now(), doc, thumb: thumb ?? had?.thumb });
}

export async function renameDrawn(id: string, name: string) {
  const d = await db();
  const r = await d.get('maps', id);
  if (r) await d.put('maps', { ...r, name, doc: { ...r.doc, name } });
}

export const putDrawnAsset = async (a: DrawnAsset) => void (await (await db()).put('assets', a));

export async function deleteDrawn(id: string) {
  const d = await db();
  const tx = d.transaction(['maps', 'assets'], 'readwrite');
  await tx.objectStore('maps').delete(id);
  for (const key of await tx.objectStore('assets').index('map').getAllKeys(id)) await tx.objectStore('assets').delete(key);
  await tx.done;
  await forgetPlans(id);
}

/** A copy under a new name; its pictures are copied with it. */
export async function duplicateDrawn(id: string, name: string): Promise<string | null> {
  const had = await loadDrawn(id);
  if (!had) return null;
  return adoptDrawn({ ...had.doc, name }, had.assets);
}

/** Stores a map from elsewhere as a new one: it and its pictures get ids of their own. */
export async function adoptDrawn(doc: DrawnDoc, assets: DrawnAsset[], fresh?: FreshMap): Promise<string> {
  const id = crypto.randomUUID();
  const renamed = new Map(assets.map((a) => [a.id, crypto.randomUUID()]));
  // (pictures are named within the map by `user:<id>` and, the trace picture, by the id alone)
  let text = JSON.stringify({ ...doc, id });
  for (const [a, b] of renamed) text = text.replaceAll(a, b);
  await saveFresh(JSON.parse(text) as DrawnDoc, fresh);
  for (const a of assets) await putDrawnAsset({ ...a, id: renamed.get(a.id)!, map: id });
  return id;
}

/** What a map's own pictures (drawings, textures, the picture traced from) take in the browser, bytes. */
export async function drawnAssetBytes(id: string): Promise<number> {
  const all: DrawnAsset[] = await (await db()).getAllFromIndex('assets', 'map', id);
  return all.reduce((n, a) => n + a.blob.size, 0);
}
