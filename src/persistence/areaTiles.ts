import type { TerrainModel } from '../terrain/TerrainModel';
import { db, type TileRecord } from './db';
import { decodeTile, encodeTile } from './tileCodec';

/**
 * A detail area's heights live in the project's tile store beside the world's layers, under a
 * layer of their own (`area:<id>`), packed to the centimetre; the lakes made in the area itself
 * under another (`arealake:<id>`), their levels as they are; the biomes painted in it under a
 * third (`areabiome:<id>`). Deleting or copying a project takes them along as it takes every tile
 * of the project.
 */

export const areaLayer = (id: string): `area:${string}` => `area:${id}`;
export const areaLakeLayer = (id: string): `arealake:${string}` => `arealake:${id}`;
export const areaBiomeLayer = (id: string): `areabiome:${string}` => `areabiome:${id}`;
/**
 * The area a tile layer is of, if it is an area's (its heights, its lakes, or its biomes). The
 * hand detail of a place's middle level (see AreaLand.middle) is kept as the heights of an area
 * named after the place with MIDDLE_SUFFIX: it is the place's.
 */
export const MIDDLE_SUFFIX = '~m';
export const areaOfLayer = (layer: string): string | null => {
  const id = layer.startsWith('area:') ? layer.slice(5) : layer.startsWith('arealake:') ? layer.slice(9) : layer.startsWith('areabiome:') ? layer.slice(10) : null;
  return id?.endsWith(MIDDLE_SUFFIX) ? id.slice(0, -MIDDLE_SUFFIX.length) : id;
};
export const isAreaLayer = (layer: string) => areaOfLayer(layer) !== null;

const range = (projectId: string, id: string) => IDBKeyRange.bound([projectId, areaLayer(id), -Infinity], [projectId, areaLayer(id), Infinity]);

/**
 * Keep the area's changed tiles (all of them with `all`), each as `tile(k)` gives it (its hand
 * detail; by default its heights), under `index(k)` (by default the tile's key in the area's
 * grid; a place on the lattice keeps a tile under the lattice's own tile: see AreaLand.storeIndex).
 * Returns how many were written.
 */
export async function saveAreaTiles(
  projectId: string,
  id: string,
  model: TerrainModel,
  tile: (k: number) => Float32Array | null = (k) => model.height.tiles.get(k) ?? null,
  all = false,
  index: (k: number) => number = (k) => k,
): Promise<number> {
  const g = model.height;
  const keys = all ? [...g.tiles.keys()] : [...model.persistDirty.height];
  model.persistDirty.height.clear();
  model.persistReset.delete('height');
  if (!keys.length) return 0;
  // packed before the transaction opens: it closes on its own while nothing is asked of it
  const recs: (TileRecord | number)[] = keys.map((k) => {
    const t = tile(k);
    if (!t) return index(k);
    const { enc, data } = encodeTile(t, 'cm');
    return { projectId, layer: areaLayer(id), index: index(k), data, enc };
  });
  const tx = (await db()).transaction('tiles', 'readwrite');
  await Promise.all(recs.map((r) => (typeof r === 'number' ? tx.store.delete([projectId, areaLayer(id), r]) : tx.store.put(r))));
  await tx.done;
  return keys.length;
}

/** Keep tiles of the area's hand detail given by what they are kept under (null: the tile holds none any more, and goes). */
export async function saveAreaDetailTiles(projectId: string, id: string, tiles: Map<number, Float32Array | null>): Promise<void> {
  if (!tiles.size) return;
  const layer = areaLayer(id);
  const recs: (TileRecord | number)[] = [...tiles].map(([k, t]) => {
    if (!t) return k;
    const { enc, data } = encodeTile(t, 'cm');
    return { projectId, layer, index: k, data, enc };
  });
  const tx = (await db()).transaction('tiles', 'readwrite');
  await Promise.all(recs.map((r) => (typeof r === 'number' ? tx.store.delete([projectId, layer, r]) : tx.store.put(r))));
  await tx.done;
}

/** The area's kept height tiles, by tile key (none: the area has no relief kept). */
export async function loadAreaTiles(projectId: string, id: string): Promise<Map<number, Float32Array>> {
  const rows = await (await db()).getAll('tiles', range(projectId, id));
  const out = new Map<number, Float32Array>();
  for (const r of rows) out.set(r.index, new Float32Array(decodeTile(r.enc, r.data)));
  return out;
}

/** Keep tiles of the area's own lakes (levels by cell; null: the tile holds none any more, and goes). */
export async function saveAreaLakeTiles(projectId: string, id: string, tiles: Map<number, Float32Array | null>): Promise<void> {
  if (!tiles.size) return;
  const layer = areaLakeLayer(id);
  const recs: (TileRecord | number)[] = [...tiles].map(([k, t]) => {
    if (!t) return k;
    const { enc, data } = encodeTile(t);
    return { projectId, layer, index: k, data, enc };
  });
  const tx = (await db()).transaction('tiles', 'readwrite');
  await Promise.all(recs.map((r) => (typeof r === 'number' ? tx.store.delete([projectId, layer, r]) : tx.store.put(r))));
  await tx.done;
}

/** The area's own lakes as kept, by tile key (none: no lake was made in it). */
export async function loadAreaLakeTiles(projectId: string, id: string): Promise<Map<number, Float32Array>> {
  const layer = areaLakeLayer(id);
  const rows = await (await db()).getAll('tiles', IDBKeyRange.bound([projectId, layer, -Infinity], [projectId, layer, Infinity]));
  const out = new Map<number, Float32Array>();
  for (const r of rows) out.set(r.index, new Float32Array(decodeTile(r.enc, r.data)));
  return out;
}

/** Keep tiles of the area's own biomes (see AreaLand; null: the tile holds none any more, and goes). */
export async function saveAreaBiomeTiles(projectId: string, id: string, tiles: Map<number, Uint8Array | null>): Promise<void> {
  if (!tiles.size) return;
  const layer = areaBiomeLayer(id);
  const recs: (TileRecord | number)[] = [...tiles].map(([k, t]) => {
    if (!t) return k;
    const { enc, data } = encodeTile(t);
    return { projectId, layer, index: k, data, enc };
  });
  const tx = (await db()).transaction('tiles', 'readwrite');
  await Promise.all(recs.map((r) => (typeof r === 'number' ? tx.store.delete([projectId, layer, r]) : tx.store.put(r))));
  await tx.done;
}

/** The area's own biomes as kept, by tile key (none: no biome was painted in it). */
export async function loadAreaBiomeTiles(projectId: string, id: string): Promise<Map<number, Uint8Array>> {
  const layer = areaBiomeLayer(id);
  const rows = await (await db()).getAll('tiles', IDBKeyRange.bound([projectId, layer, -Infinity], [projectId, layer, Infinity]));
  const out = new Map<number, Uint8Array>();
  for (const r of rows) out.set(r.index, new Uint8Array(decodeTile(r.enc, r.data)));
  return out;
}

/** The bytes the area's tiles take in the store, as kept. */
export async function areaTileBytes(projectId: string, id: string): Promise<number> {
  let n = 0;
  let c = await (await db()).transaction('tiles').store.openCursor(range(projectId, id));
  while (c) {
    n += c.value.data.byteLength;
    c = await c.continue();
  }
  return n;
}

/** Remove the tiles of areas the document no longer has (an area deleted in an earlier session). */
export async function dropOrphanAreaTiles(projectId: string, keep: Set<string>): Promise<number> {
  const d = await db();
  const tx = d.transaction('tiles', 'readwrite');
  let c = await tx.store.index('byProject').openKeyCursor(IDBKeyRange.only(projectId));
  const dels: Promise<unknown>[] = [];
  while (c) {
    const [, layer] = c.primaryKey as [string, string, number];
    const area = areaOfLayer(layer);
    if (area !== null && !keep.has(area)) dels.push(tx.store.delete(c.primaryKey));
    c = await c.continue();
  }
  await Promise.all(dels);
  await tx.done;
  return dels.length;
}

/** Every area tile of a project, as kept (for the project file). */
export async function allAreaTiles(projectId: string): Promise<TileRecord[]> {
  const rows = await (await db()).getAllFromIndex('tiles', 'byProject', projectId);
  return rows.filter((r) => isAreaLayer(r.layer));
}
