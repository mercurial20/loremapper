import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import { alongCurve, riverCurve } from '../model/rivers';
import type { PathFeature, Vec2 } from '../model/types';
import { setLake } from './lakes';
import { riverSnapAt, snapRiver } from './riverSnap';
import { TerrainModel } from './TerrainModel';

const river = (id: string, points: Vec2[], width: number, outlet?: PathFeature['outlet']): PathFeature => ({
  id,
  kind: 'river',
  points,
  width,
  color: '#4f86ad',
  style: 'solid',
  taper: true,
  name: '',
  hidden: false,
  locked: false,
  ...(outlet ? { outlet } : {}),
});

/** Land rising from a sea in the west (x < 400), 0.5 m per cell. */
function coast() {
  const model = new TerrainModel({ ...flatMap(100, 100, 'standard'), seaLevel: 0 });
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = (x - 400) * 0.5;
  return model;
}

describe('river snapping', () => {
  it('pulls a mouth near the sea onto the shore', () => {
    const model = coast();
    const s = snapRiver(model, {}, [
      [600, 500],
      [500, 510],
      [408, 520],
    ], 16);
    expect(s.outlet).toEqual({ kind: 'water' });
    const end = s.points[s.points.length - 1];
    expect(Math.abs(end[0] - 400)).toBeLessThan(0.6);
  });

  it('turns around a river drawn from its mouth upstream, and cuts a course drawn on into the sea', () => {
    const model = coast();
    const s = snapRiver(model, {}, [
      [380, 500],
      [450, 500],
      [600, 520],
    ], 16);
    expect(s.outlet).toEqual({ kind: 'water' });
    expect(s.points[0]).toEqual([600, 520]);
    const end = s.points[s.points.length - 1];
    expect(end[0]).toBeGreaterThan(399);
    expect(end[0]).toBeLessThan(401);
  });

  it('ends a river at the shore of a lake', () => {
    const model = coast();
    // a lake at 160 m over a hollow around (700, 500)
    const cells: number[] = [];
    for (let y = 480; y < 520; y++)
      for (let x = 680; x < 720; x++) {
        model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = 120;
        cells.push(y * model.W + x);
      }
    setLake(model, cells, 160);
    const s = snapRiver(model, {}, [
      [700, 300],
      [700, 400],
      [700, 495],
    ], 16);
    expect(s.outlet).toEqual({ kind: 'water' });
    const end = s.points[s.points.length - 1];
    expect(end[1]).toBeGreaterThan(477);
    expect(end[1]).toBeLessThan(482);
  });

  it('makes a river ending near another river its tributary, joining along its flow', () => {
    const model = coast();
    const main = river('main', [
      [900, 300],
      [700, 400],
      [500, 450],
    ], 4);
    const at = riverSnapAt(model, { main }, [702, 392], 16);
    expect(at?.kind).toBe('path');
    const s = snapRiver(model, { main }, [
      [800, 150],
      [720, 300],
      [705, 390],
    ], 16);
    expect(s.outlet?.kind).toBe('path');
    if (s.outlet?.kind !== 'path') return;
    const { at: join, dir } = alongCurve(riverCurve(main.points), s.outlet.t);
    const end = s.points[s.points.length - 1];
    expect(Math.hypot(end[0] - join[0], end[1] - join[1])).toBeLessThan(1e-6);
    // drawn points close to the join are dropped, so the last stretch has no tight bend
    const prev = s.points[s.points.length - 2];
    expect(Math.hypot(end[0] - prev[0], end[1] - prev[1])).toBeGreaterThan(16);
    expect(dir[0]).toBeLessThan(0);
  });

  it('joins another river where a river drawn on across it meets it: rivers do not cross', () => {
    const model = coast();
    const main = river('main', [
      [900, 300],
      [700, 400],
      [500, 450],
    ], 4);
    // drawn from the hills in the north-east, over the main river and on down to the sea
    const s = snapRiver(model, { main }, [
      [800, 150],
      [740, 330],
      [690, 520],
      [600, 700],
    ], 16);
    expect(s.outlet?.kind).toBe('path');
    if (s.outlet?.kind !== 'path') return;
    expect(s.outlet.id).toBe('main');
    const { at: join } = alongCurve(riverCurve(main.points), s.outlet.t);
    const end = s.points[s.points.length - 1];
    expect(Math.hypot(end[0] - join[0], end[1] - join[1])).toBeLessThan(1e-6);
    // nothing of it lies beyond the river it joined
    expect(Math.max(...s.points.map((p) => p[1]))).toBeLessThan(420);
  });

  it('turns a river drawn on through a lake into one flowing in and one flowing out', () => {
    const model = coast();
    const cells: number[] = [];
    for (let y = 480; y < 520; y++)
      for (let x = 680; x < 720; x++) {
        model.height.ensureTile((x / 256) | 0, (y / 256) | 0)[(y % 256) * 256 + (x % 256)] = 120;
        cells.push(y * model.W + x);
      }
    setLake(model, cells, 160);
    const s = snapRiver(model, {}, [
      [700, 300],
      [700, 450],
      [700, 560],
      [690, 700],
    ], 8);
    expect(s.outlet).toEqual({ kind: 'water' });
    expect(s.points[s.points.length - 1][1]).toBeLessThan(482);
    expect(s.more?.length).toBe(1);
    const out = s.more![0];
    expect(out.points[0][1]).toBeGreaterThan(518);
    expect(out.points[out.points.length - 1]).toEqual([690, 700]);
  });
});
