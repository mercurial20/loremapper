import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import { riverCurve } from '../model/rivers';
import type { PathFeature } from '../model/types';
import { RiverField, riverDistance } from '../render/riverField';
import { TerrainModel } from './TerrainModel';
import { lakeChannels } from './lakeChannels';
import { isOpenWater, setLake } from './lakes';

function splitLake(branch = false) {
  const W = 32, model = new TerrainModel({ ...flatMap(32, 32), gridWidth: W, gridHeight: W, cellKm: 1, oceanFloor: 110 });
  const cells: number[] = [];
  const put = (x: number, y: number, h: number) => {
    const k = y * W + x;
    if (!cells.includes(k)) cells.push(k);
    model.height.ensureTile(0, 0)[y * model.TS + x] = h;
  };
  for (const x0 of [6, 12]) for (let x = x0; x <= x0 + 2; x++) for (let y = 14; y <= 16; y++) put(x, y, 90);
  for (let x = 9; x <= 11; x++) put(x, 15, 99.9);
  if (branch) {
    for (let x = 9; x <= 11; x++) for (let y = 6; y <= 8; y++) put(x, y, 90);
    for (let y = 9; y <= 14; y++) put(10, y, 99.9);
  }
  setLake(model, cells, 100);
  return { model, cells };
}

describe('lake channels', () => {
  it('connects pools across a flooded saddle lost by shore smoothing', () => {
    const { model, cells } = splitLake();
    expect(isOpenWater(model, 10.5, 15.5)).toBe(false);
    const links = lakeChannels(model, cells, []);
    expect(links).toHaveLength(1);
    const paths: Record<string, PathFeature> = {};
    links.forEach((points, i) => {
      expect(isOpenWater(model, ...points[0])).toBe(true);
      expect(isOpenWater(model, ...points.at(-1)!)).toBe(true);
      paths[i] = { id: `${i}`, kind: 'river', points, width: 0.008, physicalWidth: true, flow: points.map(() => 4), outlet: { kind: 'water' }, source: 'spring', color: '#4f86ad', style: 'solid', taper: false, name: '', hidden: false, locked: false };
    });
    const field = new RiverField(model);
    field.sync(paths);
    for (const points of links) for (const [x, y] of riverCurve(points)) if (!isOpenWater(model, x, y)) expect(riverDistance(field.grid, x, y, 0.35 / 250, 1 / 250)).toBeLessThan(1 / 250);
    // An open lake's existing across-course already supplies this connection.
    expect(lakeChannels(model, cells, links.map((p) => riverCurve(p)))).toEqual([]);
  });

  it('connects a branched basin with only the missing links', () => {
    const { model, cells } = splitLake(true);
    const links = lakeChannels(model, cells, []);
    expect(links).toHaveLength(2);
    expect(lakeChannels(model, cells, [riverCurve(links[0])])).toHaveLength(1);
    expect(lakeChannels(model, cells, links.map((p) => riverCurve(p)))).toEqual([]);
  });

  it('does not add a channel inside an unbroken lake', () => {
    const { model, cells } = splitLake();
    setLake(model, cells, 120);
    expect(lakeChannels(model, cells, [])).toEqual([]);
  });
});
