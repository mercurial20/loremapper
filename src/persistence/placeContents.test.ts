import { describe, expect, it } from 'vitest';
import type { DetailArea, MapDocument } from '../model/types';
import type { ProjectRecord } from './db';
import { joinContents, keptAfter, splitRecord } from './placeContents';

const place = (id: string, n?: number): DetailArea => ({ id, name: id, kind: 'relief', x: 0, y: 0, w: 1, h: 1, cells: 256, createdAt: 0, ...(n === undefined ? {} : { content: { format: 1, data: { buildings: { [`b${n}`]: { n } } } } }) });
const record = (areas: DetailArea[]): ProjectRecord => ({ id: 'p', formatVersion: 1, meta: {} as ProjectRecord['meta'], doc: { areas: Object.fromEntries(areas.map((a) => [a.id, a])) } as MapDocument, rasterDefaults: {} as ProjectRecord['rasterDefaults'], updatedAt: 0 });

describe('the places’ contents kept apart from the map’s record', () => {
  it('leave the record, and come back to it as they were', () => {
    const rec = record([place('a', 1), place('b', 2), place('c')]);
    const { record: kept, put, drop } = splitRecord(rec);
    expect(kept.contentsApart).toBe(true);
    for (const a of Object.values(kept.doc.areas)) expect(a.content).toBeUndefined();
    expect(put.map((c) => c.areaId).sort()).toEqual(['a', 'b']);
    expect(drop).toEqual([]);
    // (the record given is not changed)
    expect(rec.doc.areas.a.content).toBeDefined();
    const back = joinContents(kept, put);
    expect(back.contentsApart).toBeUndefined();
    expect(back.doc).toEqual(rec.doc);
  });

  it('are written again only where they changed, and dropped where they went', () => {
    const rec = record([place('a', 1), place('b', 2), place('c', 3)]);
    const was = keptAfter(rec.doc);
    // (a building added in b, c's content taken away, a new place d built in, a's left as it was)
    const next = record([rec.doc.areas.a, place('b', 4), place('c'), place('d', 5)]);
    const { put, drop } = splitRecord(next, was);
    expect(put.map((c) => c.areaId).sort()).toEqual(['b', 'd']);
    expect(drop).toEqual(['c']);
    // (and a place deleted is dropped)
    expect(splitRecord(record([rec.doc.areas.a, rec.doc.areas.b]), was).drop).toEqual(['c']);
    // (nothing changed: nothing written)
    expect(splitRecord(rec, was).put).toEqual([]);
  });

  it('leave a record kept whole, as before, as it is', () => {
    const rec = record([place('a', 1)]);
    expect(joinContents(rec, [])).toBe(rec);
  });
});
