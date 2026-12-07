import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildingsOf, withBuildings, type Building } from '../model/buildings';
import { history } from '../model/history';
import { plotsOf, withPlots, type Plot } from '../model/plots';
import { emptyDocument, type DetailArea } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { duplicatePicked, mayStand, movePicked, nudgePicked, patchPicked, pickedBuildings, removePicked, turnInHand } from './buildingPick';

/*
 * What the Building tool has picked is changed, moved, turned, made again and taken away as one;
 * a house takes the plots that are its own with it.
 */

// (a world whose cell is 100 m, level and dry)
vi.mock('./Editor', () => ({
  editor: { model: { geo: { kmPerCellX: () => 0.1, kmPerCellY: 0.1, deltaX: (a: number, b: number) => b - a, wrapX: (x: number) => x }, heightAt: () => 100 }, rivers: null },
}));
vi.mock('../terrain/lakes', () => ({ isOpenWater: () => false }));

/** A point told in metres east and south of the place's corner. */
const at = (mx: number, my: number) => ({ x: 10 + mx / 100, y: 20 + my / 100 });
const metres = (p: { x: number; y: number }): [number, number] => [(p.x - 10) * 100, (p.y - 20) * 100];
const house = (id: string, mx: number, my: number, over: Partial<Building> = {}): Building => ({ id, ...at(mx, my), w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile', ...over });
const garden = (id: string, of: string, mx: number, my: number): Plot => ({ id, ...at(mx, my), w: 10, d: 20, rot: 0, use: 'garden', house: of });

/** A place 2 km across with the given buildings and plots, open in the editor; `pick`: the buildings picked. */
function place(buildings: Building[], plots: Plot[] = [], pick: string[] = buildings.map((b) => b.id)) {
  const bare = { id: 'a', name: 'A', x: 10, y: 20, w: 20, h: 20 } as unknown as DetailArea;
  const area = withPlots(withBuildings(bare, Object.fromEntries(buildings.map((b) => [b.id, b]))), Object.fromEntries(plots.map((p) => [p.id, p])));
  useDoc.setState({ doc: { ...emptyDocument(), areas: { a: area } } });
  useEditor.setState({ buildingMode: 'buildings', buildingPick: pick.map((id) => ({ area: 'a', id })) });
}
const b = (id: string) => buildingsOf(useDoc.getState().doc.areas.a)[id];
const p = (id: string) => plotsOf(useDoc.getState().doc.areas.a)[id];

beforeEach(() => history.clear());
afterEach(() => {
  history.clear();
  useDoc.setState({ doc: emptyDocument(), meta: null });
  useEditor.setState({ buildingPick: [] });
});

describe('the buildings picked', () => {
  it('are those of the pick that still stand, the first the one the options show', () => {
    place([house('h1', 0, 0), house('h2', 30, 0)], [], ['h2', 'gone', 'h1']);
    expect(pickedBuildings().map((x) => x.b.id)).toEqual(['h2', 'h1']);
  });

  it('are all given what is set for them: a block of houses roofed anew at a stroke', () => {
    place([house('h1', 0, 0), house('h2', 30, 0), house('h3', 60, 0)], [], ['h1', 'h2']);
    patchPicked({ cover: 'slate', kind: 'townhouse' }, 'kind');
    expect([b('h1').cover, b('h2').cover, b('h3').cover]).toEqual(['slate', 'slate', 'tile']);
    expect([b('h1').kind, b('h2').kind, b('h3').kind]).toEqual(['townhouse', 'townhouse', undefined]);
  });

  it('are not in one another’s way when moved together, and what stands about them is', () => {
    place([house('h1', 0, 0), house('h2', 10, 0), house('x', 40, 0)], [], ['h1', 'h2']);
    // (both a metre east: each where the other's edge was, and free; twenty metres east: into the third)
    expect(mayStand([house('h1', 1, 0), house('h2', 11, 0)])).toBeNull();
    expect(mayStand([house('h1', 20, 0), house('h2', 30.5, 0)])).toBe('overlap');
  });
});

describe('a house moved', () => {
  it('takes its own plots with it, and leaves another’s', () => {
    place([house('h1', 0, 0), house('h2', 40, 0)], [garden('g1', 'h1', 0, 15), garden('g2', 'h2', 40, 15)], ['h1']);
    movePicked([{ area: 'a', id: 'h1', ...at(5, -8) }], 'drag');
    expect(metres(b('h1'))).toEqual([expect.closeTo(5, 6), expect.closeTo(-8, 6)]);
    expect(metres(p('g1'))).toEqual([expect.closeTo(5, 6), expect.closeTo(7, 6)]);
    expect(metres(p('g2'))).toEqual([expect.closeTo(40, 6), expect.closeTo(15, 6)]);
  });

  it('turned, turns its plots about itself', () => {
    place([house('h1', 0, 0)], [garden('g1', 'h1', 0, 15)]);
    expect(turnInHand(Math.PI / 2)).toBe(true);
    expect(b('h1').rot).toBeCloseTo(Math.PI / 2, 9);
    // (the garden that lay 15 m south of it lies 15 m west of it, turned as it is)
    expect(metres(p('g1'))).toEqual([expect.closeTo(-15, 6), expect.closeTo(0, 6)]);
    expect(p('g1').rot).toBeCloseTo(Math.PI / 2, 9);
  });

  it('by the arrows goes a step, but not into what stands', () => {
    place([house('h1', 0, 0), house('x', 13, 0)], [], ['h1']);
    expect(nudgePicked(2, 0)).toBe(true);
    expect(metres(b('h1'))[0]).toBeCloseTo(2, 6);
    // (its end is now a metre from the other's: two metres more would be into it)
    expect(nudgePicked(2, 0)).toBe(false);
    expect(metres(b('h1'))[0]).toBeCloseTo(2, 6);
  });
});

describe('several picked', () => {
  it('are turned as one about their middle, each keeping its place among the rest', () => {
    place([house('h1', 0, 0), house('h2', 40, 0)]);
    expect(turnInHand(Math.PI / 2)).toBe(true);
    // (they stood 20 m west and east of their middle: now 20 m north and south of it)
    expect(metres(b('h1'))).toEqual([expect.closeTo(20, 6), expect.closeTo(-20, 6)]);
    expect(metres(b('h2'))).toEqual([expect.closeTo(20, 6), expect.closeTo(20, 6)]);
    expect(b('h1').rot).toBeCloseTo(Math.PI / 2, 9);
  });

  it('are not turned into what stands about them', () => {
    place([house('h1', 0, 0), house('h2', 40, 0), house('x', 20, 20)], [], ['h1', 'h2']);
    expect(turnInHand(Math.PI / 2)).toBe(false);
    expect(metres(b('h2'))).toEqual([expect.closeTo(40, 6), expect.closeTo(0, 6)]);
  });

  it('with none picked the turn is the next building’s', () => {
    place([house('h1', 0, 0)], [], []);
    useEditor.setState({ buildingShape: { ...useEditor.getState().buildingShape, rot: 0 } });
    turnInHand(-Math.PI / 12);
    expect(useEditor.getState().buildingShape.rot).toBeCloseTo((345 * Math.PI) / 180, 9);
    expect(b('h1').rot).toBe(0);
  });

  it('are taken away with their own plots; what is another’s stays, and nothing is picked', () => {
    place([house('h1', 0, 0), house('h2', 40, 0), house('h3', 80, 0)], [garden('g1', 'h1', 0, 15), garden('g3', 'h3', 80, 15), { ...garden('green', '', 40, 60), house: undefined }], ['h1', 'h2']);
    removePicked();
    expect(Object.keys(buildingsOf(useDoc.getState().doc.areas.a))).toEqual(['h3']);
    expect(Object.keys(plotsOf(useDoc.getState().doc.areas.a)).sort()).toEqual(['g3', 'green']);
    expect(useEditor.getState().buildingPick).toEqual([]);
  });
});

describe('a copy of what is picked', () => {
  it('stands beside it to the east with its own plots, is picked in its stead, and is of no settlement', () => {
    place([house('h1', 0, 0, { set: 'village-1', kind: 'cottage' }), house('h2', 12, 0)], [garden('g1', 'h1', 0, 15)]);
    expect(duplicatePicked()).toBe(2);
    const all = Object.values(buildingsOf(useDoc.getState().doc.areas.a));
    expect(all.length).toBe(4);
    const copies = useEditor.getState().buildingPick.map((r) => b(r.id));
    expect(copies.map((c) => c.id).some((id) => id === 'h1' || id === 'h2')).toBe(false);
    // (the two were 22 m from end to end: the copies stand 24 m east of them)
    expect(metres(copies[0])).toEqual([expect.closeTo(24, 6), expect.closeTo(0, 6)]);
    expect(metres(copies[1])).toEqual([expect.closeTo(36, 6), expect.closeTo(0, 6)]);
    expect(copies[0].kind).toBe('cottage');
    expect(copies[0].set).toBeUndefined();
    const gardens = Object.values(plotsOf(useDoc.getState().doc.areas.a));
    expect(gardens.length).toBe(2);
    const copy = gardens.find((g) => g.id !== 'g1')!;
    expect(copy.house).toBe(copies[0].id);
    expect(metres(copy)).toEqual([expect.closeTo(24, 6), expect.closeTo(15, 6)]);
  });

  it('stands to the south where there is no room to the east, and is not made where there is room on no side', () => {
    place([house('h1', 0, 0), house('x', 12, 0)], [], ['h1']);
    expect(duplicatePicked()).toBe(1);
    expect(metres(b(useEditor.getState().buildingPick[0].id))).toEqual([expect.closeTo(0, 6), expect.closeTo(9, 6)]);
    place([house('h1', 0, 0), house('e', 12, 0), house('s', 0, 9), house('w', -12, 0), house('n', 0, -9)], [], ['h1']);
    expect(duplicatePicked()).toBe(0);
    expect(Object.keys(buildingsOf(useDoc.getState().doc.areas.a)).length).toBe(5);
  });
});
