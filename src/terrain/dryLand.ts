import { Recorder, seaIntoDry } from './lakes';
import { DRY_LAND, isLake, NO_WATER, type TerrainModel, type TileChange } from './TerrainModel';

/*
 * Dry land under the sea's level. Ground under the sea's level is the sea: lower the land in the
 * middle of a continent and water stands in the pit, as if the sea had been waiting under it. But
 * the world has land that low and dry (the shores of the Caspian, the Dead Sea's valley, a
 * polder): no sea reaches it. Such ground carries a mark (DRY_LAND, in the lake layer), and the
 * mark is laid here, when an edit takes ground under the sea's level.
 */

/** Two changes of a layer, one after the other, as one: each tile as it was before the first, and as it is after the last. */
export function joinTileChanges(a: TileChange | null, b: TileChange | null): TileChange | null {
  if (!a || !b) return a ?? b;
  const before = new Map(a.before);
  for (const [k, t] of b.before) if (!before.has(k)) before.set(k, t);
  const after = new Map(a.after);
  for (const [k, t] of b.after) after.set(k, t);
  return { layer: a.layer, before, after };
}

/**
 * A map as it is opened: wherever dry land under the sea's level lies beside the sea (left so by
 * an older build, which did not let the sea in), the sea comes into it. Returns whether it did.
 */
export function seaIntoDryLand(model: TerrainModel): boolean {
  const g = model.lake;
  const TS = g.TS;
  const W = model.W;
  const dry: number[] = [];
  for (const [tk, marks] of g.tiles) {
    const [tx, ty] = g.tileXY(tk);
    for (let o = 0; o < TS * TS; o++) if (marks[o] === DRY_LAND) dry.push((ty * TS + ((o / TS) | 0)) * W + tx * TS + (o % TS));
  }
  if (!dry.length) return false;
  const rec = new Recorder(model, 'lake');
  seaIntoDry(model, rec, dry);
  return !!rec.finish();
}

/**
 * The marks of dry land after an edit of the ground (`change`, a height change already applied).
 * Ground the edit took under the sea's level, piece by piece of it that holds together:
 * - joined to the sea, it is the sea's (no mark), as it always was; and if it joins the sea to
 *   land that was dry under the sea's level, the sea comes into that land too, as far as it holds
 *   together: water does not stand as a wall beside ground lower than itself;
 * - joined to land already dry under the sea's level (and to no sea), it is dry too: a dry
 *   lowland widened or deepened stays dry;
 * - joined to neither, shut in by land: with `keepDry` it is marked dry; without, it is left to
 *   the water, as it always was.
 * And ground the edit raised back over the sea's level loses its mark. Returns the lake layer's
 * undo record, or null if no mark changed.
 *
 * It may be asked again and again while a stroke is painted, of the stroke's change so far: each
 * time it lays what is not laid yet (ground already marked is passed over, and what joins it is
 * marked with it), so the marks stand as they will when the stroke is done; the records of all
 * the askings, joined (see joinTileChanges), are the stroke's.
 */
export function dryAfterEdit(model: TerrainModel, change: TileChange, keepDry: boolean): TileChange | null {
  if (change.layer !== 'height') return null;
  const W = model.W;
  const H = model.H;
  const hg = model.height;
  const sea = model.seaLevel;
  const TS = hg.TS;
  const wrap = hg.wrap;
  const h = (k: number) => hg.get(k % W, (k / W) | 0);
  const raw = (k: number) => model.lake.get(k % W, (k / W) | 0);
  const rec = new Recorder(model, 'lake');
  // the ground newly under the sea's level, with nothing on it yet; and marks left on ground now
  // over it. (Tile by tile of those the edit touched, read as they lie: this is done many times a
  // second while a stroke is painted)
  const fresh = new Set<number>();
  const lg = model.lake;
  for (const [tk, before] of change.before) {
    const now = hg.tiles.get(tk);
    const marks = lg.tiles.get(tk);
    const [tx, ty] = hg.tileXY(tk);
    const x0 = tx * TS;
    const y0 = ty * TS;
    for (let j = 0; j < TS; j++) {
      const y = y0 + j;
      if (y >= H) break;
      for (let i = 0; i < TS; i++) {
        const o = j * TS + i;
        const g = now ? now[o] : hg.defaultValue;
        const v = marks ? marks[o] : NO_WATER;
        if (g >= sea) {
          if (v === DRY_LAND) {
            const { t, i: at } = rec.tile(y * W + x0 + i);
            t[at] = NO_WATER;
          }
        } else if (v !== DRY_LAND && !isLake(v) && (before ? before[o] : hg.defaultValue) >= sea && x0 + i < W) fresh.add(y * W + x0 + i);
      }
    }
  }
  // (dry land in the tiles the edit touched: looked at once more when the marks are laid, see below)
  const dryHere: number[] = [];
  for (const tk of change.before.keys()) {
    const marks = lg.tiles.get(tk);
    if (!marks) continue;
    const [tx, ty] = hg.tileXY(tk);
    for (let o = 0; o < TS * TS; o++) if (marks[o] === DRY_LAND) dryHere.push((ty * TS + ((o / TS) | 0)) * W + tx * TS + (o % TS));
  }
  if (!fresh.size) {
    seaIntoDry(model, rec, dryHere);
    return rec.finish();
  }
  const around = (k: number, out: number[]) => {
    const x = k % W;
    const y = (k / W) | 0;
    out.length = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const ny = y + dy;
        if (ny < 0 || ny >= H) continue;
        let nx = x + dx;
        if (nx < 0 || nx >= W) {
          if (!wrap) continue;
          nx = (nx + W) % W;
        }
        out.push(ny * W + nx);
      }
  };
  const seen = new Set<number>();
  const nb: number[] = [];
  for (const start of fresh) {
    if (seen.has(start)) continue;
    // a piece of it that holds together, and what it touches
    const piece = [start];
    seen.add(start);
    let touchesSea = false;
    let touchesDry = false;
    const dryBeside: number[] = [];
    for (let n = 0; n < piece.length; n++) {
      around(piece[n], nb);
      for (const q of nb) {
        if (fresh.has(q)) {
          if (!seen.has(q)) {
            seen.add(q);
            piece.push(q);
          }
          continue;
        }
        if (h(q) >= sea) continue;
        const v = raw(q);
        if (v === DRY_LAND) {
          touchesDry = true;
          dryBeside.push(q);
        } else if (!isLake(v)) touchesSea = true;
      }
    }
    if (touchesSea) {
      // the sea is let into the dry land this piece joins it to
      seaIntoDry(model, rec, dryBeside);
      continue;
    }
    if (!(keepDry || touchesDry)) continue;
    for (const k of piece) {
      const { t, i } = rec.tile(k);
      t[i] = DRY_LAND;
      dryHere.push(k);
    }
  }
  // (and wherever dry land here lies beside the sea, however it came to: the sea comes into it)
  seaIntoDry(model, rec, dryHere);
  return rec.finish();
}
