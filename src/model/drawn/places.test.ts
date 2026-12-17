import { describe, expect, it } from 'vitest';
import type { Building } from '../buildings';
import { applyPatch, changeOf } from './changes';
import { PLAIN_WISH, type DrawnDoc, type DrawnLine, type DrawnPlace } from './types';
import { movedPlace, placeAt, readPlaces, streetsOf, withoutPlace, withPlace } from './places';

const house = (id: string, x: number, y: number): Building => ({ id, x, y, w: 9, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' });
const place = (id: string, more: Partial<DrawnPlace> = {}): DrawnPlace => ({ ...PLAIN_WISH, id, name: id, x: 0, y: 0, w: 400, h: 300, seed: 1, buildings: [house(`${id}h`, 50, 60)], plots: [], ...more }) as DrawnPlace;
const street = (id: string, of?: string): DrawnLine => ({ id, kind: 'road', pts: [[0, 0], [100, 0]], width: 5, wind: 0, ...(of ? { place: of } : {}) });
const doc = (places: DrawnPlace[], lines: DrawnLine[]) => ({ places: Object.fromEntries(places.map((p) => [p.id, p])), lines: Object.fromEntries(lines.map((l) => [l.id, l])) }) as unknown as DrawnDoc;

describe('settlements of a drawn map', () => {
  it('reads those of the first format: streets kept in the settlement become lines of the map', () => {
    const { streets: _none, ...old } = { ...place('a'), streets: undefined };
    const raw = { places: { a: { ...old, form: undefined, faith: undefined, streets: [{ pts: [[1, 2], [3, 4]], width: 4, main: true }] } }, lines: { r: street('r') } };
    for (const k of ['form', 'faith'] as const) delete (raw.places.a as Record<string, unknown>)[k];
    const read = readPlaces(raw as never);
    expect(read.places.a).not.toHaveProperty('streets');
    expect(read.places.a.form).toBe(PLAIN_WISH.form);
    expect(read.places.a.faith).toBe(PLAIN_WISH.faith);
    expect(read.places.a.buildings).toHaveLength(1);
    expect(Object.values(read.lines).filter((l) => l.place === 'a')).toMatchObject([{ kind: 'road', width: 4, main: true, pts: [[1, 2], [3, 4]] }]);
    expect(read.lines.r).toEqual(street('r'));
    // (and what is read once reads the same again)
    expect(readPlaces(read)).toEqual(read);
  });

  it('keeps old steppe camps mobile without rebuilding hand-edited houses or changing new towns', () => {
    const buildings = [{ ...house('v.1', 8, 20), kind: 'yurt' }, house('mine', 22, 2)];
    const a = place('a', { buildings, settled: [
      { ...PLAIN_WISH, id: 'v', seed: 2, what: 'village', culture: 'auto' },
      { ...PLAIN_WISH, id: 't', seed: 1, what: 'town', culture: 'nomad' },
      { ...PLAIN_WISH, id: 's', seed: 3, what: 'village', culture: 'auto' },
    ] });
    const old = readPlaces({ places: { a }, lines: {}, format: 4 }).places.a;
    expect(old.settled.map((s) => s.what)).toEqual(['aul', 'orda', 'village']);
    expect(old.what).toBe('orda');
    expect(old.buildings).toEqual(buildings);
    const current = readPlaces({ places: { a }, lines: {}, format: 5 }).places.a;
    expect(current.settled.map((s) => s.what)).toEqual(['village', 'town', 'village']);
  });

  it('puts a new plan in the stead of the old with its streets, and leaves the country roads', () => {
    const d = doc([place('a')], [street('s1', 'a'), street('s2', 'a'), street('r')]);
    const next = withPlace(d, place('a', { name: 'b' }), [street('s3', 'a')]);
    expect(Object.keys(next.lines).sort()).toEqual(['r', 's3']);
    expect(streetsOf(withPlace(d, place('a', { name: 'b' })), 'a')).toHaveLength(2);
    expect(Object.keys(withoutPlace(next, 'a').lines)).toEqual(['r']);
    expect(withoutPlace(next, 'a').places).toEqual({});
  });

  it('tells the smaller of two settlements one within another', () => {
    const d = doc([place('a'), place('b', { x: 20, y: 20, w: 60, h: 60 })], []);
    expect(placeAt(d, 30, 30)?.id).toBe('b');
    expect(placeAt(d, 200, 200)?.id).toBe('a');
    expect(placeAt(d, 900, 200)).toBeNull();
  });

  it('moves a settlement with its houses and the ground drawn for it', () => {
    const p = movedPlace(place('a', { settled: [{ ...PLAIN_WISH, id: 'a', seed: 1, ground: { built: [[[0, 0], [10, 0], [10, 10]]], fields: [], centre: [5, 5] } }] }), 100, -20);
    expect([p.x, p.y, p.buildings[0].x, p.buildings[0].y]).toEqual([100, -20, 150, 40]);
    expect(p.settled[0].ground).toEqual({ built: [[[100, -20], [110, -20], [110, -10]]], fields: [], centre: [105, -15] });
  });

  it('tells the painters of one changed house by itself, and they paint no more than its ground anew', () => {
    const many = Array.from({ length: 200 }, (_, i) => house(`h${i}`, 100 + (i % 20) * 15, 100 + Math.floor(i / 20) * 12));
    const a = { ...doc([place('a', { buildings: many })], []), ground: [], cover: [], stamps: {}, labels: {}, biomes: {}, view: {} } as unknown as DrawnDoc;
    const b = withPlace(a, { ...a.places.a, buildings: many.map((h) => (h.id === 'h7' ? { ...h, x: h.x + 3 } : h)) });
    const { patch, boxes, all } = changeOf(a, b);
    expect(all).toBe(false);
    expect(JSON.stringify(patch).length).toBeLessThan(1500);
    expect(applyPatch(a, structuredClone(patch))).toEqual(b);
    expect(boxes.length).toBeGreaterThan(0);
    for (const q of boxes) expect(q.x1 - q.x0).toBeLessThan(80);
  });
});
