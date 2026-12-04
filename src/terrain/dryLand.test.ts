import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import { dryAfterEdit } from './dryLand';
import { clearLake, fillBasin, isOpenWater, Recorder, setLake } from './lakes';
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
