import { describe, expect, it } from 'vitest';
import { autoNameSize, joinRealm, leaveRealm, namedPieces, patchTerritory, realmList, realmPieces } from './realms';
import type { Territory } from './types';

const terr = (id: string, over: Partial<Territory> = {}): Territory => ({
  id,
  name: id,
  type: 'kingdom',
  points: [
    [0, 0],
    [10, 0],
    [0, 10],
  ],
  color: '#111111',
  fillOpacity: 0.2,
  borderColor: '#000000',
  borderStyle: 'solid',
  borderWidth: 2,
  showLabel: true,
  labelSize: 20,
  labelPos: null,
  description: '',
  hidden: false,
  locked: false,
  ...over,
});

const map = (...ts: Territory[]) => Object.fromEntries(ts.map((t) => [t.id, t]));
let n = 0;
const newRealm = () => `realm-${++n}`;

describe('realms of several pieces', () => {
  it('a piece that joins takes the realm’s name and colours and keeps its own name on the map', () => {
    const ts = map(terr('main', { name: 'Khanate', color: '#aa0000' }), terr('isle', { showLabel: false, labelSize: 7, labelPos: [3, 4], points: [[50, 50], [60, 50], [50, 60]] }));
    const out = joinRealm(ts, ['isle'], 'main', newRealm);
    expect(out.isle.realm).toBeTruthy();
    expect(out.isle.realm).toBe(out.main.realm);
    expect(out.isle).toMatchObject({ name: 'Khanate', color: '#aa0000', autoName: true, labelSize: 7, labelPos: [3, 4] });
    expect(out.main.autoName).toBeUndefined();
    expect(out.isle.points).toBe(ts.isle.points);
    expect(realmPieces(out, out.isle).map((t) => t.id).sort()).toEqual(['isle', 'main']);
    // what was given stays as it was
    expect(ts.isle.realm).toBeUndefined();
  });

  it('a change to what realms share reaches every piece; the rest stays with the piece', () => {
    let ts = joinRealm(map(terr('a'), terr('b'), terr('c'), terr('other')), ['b', 'c'], 'a', newRealm);
    ts = patchTerritory(ts, 'b', { name: 'Empire', borderStyle: 'dashed', showLabel: false, labelSize: 99 });
    expect([ts.a.name, ts.b.name, ts.c.name, ts.other.name]).toEqual(['Empire', 'Empire', 'Empire', 'other']);
    expect([ts.a.borderStyle, ts.c.borderStyle, ts.other.borderStyle]).toEqual(['dashed', 'dashed', 'solid']);
    expect([ts.a.showLabel, ts.b.showLabel, ts.c.showLabel]).toEqual([true, false, true]);
    expect([ts.a.labelSize, ts.b.labelSize]).toEqual([20, 99]);
    // a change that touches nothing shared leaves the other pieces the very same objects
    const moved = patchTerritory(ts, 'b', { labelPos: [1, 1] });
    expect(moved.a).toBe(ts.a);
    expect(moved.c).toBe(ts.c);
  });

  it('a territory with no realm changes alone', () => {
    const ts = patchTerritory(map(terr('a'), terr('b')), 'a', { name: 'X' });
    expect([ts.a.name, ts.b.name]).toEqual(['X', 'b']);
  });

  it('a piece taken out stands alone and looks as before; a realm of one piece is no realm', () => {
    const joined = joinRealm(map(terr('a', { name: 'Realm' }), terr('b'), terr('c')), ['b', 'c'], 'a', newRealm);
    const two = leaveRealm(joined, ['c']);
    expect(two.c.realm).toBeUndefined();
    expect(two.c.name).toBe('Realm');
    expect(two.a.realm).toBe(two.b.realm);
    const none = leaveRealm(two, ['b']);
    expect([none.a.realm, none.b.realm, none.c.realm]).toEqual([undefined, undefined, undefined]);
    expect('realm' in none.a).toBe(false);
  });

  it('a piece moved from one realm to another leaves the first tidy', () => {
    let ts = joinRealm(map(terr('a'), terr('a2'), terr('b', { name: 'B' }), terr('b2')), ['a2'], 'a', newRealm);
    ts = joinRealm(ts, ['b2'], 'b', newRealm);
    ts = joinRealm(ts, ['a2'], 'b', newRealm);
    expect(ts.a.realm).toBeUndefined();
    expect(realmPieces(ts, ts.b).map((t) => t.id).sort()).toEqual(['a2', 'b', 'b2']);
    expect(ts.a2.name).toBe('B');
  });

  it('lists every realm once', () => {
    const ts = joinRealm(map(terr('a'), terr('lone'), terr('a2'), terr('a3')), ['a2', 'a3'], 'a', newRealm);
    expect(realmList(ts).map((r) => [r.piece.id, r.pieces])).toEqual([
      ['a', 3],
      ['lone', 1],
    ]);
  });
});

/** A square of side `s` with its corner at x, y. */
const sq = (x: number, y: number, s: number): [number, number][] => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
];
const piece = (id: string, x: number, y: number, s: number, over: Partial<Territory> = {}) => terr(id, { name: 'Khanate', realm: 'k', autoName: true, points: sq(x, y, s), ...over });

describe('names of far pieces', () => {
  // a map 1000 across: "far" is 2.5 % of its diagonal, about 35
  const main = terr('main', { name: 'Khanate', realm: 'k', points: sq(0, 0, 300) });
  const corner = terr('corner', { points: sq(990, 990, 10), showLabel: false });
  const names = (...ts: Territory[]) => [...namedPieces(map(main, corner, ...ts))].sort();

  it('a territory on its own goes by its switch', () => {
    expect([...namedPieces(map(terr('a'), terr('b', { showLabel: false }), terr('c', { hidden: true })))]).toEqual(['a']);
  });

  it('an island by the shore has no name; a far one has', () => {
    expect(names(piece('near', 310, 100, 10), piece('far', 600, 100, 10))).toEqual(['far', 'main']);
  });

  it('a group of far islands carries one name, on the largest', () => {
    expect(names(piece('small', 600, 100, 6), piece('big', 620, 100, 20), piece('next', 650, 110, 8), piece('alone', 600, 600, 5))).toEqual(['alone', 'big', 'main']);
  });

  it('an island that another realm lies closer to is named', () => {
    const rival = terr('rival', { showLabel: false, points: sq(300, 310, 100) });
    // 20 from its own land either way; the rival 10 from the first only
    expect(names(rival, piece('theirs?', 320, 290, 10), piece('ours', 320, 100, 10))).toEqual(['main', 'theirs?']);
  });

  it('a name set by hand counts: always shown, never shown', () => {
    expect(names(piece('shown', 310, 100, 10, { autoName: false, showLabel: true }), piece('silent', 600, 100, 10, { autoName: false, showLabel: false }))).toEqual(['main', 'shown']);
    // a far island beside one named by hand needs no name of its own
    expect(names(piece('hand', 600, 100, 10, { autoName: false, showLabel: true }), piece('beside', 615, 100, 5))).toEqual(['hand', 'main']);
  });

  it('with every piece naming itself the largest carries the name', () => {
    expect([...namedPieces(map(piece('a', 0, 0, 100), piece('b', 105, 0, 10), corner))]).toEqual(['a']);
  });

  it('a piece taken out of its realm shows its name', () => {
    const out = leaveRealm(map(main, piece('a', 310, 0, 10), piece('b', 330, 0, 10)), ['a']);
    expect(out.a).toMatchObject({ showLabel: true });
    expect('autoName' in out.a).toBe(false);
  });

  it('sizes a far name by its piece, within sight of the main name', () => {
    expect(autoNameSize(sq(0, 0, 50), 100)).toBeCloseTo(45);
    expect(autoNameSize(sq(0, 0, 2), 100)).toBe(12);
    expect(autoNameSize(sq(0, 0, 500), 100)).toBe(60);
  });
});
