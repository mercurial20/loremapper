import { changeBounds, Recorder } from './lakes';
import { DRY_LAND, isLake, NO_WATER, type TerrainModel, type TileChange } from './TerrainModel';

/*
 * Dry land under the sea's level. Ground under the sea's level is the sea: lower the land in the
 * middle of a continent and water stands in the pit, as if the sea had been waiting under it. But
 * the world has land that low and dry (the shores of the Caspian, the Dead Sea's valley, a
 * polder): no sea reaches it. Such ground carries a mark (DRY_LAND, in the lake layer), and the
 * mark is laid here, when an edit takes ground under the sea's level.
 */

/**
 * The marks of dry land after an edit of the ground (`change`, a height change already applied).
 * Ground the edit took under the sea's level, piece by piece of it that holds together:
 * - joined to the sea, it is the sea's (no mark), as it always was;
 * - joined to land already dry under the sea's level, it is dry too: a dry lowland widened or
 *   deepened stays dry;
 * - joined to neither, shut in by land: with `keepDry` it is marked dry; without, it is left to
 *   the water, as it always was.
 * And ground the edit raised back over the sea's level loses its mark. Returns the lake layer's
 * undo record, or null if no mark changed.
 */
export function dryAfterEdit(model: TerrainModel, change: TileChange, keepDry: boolean): TileChange | null {
  if (change.layer !== 'height') return null;
  const rect = changeBounds(model, change);
  if (!rect) return null;
  const W = model.W;
  const H = model.H;
  const hg = model.height;
  const sea = model.seaLevel;
  const TS = hg.TS;
  const wrap = hg.wrap;
  const h = (k: number) => hg.get(k % W, (k / W) | 0);
  const raw = (k: number) => model.lake.get(k % W, (k / W) | 0);
  /** The ground at a cell before the edit. */
  const was = (k: number) => {
    const x = k % W;
    const y = (k / W) | 0;
    const tk = hg.key((x / TS) | 0, (y / TS) | 0);
    if (!change.before.has(tk)) return h(k);
    const before = change.before.get(tk);
    return before ? before[(y % TS) * TS + (x % TS)] : hg.defaultValue;
  };
  const rec = new Recorder(model, 'lake');
  // the ground newly under the sea's level, with nothing on it yet; and marks left on ground now over it
  const fresh = new Set<number>();
  for (let y = Math.max(0, rect.y0); y <= Math.min(H - 1, rect.y1); y++)
    for (let x = rect.x0; x <= rect.x1; x++) {
      if (!wrap && (x < 0 || x >= W)) continue;
      const k = y * W + (((x % W) + W) % W);
      const g = h(k);
      const v = raw(k);
      if (g >= sea) {
        if (v === DRY_LAND) {
          const { t, i } = rec.tile(k);
          t[i] = NO_WATER;
        }
      } else if (!isLake(v) && v !== DRY_LAND && was(k) >= sea) fresh.add(k);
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
        if (v === DRY_LAND) touchesDry = true;
        else if (!isLake(v)) touchesSea = true;
      }
    }
    if (touchesSea || !(keepDry || touchesDry)) continue;
    for (const k of piece) {
      const { t, i } = rec.tile(k);
      t[i] = DRY_LAND;
    }
  }
  return rec.finish();
}
