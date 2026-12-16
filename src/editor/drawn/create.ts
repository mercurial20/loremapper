import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { track } from '../../analytics';
import { assetLibrary } from '../../assets/library';
import { flatMap } from '../../core/planet';
import { say } from '../../i18n/drawn';
import { emptyDrawn, type DrawnDoc } from '../../model/drawn/types';
import { emptyDocument } from '../../model/types';
import { normalizeMeta } from '../../persistence/serialization';
import { setSetting } from '../../persistence/db';
import { adoptDrawn, putDrawnAsset, readDrawn, saveFresh, type DrawnAsset } from '../../persistence/drawnMaps';
import { putProjectRecord } from '../../persistence/projects';
import { TerrainModel } from '../../terrain/TerrainModel';
import { useDrawn } from '../../store/drawn';
import { downloadBlob, safeFileName } from '../png';
import { goToWorlds } from './address';
import { session } from './session';

/*
 * How a drawn map comes to be and how one goes between the two kinds of maps. A world's map and a
 * drawn one are not turned into one another: a picture of the one is laid under the other, to be
 * drawn by. After that nothing joins them.
 */

/** A new drawn map, with a picture to trace from where one is given. */
export async function createDrawn(o: { name: string; w: number; h: number; planet?: boolean; base: 'water' | 'land'; picture?: Blob }): Promise<string> {
  const doc: DrawnDoc = { ...emptyDrawn(o.name, o.w, o.h, o.base), ...(o.planet ? { kind: 'planet' } : {}) };
  if (o.picture) {
    const img = await createImageBitmap(o.picture);
    const a: DrawnAsset = { id: crypto.randomUUID(), map: doc.id, kind: 'underlay', name: o.name, blob: o.picture, aspect: img.width / img.height, flat: true };
    img.close();
    const w = Math.min(o.w, o.h * a.aspect);
    doc.underlay = { asset: a.id, w, h: w / a.aspect, x: (o.w - w) / 2, y: (o.h - w / a.aspect) / 2, opacity: 0.5, visible: true, locked: true, inExport: false };
    await putDrawnAsset(a);
  }
  await saveFresh(doc, o.picture ? 'trace' : 'blank');
  return doc.id;
}

/** A new flat map of a world, with a picture of the open drawn map laid under it to trace from. */
export async function worldOverDrawing(): Promise<void> {
  const doc = useDrawn.getState().doc!;
  const wide = doc.w >= doc.h;
  const blob = await session.picture({ w: Math.round(wide ? 3072 : (3072 * doc.w) / doc.h) });
  if (!blob) throw new Error('picture');
  const ref = await assetLibrary.importReference(new File([blob], 'drawing.jpg', { type: 'image/jpeg' }));
  const planet = flatMap(doc.w / 1000, doc.h / 1000, 'standard');
  const now = Date.now();
  const meta = normalizeMeta({ id: crypto.randomUUID(), name: doc.name, createdAt: now, updatedAt: now, seed: Math.floor(Math.random() * 1e9), planet });
  const model = new TerrainModel(meta.planet);
  const a = ref.height / ref.width;
  const w = a * model.W <= model.H ? model.W : model.H / a;
  const under = emptyDocument();
  under.reference = { assetId: ref.id, x: (model.W - w) / 2, y: (model.H - w * a) / 2, w, h: w * a, opacity: 0.5, visible: true, locked: true, inExport: false };
  await putProjectRecord(meta, under, model);
  await setSetting('lastProject', meta.id);
  track('map_created', { map_type: 'world', kind: 'flat', start: 'trace' });
  await session.save();
  goToWorlds();
}

// ---------------------------------------------------------------- its file

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
interface FileList {
  format: 'loremapper-drawn';
  assets: (Omit<DrawnAsset, 'blob' | 'map'> & { file: string; mime: string })[];
}

/** The open map and its own pictures as one file. */
export async function exportDrawnFile() {
  const doc = useDrawn.getState().doc!;
  const z: Zippable = { 'map.json': strToU8(JSON.stringify(doc)) };
  const list: FileList = { format: 'loremapper-drawn', assets: [] };
  for (const { blob, map: _map, ...a } of session.assets.values()) {
    const file = `pictures/${a.id}.${EXT[blob.type] ?? 'bin'}`;
    z[file] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
    list.assets.push({ ...a, file, mime: blob.type });
  }
  z['drawn.json'] = strToU8(JSON.stringify(list));
  track('map_exported', { format: 'project' });
  downloadBlob(new Blob([zipSync(z, { level: 6 }) as BlobPart], { type: 'application/zip' }), `${safeFileName(doc.name)}.loredraw`);
}

/** Reads such a file in as a new map; its id. */
export async function importDrawnFile(f: Blob): Promise<string> {
  try {
    return await readIn(f);
  } catch (e) {
    // (it may be read in from a world's page)
    track('operation_failed', { op: 'import', map_type: 'drawn' });
    throw e;
  }
}

async function readIn(f: Blob): Promise<string> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(await f.arrayBuffer()));
  } catch {
    throw new Error(say('This is not a drawn map’s file'));
  }
  if (!files['drawn.json'] || !files['map.json']) throw new Error(say('This is not a drawn map’s file'));
  const list = JSON.parse(strFromU8(files['drawn.json'])) as FileList;
  const doc = readDrawn(JSON.parse(strFromU8(files['map.json'])) as DrawnDoc);
  return adoptDrawn(
    doc,
    list.assets.flatMap(({ file, mime, ...a }) => (files[file] ? [{ ...a, map: doc.id, blob: new Blob([files[file] as BlobPart], { type: mime }) }] : [])),
    'imported',
  );
}
