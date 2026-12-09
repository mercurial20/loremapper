import { describe, expect, it } from 'vitest';
import { drawnAt } from '../drawnHeight';
import { NO_LAND, Pyramid } from './pyramid';
import { FINE_TS, fineAt, fineTile, levelFor, levelZoom, rugged, type FineWorld } from './shore';

/*
 * A map of 64 × 64 cells: an island, a cone 120 m high and 18 cells in radius about (30.3, 33.7),
 * in a sea 40 m deep, with a low bar off its east shore; the sea's level at 0.
 */
const W = 64;
const cells = new Float32Array(W * W);
for (let j = 0; j < W; j++)
  for (let i = 0; i < W; i++) {
    const cone = (120 * (18 - Math.hypot(i + 0.5 - 30.3, j + 0.5 - 33.7))) / 18;
    const bar = 6 - 3 * Math.hypot((i + 0.5 - 52) / 1.5, (j + 0.5 - 30) / 4);
    cells[j * W + i] = Math.max(-40, cone, bar);
  }
const clamp = (v: number) => Math.max(0, Math.min(W - 1, v));
const world: FineWorld = { at: (i, j) => cells[clamp(j) * W + clamp(i)], W, sea: 0, seed: 7.5, cellM: 100 };

describe('the levels', () => {
  it('are picked by the zoom: a fine cell one to two pixels broad', () => {
    expect([1, 2, 3, 4, 5, 60, 1e6].map(levelFor)).toEqual([0, 0, 1, 1, 2, 5, 10]);
    for (const zoom of [3, 7, 20, 60, 500]) {
      const px = zoom / 2 ** levelFor(zoom);
      expect(px).toBeGreaterThan(1);
      expect(px).toBeLessThanOrEqual(2);
    }
    expect(levelZoom(5)).toBe(64);
  });
});

describe('a tile of fine land', () => {
  it('is the same whenever it is made', () => {
    expect(fineTile(world, 3, 0, 1)).toEqual(fineTile(world, 3, 0, 1));
  });

  it('holds at each fine cell what that place of the world is given by itself', () => {
    for (const [level, tx, ty] of [[1, 0, 0], [3, 1, 1], [5, 6, 7], [8, 60, 55]]) {
      const t = fineTile(world, level, tx, ty);
      const n = 2 ** level;
      let worst = 0;
      for (const [i, j] of [[0, 0], [255, 255], [17, 201], [128, 3], [77, 77], [254, 1]]) {
        const own = fineAt(world, level, (tx * FINE_TS + i + 0.5) / n, (ty * FINE_TS + j + 0.5) / n);
        worst = Math.max(worst, Math.abs(t[j * FINE_TS + i] - own));
      }
      // (to a millimetre: the two sum the same things in another order)
      expect(worst).toBeLessThan(1e-3);
    }
  });

  it('never moves the broad land: a level differs from the smooth ground by little beside a cell\'s fall', () => {
    // (the smooth ground the map draws through its cells; the island's side falls 6.7 m a cell)
    const t = fineTile(world, 4, 2, 2);
    let most = 0;
    for (let j = 0; j < FINE_TS; j += 5)
      for (let i = 0; i < FINE_TS; i += 5) most = Math.max(most, Math.abs(t[j * FINE_TS + i] - drawnAt(world.at, (2 * FINE_TS + i + 0.5) / 16, (2 * FINE_TS + j + 0.5) / 16)));
    expect(most).toBeGreaterThan(0.2);
    expect(most).toBeLessThan(6.7 * 1.3 * 0.9);
    // (and on the level sea floor, far from any slope, it is the smooth ground to the millimetre)
    const sea = fineTile(world, 4, 0, 0);
    for (let j = 0; j < 40; j += 3) for (let i = 0; i < 40; i += 3) expect(Math.abs(sea[j * FINE_TS + i] + 40)).toBeLessThan(1e-3);
  });

  it('shapes the shore alone: high on a slope it lays no bumps of its own, and the shore stands where the full pattern puts it', () => {
    // (the island's top, 100 m and more above the sea, falls 6.7 m a cell: the pattern could lift or lower it 8 m at the most)
    for (const [x, y] of [[30.3, 33.7], [31.1, 30.2], [28.4, 35.9]]) expect(fineAt(world, 7, x, y)).toBeCloseTo(drawnAt(world.at, x, y), 6);
    // (about the shore, where the pattern could bring the sea, it is whole: land and sea lie as the shader drew them)
    // (the whole pattern at a place: as it is with the sea's level at the ground there)
    const full = (x: number, y: number) => fineAt({ ...world, sea: drawnAt(world.at, x, y) }, 7, x, y) - drawnAt(world.at, x, y);
    let shore = 0;
    for (let a = 0; a < 6.28; a += 0.01) {
      const x = 30.3 + 18 * Math.cos(a), y = 33.7 + 18 * Math.sin(a);
      const h = drawnAt(world.at, x, y);
      if (h > 0 && h < 2) shore++;
      if (h >= 0) expect(Math.sign(fineAt(world, 7, x, y))).toBe(Math.sign(h + full(x, y)));
    }
    expect(shore).toBeGreaterThan(50);
  });

  it('frets a gentle shore a third as much as a steep one: sand drawn out in smooth curves, rock broken into coves', () => {
    // (the same island: on a map of 10 m cells its side rises 0.67 to a metre, a cliff; on one of 1 km cells 0.0067, a beach)
    const steep = { ...world, cellM: 10 };
    const gentle = { ...world, cellM: 1000 };
    let ratio = 0;
    let n = 0;
    for (let a = 0; a < 6.28; a += 0.05) {
      const x = 30.3 + 18 * Math.cos(a), y = 33.7 + 18 * Math.sin(a);
      const h = drawnAt(world.at, x, y);
      const s = fineAt(steep, 7, x, y) - h;
      if (Math.abs(s) < 0.5) continue;
      ratio += (fineAt(gentle, 7, x, y) - h) / s;
      n++;
    }
    expect(n).toBeGreaterThan(40);
    expect(ratio / n).toBeCloseTo(0.35, 2);
    expect(rugged(0.01)).toBeCloseTo(0.35, 6);
    expect(rugged(0.2)).toBe(1);
  });

  it('lets a finer level keep what a coarser one showed: they differ by the one octave added, weaker than the last', () => {
    const diff = (a: number, b: number) => {
      let sum = 0;
      let count = 0;
      for (let y = 20; y < 44; y += 0.37)
        for (let x = 20; x < 44; x += 0.37) {
          sum += Math.abs(fineAt(world, a, x, y) - fineAt(world, b, x, y));
          count++;
        }
      return sum / count;
    };
    const d34 = diff(3, 4);
    const d45 = diff(4, 5);
    const d56 = diff(5, 6);
    expect(d34).toBeLessThan(1.5);
    expect(d45).toBeLessThan(d34);
    expect(d56).toBeLessThan(d45);
  });

  it('is made in a few tens of milliseconds', () => {
    const t0 = performance.now();
    for (let k = 0; k < 6; k++) fineTile(world, 6, 20 + k, 30);
    const each = (performance.now() - t0) / 6;
    console.log(`a tile of level 6: ${each.toFixed(1)} ms`);
    expect(each).toBeLessThan(120);
  });
});

describe('the pyramid', () => {
  it('reads a place through its fine cells as the map draws it, and says where it cannot', () => {
    const p = new Pyramid(() => world);
    expect(p.heightAt(4, 30, 30)).toBeNull();
    // (the tiles round fine cell (480, 480) of level 4)
    for (const tx of [1, 2]) for (const ty of [1, 2]) p.make(4, tx, ty);
    const h = p.heightAt(4, 30, 30)!;
    expect(Math.abs(h - fineAt(world, 4, 30, 30))).toBeLessThan(0.05);
    // (on the island's top it is land, in the open sea it is sea)
    p.make(4, 0, 0);
    expect(p.heightAt(4, 30.3, 33.7)!).toBeGreaterThan(100);
    expect(p.heightAt(4, 4, 4)!).toBeLessThan(-39);
  });

  it('has no seam between tiles: a shore runs on across their edge', () => {
    const p = new Pyramid(() => world);
    const a = p.make(4, 2, 1);
    const b = p.make(4, 3, 1);
    // (the last column of one and the first of the next lie a fine cell apart: their heights differ as neighbours do within a tile)
    let across = 0;
    let within = 0;
    for (let j = 0; j < FINE_TS; j++) {
      across = Math.max(across, Math.abs(a[j * FINE_TS + 255] - b[j * FINE_TS]));
      within = Math.max(within, Math.abs(a[j * FINE_TS + 255] - a[j * FINE_TS + 254]));
    }
    expect(across).toBeLessThan(within * 2 + 0.05);
  });

  it('drops the tiles a change of the map\'s cells reaches, and no others; and keeps no more than it may', () => {
    const p = new Pyramid(() => world, 5);
    p.make(4, 0, 0);
    p.make(4, 3, 3);
    p.make(2, 0, 0);
    // (cells 50..52: under tile (3, 3) of level 4, cells 48..64, and under the one tile of level 2, cells 0..64)
    p.drop({ x0: 50, y0: 50, x1: 52, y1: 52 });
    expect([p.has(4, 0, 0), p.has(4, 3, 3), p.has(2, 0, 0)]).toEqual([true, false, false]);
    for (let k = 0; k < 8; k++) p.make(5, k, 0);
    expect(p.count).toBe(5);
    p.drop(null);
    expect(p.count).toBe(0);
  });

  it('lays tiles side by side for the map\'s shader, with a mark where one is not made', () => {
    const p = new Pyramid(() => world);
    const t = p.make(3, 1, 1);
    const win = p.window(3, 0, 1, 1, 1);
    expect([win.w, win.h, win.whole]).toEqual([2 * FINE_TS, FINE_TS, false]);
    expect(win.data[0]).toBe(NO_LAND);
    expect(win.data[5 * win.w + FINE_TS + 9]).toBe(t[5 * FINE_TS + 9]);
    p.make(3, 0, 1);
    expect(p.window(3, 0, 1, 1, 1).whole).toBe(true);
  });
});
