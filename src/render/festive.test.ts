import { describe, expect, it } from 'vitest';
import { isGatehouse, isWall, isWallJoint, kindOf, type Building } from '../model/buildings';
import { wallsOf } from '../model/holidayDress';
import { festiveList, festivePlace } from './festive';
import { standingPlan } from './StandingBuildings';
import { buildBuildings3D } from './place3d/buildings3d';
import type { Place3DData } from './place3d/sceneData';

const ONE = { mx: 1, my: 1 };
const stand = (kind: string, more: Partial<Building> = {}): Building => ({ id: kind, x: 0, y: 0, ...kindOf(kind)!.shape, kind, ...more });

/** A wall with a gate, one of its towers dressed by hand, and a house by it. */
const town = (): Building[] => [
  stand('tower', { id: 't1', x: -40 }),
  stand('wall', { id: 'w1', x: -24, w: 26 }),
  stand('gatehouse', { id: 'g', x: 0 }),
  stand('wall', { id: 'w2', x: 24, w: 26 }),
  stand('tower', { id: 't2', x: 40, dress: 'back' }),
  stand('cottage', { id: 'c', x: 0, y: 30 }),
];
const byId = (list: readonly Building[]) => Object.fromEntries(list.map((b) => [b.id, b]));

describe('the walls while the lights are up', () => {
  it('are drawn dressed, all of them, and the map keeps its own', () => {
    const was = town();
    const kept = structuredClone(was);
    const seen = festiveList(was, ONE);
    expect(seen.map((b) => b.id)).toEqual(was.map((b) => b.id));
    for (const b of seen) expect(!!b.dress, b.id).toBe(isWall(b) || isWallJoint(b));
    expect(was).toEqual(kept);
    // (what has a dress of its own, and what has none to wear, is drawn as it is)
    expect(seen[4]).toBe(was[4]);
    expect(seen[5]).toBe(was[5]);
  });

  it('are not drawn again for a change that did not touch them', () => {
    const was = byId(town());
    const now = { ...was, c: { ...was.c, x: 3 } };
    const [a, b] = [festivePlace(was, () => ONE), festivePlace(now, () => ONE)];
    for (const id of ['t1', 'w1', 'g', 'w2', 't2']) expect(b[id], id).toBe(a[id]);
    expect(b.c).toBe(now.c);
    expect(festivePlace(was, () => ONE)).toBe(a);
    const houses = { c: was.c };
    expect(festivePlace(houses, () => ONE)).toBe(houses);
  });

  it('give a click the building of the map, and not the one drawn', () => {
    const was = byId(town());
    for (const f of standingPlan('a', Object.values(was), () => ONE, festivePlace(was, () => ONE))) {
      expect(f.b).toBe(was[f.b.id]);
      expect(!!f.drawn.dress, f.b.id).toBe(f.b.id !== 'c');
    }
  });

  it('are told apart one from another, wherever on the map they are', () => {
    // (a world whose cells are 1.9 km by 2.4 km: a town of it is a small part of one cell)
    const s = { mx: 1900, my: 2400 };
    const at = (x: number, y: number, mark: string) => town().map((b) => ({ ...b, id: mark + b.id, x: x + b.x / s.mx, y: y + b.y / s.my }));
    const two = [...at(1800, 1400, 'a'), ...at(1800.2, 1400, 'b')];
    const walls = wallsOf(two, s);
    expect(walls.map((w) => w.map((b) => b.id).sort())).toEqual([['ag', 'at1', 'at2', 'aw1', 'aw2'], ['bg', 'bt1', 'bt2', 'bw1', 'bw2']]);
  });

  it('are dressed in the 3D view by the same word', () => {
    const scene = { scale: ONE, worldTo3D: (x: number, y: number) => [x, y], heightAt: () => 0, buildings: town().filter((b) => !b.dress) } as unknown as Place3DData;
    expect(buildBuildings3D(scene).lamps.length).toBe(0);
    expect(buildBuildings3D({ ...scene, festive: true }).lamps.length).toBeGreaterThan(0);
    expect(scene.buildings.some((b) => b.dress)).toBe(false);
    expect(scene.buildings.some(isGatehouse)).toBe(true);
  });
});
