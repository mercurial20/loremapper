import { describe, expect, it } from 'vitest';
import { hasSecrets, playersDoc, setAside } from './secrets';
import { emptyDocument, type MapDocument, type MapLabel, type MapObject, type PathFeature, type Territory, type Vec2 } from './types';

const terr = (id: string, x0: number, y0: number, x1: number, y1: number, more: Partial<Territory> = {}): Territory =>
  ({ id, name: id, points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Vec2[], seed: [(x0 + x1) / 2, (y0 + y1) / 2], hidden: false, locked: false, ...more }) as Territory;
const border = (id: string, points: Vec2[], more: Partial<PathFeature> = {}): PathFeature => ({ id, kind: 'border', points, name: id, hidden: false, locked: false, ...more }) as PathFeature;
const withThings = (territories: Territory[], paths: PathFeature[], more: Partial<MapDocument> = {}): MapDocument => ({
  ...emptyDocument(),
  territories: Object.fromEntries(territories.map((t) => [t.id, t])),
  paths: Object.fromEntries(paths.map((p) => [p.id, p])),
  ...more,
});
/** A straight line as a run of points 10 cells apart. */
const line = (ax: number, ay: number, bx: number, by: number): Vec2[] => {
  const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 10));
  return Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n] as Vec2);
};

describe('what the map keeps from the players', () => {
  it('a map with no secret is the players’ map as it is', () => {
    const doc = withThings([terr('a', 0, 0, 100, 100)], [border('b', line(100, 0, 100, 100))]);
    expect(hasSecrets(doc)).toBe(false);
    expect(playersDoc(doc)).toBe(doc);
  });

  it('a secret thing is hidden from the players and left as it is for the master', () => {
    const o = { id: 'o', hidden: false, secret: true } as MapObject;
    const seen = { id: 'p', hidden: false } as MapObject;
    const l = { id: 'l', hidden: false, secret: true } as MapLabel;
    const doc = withThings([terr('a', 0, 0, 100, 100, { secret: true })], [border('road', line(0, 300, 100, 300), { kind: 'road', secret: true })], { objects: { o, p: seen }, labels: { l } });
    const kept = JSON.stringify(doc);
    const players = playersDoc(doc);
    expect(players.territories.a.hidden).toBe(true);
    expect(players.paths.road.hidden).toBe(true);
    expect(players.objects.o.hidden).toBe(true);
    expect(players.labels.l.hidden).toBe(true);
    // (what is not secret is the very same thing, so nothing drawn from it is drawn again)
    expect(players.objects.p).toBe(seen);
    expect(JSON.stringify(doc)).toBe(kept);
    expect(setAside(doc).secret.map((x) => x.kind + ':' + x.id).sort()).toEqual(['label:l', 'object:o', 'path:road', 'territory:a']);
    expect(setAside(players).hidden).toHaveLength(4);
  });

  it('a collection that holds no secret is passed on untouched', () => {
    const doc = withThings([terr('a', 0, 0, 100, 100, { secret: true })], [border('far', line(500, 0, 500, 100))]);
    const players = playersDoc(doc);
    expect(players.paths).toBe(doc.paths);
    expect(players.objects).toBe(doc.objects);
  });

  it('a secret realm’s own border goes; the border it shares with a known realm stays', () => {
    // known | secret | nothing: the line between the first two is the known realm's, the next one the secret's alone
    const doc = withThings(
      [terr('known', 0, 0, 100, 100), terr('secret', 100, 0, 200, 100, { secret: true })],
      [border('shared', line(100, 0, 100, 100)), border('own', line(200, 0, 200, 100)), border('elsewhere', line(600, 0, 600, 100))],
    );
    const players = playersDoc(doc);
    expect(players.paths.shared).toBe(doc.paths.shared);
    expect(players.paths.own.hidden).toBe(true);
    expect(players.paths.elsewhere).toBe(doc.paths.elsewhere);
  });

  it('a border between two secret realms goes', () => {
    const doc = withThings([terr('s1', 0, 0, 100, 100, { secret: true }), terr('s2', 100, 0, 200, 100, { secret: true })], [border('between', line(100, 0, 100, 100))]);
    expect(playersDoc(doc).paths.between.hidden).toBe(true);
  });

  it('a border round a secret land inside a known realm goes: it bounds nothing the players know', () => {
    const doc = withThings([terr('known', 0, 0, 300, 300), terr('inner', 100, 100, 200, 200, { secret: true })], [border('ring', [...line(100, 100, 200, 100), ...line(200, 110, 200, 200)])]);
    expect(playersDoc(doc).paths.ring.hidden).toBe(true);
  });

  it('of a border that runs past a secret realm and on past a known one, only the first stretch goes', () => {
    // one line along the south of both realms: under the secret one (x 0..200) and under the known one (x 200..400)
    const doc = withThings([terr('secret', 0, 0, 200, 100, { secret: true }), terr('known', 200, 0, 400, 100)], [border('south', line(0, 100, 400, 100))]);
    const players = playersDoc(doc);
    const south = players.paths.south;
    expect(south.hidden).toBe(false);
    expect(Object.keys(players.paths)).toEqual(['south']);
    const xs = south.points.map((q) => q[0]);
    expect(Math.min(...xs)).toBeGreaterThan(190);
    expect(Math.min(...xs)).toBeLessThan(210);
    expect(Math.max(...xs)).toBe(400);
  });

  it('a border cut in the middle is left as two pieces, the name with the first', () => {
    const doc = withThings(
      [terr('k1', 0, 0, 200, 100), terr('secret', 200, 0, 400, 100, { secret: true }), terr('k2', 400, 0, 600, 100)],
      [border('south', line(0, 100, 600, 100), { name: 'The Wall' })],
    );
    const players = playersDoc(doc);
    const pieces = Object.values(players.paths);
    expect(pieces.map((q) => q.id)).toEqual(['south', 'south~1']);
    expect(pieces.map((q) => q.name)).toEqual(['The Wall', '']);
    expect(Math.max(...pieces[0].points.map((q) => q[0]))).toBeLessThan(210);
    expect(Math.min(...pieces[1].points.map((q) => q[0]))).toBeGreaterThan(390);
  });

  it('a border that is hidden or secret itself is not looked at', () => {
    const doc = withThings([terr('secret', 0, 0, 100, 100, { secret: true })], [border('h', line(100, 0, 100, 100), { hidden: true }), border('s', line(0, 100, 100, 100), { secret: true })]);
    const players = playersDoc(doc);
    expect(players.paths.h).toBe(doc.paths.h);
    expect(players.paths.s.hidden).toBe(true);
  });
});
