import { describe, expect, it } from 'vitest';
import { seenDoc, thingsThat } from './seen';
import { emptyDrawn, type DrawnDoc, type DrawnLine, type Stamp } from './types';

const stamp = (id: string, more: Partial<Stamp> = {}): Stamp => ({ id, art: 'castle', variant: 0, x: 10, y: 10, size: 5, ...more });
const line = (id: string, kind: DrawnLine['kind'], more: Partial<DrawnLine> = {}): DrawnLine => ({ id, kind, pts: [[0, 0], [9, 9]], width: 2, wind: 0, ...more });
const byId = <T extends { id: string }>(...list: T[]) => Object.fromEntries(list.map((v) => [v.id, v]));
const map = (more: Partial<DrawnDoc>, view: Partial<DrawnDoc['view']> = {}): DrawnDoc => {
  const d = emptyDrawn('x', 100, 100);
  return { ...d, ...more, view: { ...d.view, ...view } };
};

describe('what of a drawn map is shown', () => {
  it('is the map itself where nothing is put away', () => {
    const d = map({ stamps: byId(stamp('a')), lines: byId(line('r', 'river')) });
    expect(seenDoc(d)).toBe(d);
  });

  it('leaves out what is hidden, and what is secret only in the players’ view', () => {
    const stamps = byId(stamp('a'), stamp('b', { hidden: true }), stamp('c', { secret: true }));
    expect(Object.keys(seenDoc(map({ stamps })).stamps)).toEqual(['a', 'c']);
    expect(Object.keys(seenDoc(map({ stamps }, { players: true })).stamps)).toEqual(['a']);
    expect(thingsThat(map({ stamps }), (v) => v.secret)).toEqual([{ kind: 'stamp', id: 'c' }]);
  });

  it('puts out a layer and leaves the others the same tables, so that they need not be drawn anew', () => {
    const d = map({ stamps: byId(stamp('a')), lines: byId(line('r', 'river'), line('w', 'road'), line('s', 'route'), line('b', 'border')) }, { roads: false });
    const seen = seenDoc(d);
    expect(Object.keys(seen.lines)).toEqual(['r', 'b']);
    expect(seen.stamps).toBe(d.stamps);
    // (asked of the next state, with the same lines in it, it is the same table again)
    expect(seenDoc({ ...d, stamps: {} }).lines).toBe(seen.lines);
  });

  it('takes a place’s streets away with the place', () => {
    const d = map({ lines: byId(line('p.1', 'road', { place: 'p' }), line('w', 'road')) });
    const place = { id: 'p', hidden: true } as DrawnDoc['places'][string];
    expect(Object.keys(seenDoc({ ...d, places: { p: place } }).lines)).toEqual(['w']);
  });
});
