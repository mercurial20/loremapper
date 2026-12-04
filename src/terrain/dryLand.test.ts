import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import { Stroke } from './brushes';
import { dryAfterEdit, joinTileChanges } from './dryLand';
import { clearLake, fillBasin, isOpenWater, lakesFollowGround, Recorder, setLake } from './lakes';
import { DRY_LAND, NO_WATER, TerrainModel, type TileChange } from './TerrainModel';

/** Land at 100 m in the middle of the map (cells 200 … 799 each way), the sea 50 m deep round it. */
function island() {
  const model = new TerrainModel({ ...flatMap(100, 100, 'standard'), seaLevel: 0 });
  const rec = new Recorder(model, 'height');
  for (let y = 0; y < 1000; y++)
    for (let x = 0; x < 1000; x++) {
      const { t, i } = rec.tile(y * model.W + x);
      t[i] = x >= 200 && x < 800 && y >= 200 && y < 800 ? 100 : -50;
    }
  rec.finish();
  return model;
}

/** Dig a round pit: its middle `depth` m under the sea's level, its rim at the land's own height. Returns the height change. */
function dig(model: TerrainModel, cx: number, cy: number, r: number, depth: number): TileChange {
  const rec = new Recorder(model, 'height');
  for (let y = cy - r; y <= cy + r; y++)
    for (let x = cx - r; x <= cx + r; x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d >= 1) continue;
      const { t, i } = rec.tile(y * model.W + x);
      t[i] = Math.min(t[i], -depth + (t[i] + depth) * d * d);
    }
  return rec.finish()!;
}

describe('dry land under the sea’s level', () => {
  it('leaves a pit dug in the middle of the land to the water, as ever; and keeps it dry when asked', () => {
    const wet = island();
    expect(dryAfterEdit(wet, dig(wet, 500, 500, 30, 20), false)).toBeNull();
    expect(wet.seaAt(500, 500)).toBe(true);
    expect(isOpenWater(wet, 500.5, 500.5)).toBe(true);

    const dry = island();
    const marks = dryAfterEdit(dry, dig(dry, 500, 500, 30, 20), true);
    expect(marks?.layer).toBe('lake');
    expect(dry.dryAt(500, 500)).toBe(true);
    expect(dry.seaAt(500, 500)).toBe(false);
    expect(isOpenWater(dry, 500.5, 500.5)).toBe(false);
    // (its slope over the sea's level carries no mark)
    expect(dry.lake.get(528, 500)).toBe(NO_WATER);
    // (and the mark goes with the edit when it is undone)
    dry.applyTiles(marks!, 'before');
    expect(dry.dryAt(500, 500)).toBe(false);
  });

  it('floods ground lowered down to the sea, though asked to keep it dry: the sea reaches it', () => {
    const model = island();
    // a pit on the island's shore, running out into the sea
    const marks = dryAfterEdit(model, dig(model, 205, 500, 20, 20), true);
    expect(marks).toBeNull();
    expect(model.seaAt(210, 500)).toBe(true);
  });

  it('keeps a dry lowland dry when it is widened, whether asked or not, and takes the mark off ground raised again', () => {
    const model = island();
    dryAfterEdit(model, dig(model, 500, 500, 30, 20), true);
    // widened to the east without asking: the new ground joins the dry one
    dryAfterEdit(model, dig(model, 520, 500, 30, 20), false);
    expect(model.dryAt(525, 500)).toBe(true);
    // its middle raised back over the sea's level
    const rec = new Recorder(model, 'height');
    for (let y = 495; y <= 505; y++)
      for (let x = 495; x <= 505; x++) {
        const { t, i } = rec.tile(y * model.W + x);
        t[i] = 30;
      }
    dryAfterEdit(model, rec.finish()!, false);
    expect(model.lake.get(500, 500)).toBe(NO_WATER);
    expect(model.dryAt(525, 500)).toBe(true);
  });

  it('marks the ground while a stroke is still painted, by its change so far, each time what is not marked yet; undone as one', () => {
    const model = island();
    const stroke = new Stroke(model, 'lower', { radiusKm: 2, strength: 0.05, falloff: 0.8, opacity: 1, roughness: 0 });
    const deepen = (to: number) => {
      for (let i = 0; i < 4000 && model.height.get(500, 500) > to; i++) stroke.dab(500.5, 500.5);
    };
    const marked = () => [...model.lake.tiles.values()].reduce((n, t) => n + t.filter((v) => v === DRY_LAND).length, 0);
    // half-way: the pit's middle is under the sea's level, and marked by the stroke so far
    deepen(-10);
    let marks = dryAfterEdit(model, stroke.soFar()!, true);
    expect(model.dryAt(500, 500)).toBe(true);
    const first = marked();
    // the stroke goes on: the wider pit's new ground joins what is marked
    deepen(-60);
    marks = joinTileChanges(marks, dryAfterEdit(model, stroke.soFar()!, true));
    expect(marked()).toBeGreaterThan(first);
    // done: nothing is left to mark, and the marks are those a single asking would have laid
    const done = stroke.finish()!;
    expect(dryAfterEdit(model, done, true)).toBeNull();
    const all = marked();
    model.applyTiles(marks!, 'before');
    expect(marked()).toBe(0);
    expect(dryAfterEdit(model, done, true)).not.toBeNull();
    expect(marked()).toBe(all);
  });

  it('lets the water into a dry lowland joined to it: no wall of water stands beside lower ground', () => {
    const model = island();
    // a dry pit, and a pit of water beside it with land between them
    dryAfterEdit(model, dig(model, 450, 500, 30, 20), true);
    dryAfterEdit(model, dig(model, 550, 500, 30, 20), false);
    expect(model.dryAt(450, 500)).toBe(true);
    expect(model.seaAt(550, 500)).toBe(true);
    // a trench dug from one to the other, asked to stay dry: it meets the water, and the water comes through
    const rec = new Recorder(model, 'height');
    for (let y = 497; y <= 503; y++)
      for (let x = 455; x <= 545; x++) {
        const { t, i } = rec.tile(y * model.W + x);
        t[i] = Math.min(t[i], -5);
      }
    const marks = dryAfterEdit(model, rec.finish()!, true)!;
    expect(model.seaAt(500, 500)).toBe(true);
    expect(model.seaAt(450, 500)).toBe(true);
    expect(model.dryAt(450, 500)).toBe(false);
    // (undone, the lowland is dry again)
    model.applyTiles(marks, 'before');
    expect(model.dryAt(450, 500)).toBe(true);
  });

  it('makes a lake that runs off into the water a part of that water: its bed is not left dry beside it', () => {
    const model = island();
    // a pit with a lake in it (its bed under the sea's level), and a pit of water beside it
    dryAfterEdit(model, dig(model, 450, 500, 30, 20), true);
    const basin = fillBasin(model, 450, 500);
    if ('reason' in basin) throw new Error(basin.reason);
    setLake(model, basin.cells.filter((k) => model.height.get(k % model.W, (k / model.W) | 0) < 30), 30);
    dryAfterEdit(model, dig(model, 550, 500, 30, 20), false);
    expect(isOpenWater(model, 450.5, 500.5)).toBe(true);
    expect(model.seaAt(450, 500)).toBe(false);
    // a trench from the lake to the water, as a brush stroke ends: the marks, then the lakes
    const rec = new Recorder(model, 'height');
    for (let y = 497; y <= 503; y++)
      for (let x = 455; x <= 545; x++) {
        const { t, i } = rec.tile(y * model.W + x);
        t[i] = Math.min(t[i], -5);
      }
    const trench = rec.finish()!;
    dryAfterEdit(model, trench, true);
    lakesFollowGround(model, trench);
    // the lake is gone into the water: its bed under the sea's level is that water's, and nothing dry lies beside the water
    expect(model.seaAt(450, 500)).toBe(true);
    expect(model.seaAt(500, 500)).toBe(true);
    for (let y = 460; y <= 540; y++)
      for (let x = 410; x <= 590; x++)
        if (model.dryAt(x, y)) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(model.seaAt(x + dx, y + dy)).toBe(false);
  });

  it('is land to what takes ground under the sea’s level for water, and is raised as land, not as the sea’s floor', () => {
    const model = island();
    // two pits a kilometre deep, one kept dry, one left to the water
    dryAfterEdit(model, dig(model, 400, 500, 30, 1000), true);
    dryAfterEdit(model, dig(model, 600, 500, 30, 1000), false);
    expect(model.heightAt(400.5, 500.5)).toBeLessThan(-900);
    // (a road's way, a settlement's place: the dry pit is told as standing just over the sea's level)
    expect(model.landHeightAt(400.5, 500.5)).toBeGreaterThan(model.seaLevel);
    expect(model.landHeightAt(600.5, 500.5)).toBeLessThan(-900);
    // (the Raise brush lifts the sea's floor faster, so land comes up out of the deep: not dry lowland)
    const raise = (x: number) => {
      const before = model.height.get(x, 500);
      const stroke = new Stroke(model, 'raise', { radiusKm: 0.5, strength: 0.5, falloff: 0.5, opacity: 1, roughness: 0 });
      stroke.dab(x + 0.5, 500.5);
      stroke.finish();
      return model.height.get(x, 500) - before;
    };
    const dry = raise(400);
    const wet = raise(600);
    expect(dry).toBeGreaterThan(0);
    expect(wet).toBeGreaterThan(dry * 1.2);
  });

  it('holds a lake as any land does: filled to its rim, set under the sea’s level, and dry again when the lake is drained', () => {
    const model = island();
    dryAfterEdit(model, dig(model, 500, 500, 30, 20), true);
    const basin = fillBasin(model, 500, 500);
    if ('reason' in basin) throw new Error(basin.reason);
    expect(basin.level).toBeCloseTo(100, 3);
    // a lake at 10 m under the sea's level, in the pit's deepest part
    const cells = basin.cells.filter((k) => model.height.get(k % model.W, (k / model.W) | 0) < -10);
    setLake(model, cells, -10);
    expect(isOpenWater(model, 500.5, 500.5)).toBe(true);
    expect(model.seaAt(500, 500)).toBe(false);
    // (the ground round it, under the sea's level, is still dry)
    expect(model.dryAt(510, 500)).toBe(true);
    clearLake(model, cells);
    expect(model.lake.get(500, 500)).toBe(DRY_LAND);
    expect(isOpenWater(model, 500.5, 500.5)).toBe(false);
  });
});
