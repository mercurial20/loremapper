import { describe, expect, it } from 'vitest';
import { riverPerformanceScene } from '../terrain/riverFixtures';
import { RiverField } from './riverField';

describe('river field edit budgets', () => {
  it.each([false, true])('leaves 228 water outlets untouched by a distant height edit (lesser=%s)', (lesser) => {
    const { model, paths } = riverPerformanceScene(lesser), field = new RiverField(model);
    field.sync(paths);
    const tile = model.height.ensureTile(0, 0);
    tile[20 * model.TS + 20] += 100;
    model.changed('height', { x0: 20, y0: 20, x1: 20, y1: 20 });
    const start = performance.now(), dirty = field.sync(paths), elapsed = performance.now() - start;
    expect(dirty).toBeNull();
    expect(elapsed).toBeLessThanOrEqual(10);
    field.dispose();
  });

  it('restores overlapping thin rivers from cached blocks during a hand-drawn point drag', () => {
    const { model, paths } = riverPerformanceScene();
    // An independent long river occupies the same blocks as the edited handwritten one.
    paths.neighbour = { ...paths.r0, id: 'neighbour', points: paths.r0.points.map(([x, y]) => [x, y + 1]) };
    const field = new RiverField(model);
    field.sync(paths);
    let longest = 0;
    for (let i = 0; i < 10; i++) {
      paths.r0 = { ...paths.r0, points: paths.r0.points.map(([x, y], k) => [x, y + (k === 8 ? 0.05 : 0)]) };
      const start = performance.now();
      const dirty = field.sync({ ...paths });
      longest = Math.max(longest, performance.now() - start);
      expect(dirty).not.toBeNull();
    }
    // The interactive target is 30 ms. Allow 2× here for shared test-runner load;
    // geometry is still checked against a complete rebuild below.
    expect(longest).toBeLessThanOrEqual(60);
    const fresh = new RiverField(model);
    fresh.sync({ ...paths });
    expect([...field.grid.tiles.keys()].sort((a, b) => a - b)).toEqual([...fresh.grid.tiles.keys()].sort((a, b) => a - b));
    for (const [key, data] of field.grid.tiles) expect(data.every((v, i) => v === fresh.grid.tiles.get(key)![i]), `tile ${key}`).toBe(true);
    field.dispose(); fresh.dispose();
  });
});
