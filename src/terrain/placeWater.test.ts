import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import type { DetailArea, PathFeature, WaterSource } from '../model/types';
import { packWater, unpackWater } from '../persistence/placeWater';
import { AreaLand } from './areaLand';
import { FlowState, sampleWater } from './flowGrid';
import { placeWater } from './placeWater';
import { TerrainModel } from './TerrainModel';
import { lakeLinks } from './waterLinks';

function valley(width = 0.085) {
  const world = new TerrainModel({ ...flatMap(256, 256), gridWidth: 256, gridHeight: 256, cellKm: 1 });
  world.height.loadFull(Float32Array.from({ length: world.W * world.H }, (_, k) => 200 - Math.floor(k / world.W) * 2));
  const area: DetailArea = { id: 'a', name: 'Valley', kind: 'relief', x: 48, y: 48, w: 5, h: 5, cells: 5120, lattice: 1024, createdAt: 1 };
  const land = new AreaLand(world, area);
  const r: PathFeature = {
    id: 'r', kind: 'river', name: 'Inlet', points: [[50.5, 40.5], [50.5, 60.5]], width, flow: [350, 350],
    physicalWidth: true, color: '#4f86ad', style: 'solid', taper: false, hidden: false, locked: false,
  };
  land.bake({ r });
  land.syncRivers({ r });
  return { land, r, area };
}

describe('water over a place', () => {
  it('feeds a crossing river only upstream, on a bounded grid without opening the metre tiles', () => {
    const { land, r } = valley();
    const grid = placeWater(land, { r }, {});
    expect(grid.w * grid.cellM).toBeCloseTo(5000);
    expect(grid.w).toBeLessThan(land.nx);
    expect(land.heldTiles).toBe(0);
    expect([...grid.feeds.keys()].every((k) => k < 4 * grid.w && !grid.drains[k])).toBe(true);
    expect([...grid.feeds.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(350);
    const state = new FlowState(grid);
    const start = state.volume;
    for (let i = 0; i < 50; i++) state.step();
    expect(state.left).toBeGreaterThan(0);
    expect(state.volume).toBeCloseTo(start + 350 * state.seconds - state.left, 5);
    const picture = state.picture();
    expect(picture.every(Number.isFinite)).toBe(true);
    const saved = packWater(land, { ...grid, data: picture, seconds: state.seconds, volume: state.volume, inflow: 350, outflow: 0 });
    const frame = unpackWater(land, JSON.parse(JSON.stringify(saved)))!;
    expect(frame.seconds).toBe(state.seconds);
    expect(frame.volume / state.volume).toBeCloseTo(1, 6);
    expect(sampleWater(frame, 0.5, 0.5, 93)?.speed).toBeGreaterThan(0);
    expect(sampleWater(frame, 0.5, 0.5, 110)).toBeNull();
    expect(sampleWater(frame, 0.2, 0.5, 93)).toBeNull();
    expect(unpackWater(land, { ...saved, data: 'broken!' })).toBeNull();
    expect(unpackWater(land, { ...saved, nx: 1e7 })).toBeNull();
    land.dispose();
  });

  it('adds a tributary upstream of the place, without counting a local join twice', () => {
    const { land, r } = valley();
    const upstream: PathFeature = { ...r, id: 'upstream', points: [[45, 40], [50.5, 44.5]], flow: [4, 9], outlet: { kind: 'path', id: 'r', t: 0.2 } };
    const local: PathFeature = { ...r, id: 'local', points: [[49, 49], [50.5, 50.5]], flow: [3, 3], outlet: { kind: 'path', id: 'r', t: 0.5 } };
    const paths = { r, upstream, local };
    land.syncRivers(paths);
    const grid = placeWater(land, paths, {});
    expect([...grid.feeds.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(350 + 9 + 3);
    land.dispose();
  });

  it('keeps the bed connected for a stream narrower than one water cell', () => {
    const { land, r } = valley(0.0045);
    const grid = placeWater(land, { r: { ...r, flow: [1, 1] } }, {});
    const flow = new FlowState(grid);
    expect(flow.volume).toBeGreaterThan(0);
    for (let y = 1; y < grid.h - 1; y++) expect(flow.depth[y * grid.w + grid.w / 2]).toBeGreaterThan(0);
    land.dispose();
  });

  it('does not feed the same spring twice, or supply a hidden river', () => {
    const { land, r: path } = valley();
    const s: WaterSource = { id: 's', name: '', at: [50.5, 49], q: 7, widthM: null, aridity: null, made: { lakes: [], end: 'river' }, locked: false };
    const r: PathFeature = { ...path, source: s.id, points: [s.at, path.points[1]], flow: [7, 20] };
    land.syncRivers({ r });
    const water = placeWater(land, { r }, { s });
    expect([...water.feeds.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(7);
    const hidden = placeWater(land, { r: { ...r, hidden: true } }, { s });
    expect(hidden.feeds.size).toBe(0);
    expect(new FlowState(hidden).volume).toBe(0);
    land.dispose();
  });

  it('connects a local pond to a river that crosses it between distant control points', () => {
    const { land, r } = valley();
    const [x, y] = land.toArea(50.5, 50.5).map(Math.floor);
    const cells = [y * land.nx + x, y * land.nx + x - 1];
    const links = lakeLinks(land.model, { r }, cells, land);
    expect(links.inflows).toEqual([r]);
    expect(links.outflows).toEqual([r]);
    expect(links.kind).toBe('open');
    const edge = { ...r, points: [[0.5, 20], [0.5, 30]] as PathFeature['points'] };
    expect(lakeLinks(land.model, { edge }, [30 * land.nx + land.nx - 1]).kind).toBe('still');
    land.dispose();
  });
});
