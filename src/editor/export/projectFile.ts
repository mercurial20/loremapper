import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { assetLibrary, useAssets } from '../../assets/library';
import { FORMAT_VERSION, migrateProject } from '../../persistence/serialization';
import type { AssetRecord, ProjectRecord, TileRecord } from '../../persistence/db';
import { getProjectRecord, writeFullProject } from '../../persistence/projects';
import { shuffleBytes, unshuffleBytes, type TileEncoding } from '../../persistence/tileCodec';
import { allAreaTiles } from '../../persistence/areaTiles';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { RASTER_LAYERS } from '../../terrain/TerrainModel';
import { APP_VERSION } from '../../version';
import { editor } from '../Editor';
import { downloadBlob, safeFileName } from '../png';
import { track } from '../../analytics';
import { t } from '../../i18n';

// ---------------------------------------------------------------- project archive

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

interface Manifest {
  /** `fantasy-cartographer-project` was written by builds before the rename. */
  format: 'loremapper-project' | 'fantasy-cartographer-project';
  formatVersion: number;
  appVersion?: string;
  exportedAt: string;
  record: Omit<ProjectRecord, 'thumbnail'>;
  /**
   * `shuffle` = bytes per element when stored byte-plane shuffled (better compression); `enc`: kept
   * packed as in the browser (a detail area's heights, layer `area:<id>`).
   */
  tiles: { layer: TileRecord['layer']; index: number; file: string; shuffle?: number; enc?: TileEncoding }[];
  assets: (Omit<AssetRecord, 'blob'> & { file?: string })[];
}

/** Save the open project (with tiles and the custom assets it uses) as one file. */
export async function exportProject(o: { includeReference?: boolean } = {}) {
  await editor.saveNow();
  const { meta } = useDoc.getState();
  const m = editor.model!;
  if (!meta) return;
  const stored = await getProjectRecord(meta.id);
  if (!stored) return;
  // a file without the tracing picture (the map in this browser keeps it)
  const rec = o.includeReference === false && stored.doc.reference ? { ...stored, doc: { ...stored.doc, reference: null } } : stored;
  useEditor.getState().set({ busy: t('Packing project…') });
  try {
    const files: Zippable = {};
    const tiles: Manifest['tiles'] = [];
    for (const layer of RASTER_LAYERS) {
      for (const [k, t] of m.grid(layer).tiles) {
        const file = `tiles/${layer}/${k}.bin`;
        const bytes = new Uint8Array(t.buffer.slice(t.byteOffset, t.byteOffset + t.byteLength));
        const size = t.BYTES_PER_ELEMENT;
        files[file] = size > 1 ? shuffleBytes(bytes, size) : bytes;
        tiles.push({ layer, index: k, file, shuffle: size > 1 ? size : undefined });
      }
    }
    // the detail areas' heights, as they are kept
    for (const r of await allAreaTiles(meta.id)) {
      const file = `tiles/${r.layer.replace(':', '/')}/${r.index}.bin`;
      files[file] = new Uint8Array(r.data);
      tiles.push({ layer: r.layer, index: r.index, file, enc: r.enc });
    }
    const used = new Set(Object.values(rec.doc.objects).map((o) => o.assetId));
    // the tracing picture travels with the project
    if (rec.doc.reference) used.add(rec.doc.reference.assetId);
    const assets: Manifest['assets'] = [];
    for (const id of used) {
      const a = await assetLibrary.exportRecord(id);
      if (!a) continue;
      const { blob, ...metaRec } = a;
      let file: string | undefined;
      if (blob) {
        file = `assets/${id.replace(/[^\w-]/g, '_')}.${EXT[a.mime ?? ''] ?? 'bin'}`;
        files[file] = new Uint8Array(await blob.arrayBuffer());
      }
      assets.push({ ...metaRec, file });
    }
    const { thumbnail, ...record } = rec;
    if (thumbnail) files['thumbnail.png'] = new Uint8Array(await thumbnail.arrayBuffer());
    const manifest: Manifest = {
      format: 'loremapper-project',
      formatVersion: FORMAT_VERSION,
      appVersion: APP_VERSION,
      exportedAt: new Date().toISOString(),
      record,
      tiles,
      assets,
    };
    files['project.json'] = strToU8(JSON.stringify(manifest));
    const zipped = zipSync(files, { level: 6 });
    downloadBlob(new Blob([zipped as BlobPart], { type: 'application/zip' }), `${safeFileName(meta.name)}.loremap`);
  } finally {
    useEditor.getState().set({ busy: null });
  }
}

/** Import a `.loremap` archive (or a pre-rename `.fantasymap`) as a new project and open it. */
export async function importProject(file: File) {
  useEditor.getState().set({ busy: t('Importing project…') });
  try {
    const { id, name } = await storeProjectFile(file);
    await editor.openProject(id);
    useEditor.getState().notify(`Imported “${name}”`);
  } finally {
    useEditor.getState().set({ busy: null });
  }
}

/** Reads such an archive into the browser's maps, and opens nothing. */
export async function storeProjectFile(file: File): Promise<{ id: string; name: string }> {
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(buf);
    } catch {
      throw new Error(t('This file is not a Loremapper project (.loremap).'));
    }
    const mf = files['project.json'];
    if (!mf) throw new Error(t('The file is damaged: project.json is missing from the archive.'));
    const manifest = JSON.parse(strFromU8(mf)) as Manifest;
    if (manifest.format !== 'loremapper-project' && manifest.format !== 'fantasy-cartographer-project') throw new Error(t('Unknown project format'));
    const record = migrateProject({ ...manifest.record, formatVersion: manifest.formatVersion } as unknown as Record<string, unknown>);
    // always import as a new project so nothing is overwritten
    const id = crypto.randomUUID();
    record.id = id;
    record.meta = { ...record.meta, id, name: record.meta.name + ' (imported)', updatedAt: Date.now() };
    record.updatedAt = Date.now();
    if (files['thumbnail.png']) record.thumbnail = new Blob([files['thumbnail.png'] as BlobPart], { type: 'image/png' });
    const tiles: TileRecord[] = [];
    for (const t of manifest.tiles) {
      const raw = files[t.file];
      if (!raw) continue;
      const data = !t.enc && t.shuffle ? unshuffleBytes(raw, t.shuffle) : raw.slice();
      tiles.push({ projectId: id, layer: t.layer, index: t.index, data: data.buffer as ArrayBuffer, ...(t.enc ? { enc: t.enc } : {}) });
    }
    const assets: AssetRecord[] = [];
    for (const a of manifest.assets) {
      const { file: f, ...rest } = a;
      const blob = f && files[f] ? new Blob([files[f] as BlobPart], { type: a.mime ?? 'image/png' }) : undefined;
      assets.push({ ...rest, blob } as AssetRecord);
    }
    if (!useAssets.getState().ready) await assetLibrary.init();
    await assetLibrary.importRecords(assets);
    await writeFullProject(record, tiles);
    track('project_imported', { map_type: 'world' });
    return { id, name: record.meta.name };
  } catch (e) {
    track('operation_failed', { op: 'import', map_type: 'world' });
    throw e;
  }
}
