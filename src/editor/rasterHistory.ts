import { track } from '../analytics';
import { history } from '../model/history';
import { lakesFollowGround } from '../terrain/lakes';
import type { TerrainModel, TileChange } from '../terrain/TerrainModel';
import { editor } from './Editor';
import { pushGroundChange } from './sources';

/*
 * Edits of the map's rasters (the ground, the biomes, the fog, the water) as undo steps: whoever
 * changed a raster, a tool's stroke or a panel's button, hands the change here.
 */

/**
 * Lakes follow edits of the ground, in the same undo step: an edit's height changes, plus how
 * the lakes near it changed (none for the Lake tool's own edits, which shape lakes themselves).
 */
function withLakes(changes: TileChange[], model: TerrainModel): TileChange[] {
  if (changes.some((c) => c.layer === 'lake')) return changes;
  const out = [...changes];
  for (const c of changes) {
    const lc = c.layer === 'height' ? lakesFollowGround(model, c) : null;
    if (lc) out.push(lc);
  }
  return out;
}

/**
 * Push several raster changes (e.g. water and the valley it cut) as one undo step (`extra`: what
 * else its undo and redo do, after the rasters, and what keeping that weighs, bytes: the detail
 * areas that followed the land, the mountain ranges whose lines made it).
 */
export function pushTileChanges(changes: TileChange[], label: string, model = editor.model!, extra: { undo(): void; redo(): void; cost?: number } | null = null) {
  changes = withLakes(changes, model);
  let bytes = 0;
  for (const c of changes) for (const v of [...c.before.values(), ...c.after.values()]) bytes += v?.byteLength ?? 0;
  pushGroundChange(model, changes, {
    label,
    cost: bytes + (extra?.cost ?? 0),
    undo: () => {
      for (const c of changes.slice().reverse()) model.applyTiles(c, 'before');
      extra?.undo();
    },
    redo: () => {
      for (const c of changes) model.applyTiles(c, 'after');
      extra?.redo();
    },
  });
  track('first_edit');
}

/** Push a raster change onto the undo stack. */
export function pushTileChange(change: TileChange, label: string, model = editor.model!) {
  if (change.layer === 'height') {
    // lakes and water sources follow the new ground
    pushTileChanges([change], label, model);
    return;
  }
  let bytes = 0;
  for (const v of change.before.values()) bytes += v?.byteLength ?? 0;
  for (const v of change.after.values()) bytes += v?.byteLength ?? 0;
  history.push({
    label,
    cost: bytes,
    undo: () => model.applyTiles(change, 'before'),
    redo: () => model.applyTiles(change, 'after'),
  });
  track('first_edit');
}
