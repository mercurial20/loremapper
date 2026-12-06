import { buildingsOf, inTurned } from '../../model/buildings';
import { plotsOf } from '../../model/plots';
import type { DetailArea } from '../../model/types';
import { COVER_TILE_M } from './forest';

/*
 * The places' buildings and plots, as the land's things keep clear of them: a tree does not stand
 * through a roof, in a garden's beds or on a ploughed strip. They are sorted into squares, and
 * kept sorted as they change: what came is put in and what went taken out, the rest left where it
 * is, so a map of ten thousand buildings is not sorted again whole for one house moved.
 */

/**
 * Buildings and plots are kept clear, with this much about them, m (a plot by a tree's crown: a
 * plot is drawn over what stands on the land, and a crown reaching over its bound would be cut
 * along a ruled line); sorted into squares of this many metres.
 */
const BUILDING_CLEAR_M = 1.5;
const PLOT_CLEAR_M = 4;
const SQUARE_M = 32;

/** A building or a plot as the things keep clear of it: a turned rectangle (its middle in cells of the world, its sides in metres). */
interface Lot {
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
}

export class Lots {
  /** The lots as turned rectangles (middle, half sides, the turn's cosine and sine: metres), by the squares they reach. */
  private squares = new Map<number, number[]>();
  /** What each place has among them: its buildings and its plots as they were sorted. */
  private sorted = new Map<string, { buildings: Record<string, Lot>; plots: Record<string, Lot> }>();
  /** A cell of the world, m. */
  private cellM = 1;

  clear() {
    this.squares.clear();
    this.sorted.clear();
  }

  /**
   * The places as they are now (`cellM`: a cell of the world, m): what of their buildings and
   * plots is no more the same thing is taken out of the squares, and what it is now put in. Gives
   * back the cover's tiles they reach, where they stood and where they stand: the things of
   * those tiles are to be laid again, and of no others.
   */
  sync(areas: Record<string, DetailArea>, cellM: number): Set<string> {
    const tiles = new Set<string>();
    if (cellM !== this.cellM) this.clear();
    this.cellM = cellM;
    for (const id of new Set([...this.sorted.keys(), ...Object.keys(areas)])) {
      const was = this.sorted.get(id);
      const now = { buildings: buildingsOf(areas[id]), plots: plotsOf(areas[id]) };
      this.resort(was?.buildings ?? {}, now.buildings, BUILDING_CLEAR_M, tiles);
      this.resort(was?.plots ?? {}, now.plots, PLOT_CLEAR_M, tiles);
      if (areas[id]) this.sorted.set(id, now);
      else this.sorted.delete(id);
    }
    return tiles;
  }

  /** Whether a place (cells of the world) lies on a building or a plot. */
  has(x: number, y: number): boolean {
    if (!this.squares.size) return false;
    const mx = x * this.cellM;
    const my = y * this.cellM;
    const list = this.squares.get(Math.floor(my / SQUARE_M) * 1000003 + Math.floor(mx / SQUARE_M));
    if (!list) return false;
    for (let i = 0; i < list.length; i += 6) if (inTurned(mx - list[i], my - list[i + 1], list[i + 4], list[i + 5], list[i + 2], list[i + 3])) return true;
    return false;
  }

  /** How many rectangles the squares hold (a lot is in every square it reaches). */
  get size(): number {
    let n = 0;
    for (const list of this.squares.values()) n += list.length / 6;
    return n;
  }

  private resort(was: Record<string, Lot>, now: Record<string, Lot>, pad: number, tiles: Set<string>) {
    if (was === now) return;
    for (const id in now) {
      if (was[id] === now[id]) continue;
      if (was[id]) this.put(was[id], pad, false, tiles);
      this.put(now[id], pad, true, tiles);
    }
    for (const id in was) if (!(id in now)) this.put(was[id], pad, false, tiles);
  }

  /** A lot put into the squares it reaches (with `pad` metres about it) or taken out of them; the cover's tiles it reaches are noted. */
  private put(lot: Lot, pad: number, on: boolean, tiles: Set<string>) {
    const mx = lot.x * this.cellM;
    const my = lot.y * this.cellM;
    const hw = lot.w / 2 + pad;
    const hd = lot.d / 2 + pad;
    const c = Math.cos(lot.rot);
    const s = Math.sin(lot.rot);
    // (how far the turned rectangle reaches east and west, north and south: a strip of the fields
    // 200 m long and 10 across is in the squares along it, not in every square about it)
    const ex = Math.abs(c) * hw + Math.abs(s) * hd;
    const ey = Math.abs(s) * hw + Math.abs(c) * hd;
    for (let gy = Math.floor((my - ey) / SQUARE_M); gy <= Math.floor((my + ey) / SQUARE_M); gy++)
      for (let gx = Math.floor((mx - ex) / SQUARE_M); gx <= Math.floor((mx + ex) / SQUARE_M); gx++) {
        const key = gy * 1000003 + gx;
        let list = this.squares.get(key);
        if (on) {
          if (!list) this.squares.set(key, (list = []));
          list.push(mx, my, hw, hd, c, s);
        } else if (list) {
          for (let i = 0; i < list.length; i += 6)
            if (list[i] === mx && list[i + 1] === my && list[i + 2] === hw && list[i + 3] === hd && list[i + 4] === c && list[i + 5] === s) {
              list.splice(i, 6);
              break;
            }
          if (!list.length) this.squares.delete(key);
        }
      }
    for (let ty = Math.floor((my - ey) / COVER_TILE_M); ty <= Math.floor((my + ey) / COVER_TILE_M); ty++)
      for (let tx = Math.floor((mx - ex) / COVER_TILE_M); tx <= Math.floor((mx + ex) / COVER_TILE_M); tx++) tiles.add(`${tx}/${ty}`);
  }
}
