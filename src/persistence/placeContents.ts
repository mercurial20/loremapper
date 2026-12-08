import type { DetailArea, MapDocument } from '../model/types';
import type { ProjectRecord } from './db';

/*
 * What stands in the places of a map (their buildings, plots, walls, histories: DetailArea.content)
 * is kept apart from the map's record, a record of its own for each place. A settled map holds
 * tens of megabytes of it, and the browser copies a record whole each time it is kept: kept with
 * the map, every save after a click held the page up a third of a second on such a map, and the
 * more was built, the longer. Apart, a save writes only the places whose content changed (the
 * document is never changed in place: a content that is the same object is the same content).
 */

/** A place's content as it is kept. */
export interface ContentRecord {
  projectId: string;
  areaId: string;
  content: NonNullable<DetailArea['content']>;
}

/** Of each map open, the content of each of its places as it was last read or kept. */
export type KeptContents = Map<string, DetailArea['content']>;

/** A record ready to keep: the map's record with its places' contents taken out, the contents changed since `kept`, and the places whose content is gone. */
export interface SplitRecord {
  record: ProjectRecord;
  put: ContentRecord[];
  drop: string[];
}

/** Take a map's record apart for keeping: `kept` is what was last kept of its places' contents (absent: nothing is known kept, all is written). */
export function splitRecord(rec: ProjectRecord, kept?: KeptContents): SplitRecord {
  const areas: Record<string, DetailArea> = {};
  const put: ContentRecord[] = [];
  for (const [id, a] of Object.entries(rec.doc.areas)) {
    const { content, ...rest } = a;
    areas[id] = rest;
    if (content && kept?.get(id) !== content) put.push({ projectId: rec.id, areaId: id, content });
  }
  const drop = kept ? [...kept.keys()].filter((id) => kept.get(id) && !rec.doc.areas[id]?.content) : [];
  return { record: { ...rec, contentsApart: true, doc: { ...rec.doc, areas } }, put, drop };
}

/** What is kept of a map's places' contents once a split record is written. */
export function keptAfter(doc: MapDocument): KeptContents {
  return new Map(Object.entries(doc.areas).map(([id, a]) => [id, a.content]));
}

/** A map's record as it was kept, its places' contents put back (a record kept whole, as before, is as it is). */
export function joinContents<T extends { contentsApart?: boolean; doc?: unknown }>(raw: T, rows: ContentRecord[]): T {
  if (!raw.contentsApart) return raw;
  const doc = raw.doc as { areas?: Record<string, DetailArea> } | undefined;
  const areas: Record<string, DetailArea> = { ...(doc?.areas ?? {}) };
  for (const r of rows) if (areas[r.areaId]) areas[r.areaId] = { ...areas[r.areaId], content: r.content };
  const { contentsApart: _, ...rest } = raw;
  void _;
  return { ...rest, doc: { ...(doc ?? {}), areas } } as T;
}
