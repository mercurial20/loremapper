import type { Building } from '../model/buildings';

/*
 * A place's buildings are drawn in pieces: squares of the place, each with the roofs and shadows
 * of the buildings whose middles lie in it. A building changed, its piece is made again and the
 * rest of the town is left as it is drawn: a town of two thousand buildings is not made again
 * whole for one house moved.
 */

/** A piece is about this many metres a side: some tens of buildings of a town. */
export const PIECE_M = 120;

/** The squares a place is cut into: where they begin and their side, cells of the world. */
export interface PieceGrid {
  ox: number;
  oy: number;
  cells: number;
}

/** Which piece a building is of (a building a little outside its place's frame has a piece too). */
export const pieceOf = (g: PieceGrid, b: { x: number; y: number }): number => (Math.floor((b.y - g.oy) / g.cells) + 2048) * 4096 + Math.floor((b.x - g.ox) / g.cells) + 2048;

/**
 * The pieces to be made again when a place's buildings change from `was` to `now`: those of every
 * building that came, went or is another, both where it stood and where it stands. (A change to a
 * building leaves the others the very things they were, so what changed is told by what is no
 * more the same thing.)
 */
export function changedPieces(g: PieceGrid, was: Record<string, Building>, now: Record<string, Building>): Set<number> {
  const out = new Set<number>();
  if (was === now) return out;
  for (const id in now) {
    const b = now[id];
    const old = was[id];
    if (old === b) continue;
    out.add(pieceOf(g, b));
    if (old) out.add(pieceOf(g, old));
  }
  for (const id in was) if (!(id in now)) out.add(pieceOf(g, was[id]));
  return out;
}

/** The buildings of these pieces, piece by piece, in the order the place holds them (a piece none stands in any more: none). */
export function buildingsOfPieces(g: PieceGrid, now: Record<string, Building>, pieces: Set<number>): Map<number, Building[]> {
  const out = new Map<number, Building[]>();
  for (const key of pieces) out.set(key, []);
  for (const id in now) out.get(pieceOf(g, now[id]))?.push(now[id]);
  return out;
}
