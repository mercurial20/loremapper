import { editor } from '../../../editor/Editor';
import { mapLong } from '../../../model/names';

/* What the inspectors of the kinds of things share. */

export function geo() {
  return editor.model!.geo;
}

/** Three significant digits: a size typed in, not a float's tail. */
export const sig = (v: number) => Number(v.toPrecision(3));

/** The map's longer side, cells (what automatic name sizes are a share of). */
export function longSide() {
  return editor.model ? mapLong(editor.model.W, editor.model.H) : 2048;
}
