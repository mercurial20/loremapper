import { beforeEach, describe, expect, it } from 'vitest';
import { emptyDrawn, type DrawnDoc } from '../../model/drawn/types';
import { picksOf, useDrawn } from '../../store/drawn';
import { areaOf, duplicatePicked, movedThings, pickAll, pickEverything, removePicked, turnPicked, writeRealm } from './edit';

const S = useDrawn.getState;
const map = (): DrawnDoc => ({
  ...emptyDrawn('x', 1000, 1000),
  stamps: { a: { id: 'a', art: 'castle', variant: 0, x: 10, y: 10, size: 5 }, b: { id: 'b', art: 'castle', variant: 0, x: 20, y: 10, size: 5, locked: true } },
  lines: { k: { id: 'k', kind: 'border', closed: true, width: 1, wind: 0, pts: [[0, 0], [100, 0], [100, 100], [0, 100]] } },
});

describe('several things picked on a drawn map', () => {
  beforeEach(() => S().open(map()));

  it('are picked all at once, but not those locked or hidden', () => {
    S().apply('', (d) => ({ ...d, stamps: { ...d.stamps, c: { ...d.stamps.a, id: 'c', hidden: true } } }));
    pickEverything();
    expect(picksOf(S()).map((p) => p.id).sort()).toEqual(['a', 'k']);
  });

  it('are deleted in one step, and what is locked stays', () => {
    pickAll([{ kind: 'stamp', id: 'a' }, { kind: 'stamp', id: 'b' }, { kind: 'line', id: 'k' }]);
    removePicked();
    expect(Object.keys(S().doc!.stamps)).toEqual(['b']);
    expect(S().doc!.lines).toEqual({});
    S().undo();
    expect(Object.keys(S().doc!.stamps)).toEqual(['a', 'b']);
  });

  it('are forgotten as several once another thing is picked', () => {
    pickAll([{ kind: 'stamp', id: 'a' }, { kind: 'stamp', id: 'b' }]);
    S().set({ pick: { kind: 'line', id: 'k' } });
    expect(picksOf(S())).toEqual([{ kind: 'line', id: 'k' }]);
  });

  it('are turned and copied; the copies are picked', () => {
    pickAll([{ kind: 'stamp', id: 'a' }, { kind: 'line', id: 'k' }]);
    expect(turnPicked(Math.PI / 12)).toBe(true);
    expect(S().doc!.stamps.a.rot).toBeCloseTo(Math.PI / 12);
    duplicatePicked();
    expect(Object.keys(S().doc!.stamps)).toHaveLength(3);
    expect(picksOf(S()).every((p) => p.id !== 'a' && p.id !== 'k')).toBe(true);
  });
});

describe('a realm', () => {
  beforeEach(() => S().open(map()));

  it('has its name go with it', () => {
    writeRealm(S().doc!.lines.k);
    const [l] = Object.values(S().doc!.labels);
    expect([l.of, l.x, l.y]).toEqual(['k', 50, 50]);
    const d = movedThings(S().doc!, [{ kind: 'line', id: 'k' }], 10, 5);
    expect([d.labels[l.id].x, d.labels[l.id].y]).toEqual([60, 55]);
    pickAll([{ kind: 'line', id: 'k' }]);
    removePicked();
    expect(S().doc!.labels).toEqual({});
  });

  it('has the ground its border holds', () => {
    expect(areaOf(map().lines.k.pts)).toBe(10000);
  });
});
