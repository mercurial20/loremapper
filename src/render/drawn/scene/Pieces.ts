import { meets, type Box } from '../../../model/drawn/types';
import type { Crew, Job } from './Crew';
import type { Asked, Made } from '../crew.worker';

/*
 * Pieces of the map at scales a power of two apart, kept as long as they are of use. A change of
 * the map makes stale only the pieces it touches, and those are shown as they were until they
 * are made anew.
 */

export interface Piece<T> {
  key: string;
  level: number;
  i: number;
  j: number;
  /** undefined: not made yet. */
  data: T | undefined;
  /** Counts the changes that touched it; `done`: the count it was made at. */
  rev: number;
  done: number;
  used: number;
}

export class Pieces<T> {
  readonly map = new Map<string, Piece<T>>();
  clock = 0;
  private name: string;
  /** A piece's sides at level 0, metres. */
  private side: [number, number];
  private take: (made: Made | null, had: T | undefined) => T | undefined;
  private drop: (data: T) => void;
  constructor(name: string, side: [number, number], take: (made: Made | null, had: T | undefined) => T | undefined, drop: (data: T) => void = () => {}) {
    this.name = name;
    this.side = side;
    this.take = take;
    this.drop = drop;
  }

  box(level: number, i: number, j: number): Box {
    const w = this.side[0] * 2 ** level;
    const h = this.side[1] * 2 ** level;
    return { x0: i * w, y0: j * h, x1: (i + 1) * w, y1: (j + 1) * h };
  }

  /** The columns and rows of the pieces that meet a box within the map: first and last. */
  span(level: number, b: Box, w: number, h: number): [number, number, number, number] {
    const sx = this.side[0] * 2 ** level;
    const sy = this.side[1] * 2 ** level;
    return [Math.floor(Math.max(0, b.x0) / sx), Math.floor((Math.min(w, b.x1) - 1e-6) / sx), Math.floor(Math.max(0, b.y0) / sy), Math.floor((Math.min(h, b.y1) - 1e-6) / sy)];
  }

  peek(level: number, i: number, j: number): Piece<T> | undefined {
    return this.map.get(`${this.name}/${level}/${i}/${j}`);
  }

  at(level: number, i: number, j: number): Piece<T> {
    const key = `${this.name}/${level}/${i}/${j}`;
    let p = this.map.get(key);
    if (!p) this.map.set(key, (p = { key, level, i, j, data: undefined, rev: 1, done: 0, used: 0 }));
    p.used = this.clock;
    return p;
  }

  /** The job of making a piece; null: it is as it should be, or being made. */
  job(p: Piece<T>, crew: Crew, ask: Asked): Job | null {
    if (p.done === p.rev || crew.making(p.key)) return null;
    return {
      key: p.key,
      ask,
      done: (made) => {
        const rev = this.asked.get(p.key) ?? p.rev;
        this.asked.delete(p.key);
        if (this.map.get(p.key) !== p) return;
        p.data = this.take(made, p.data);
        // (made, but there was no room for it on the card: it is asked for again)
        if (made && p.data === undefined) {
          this.fullAt = this.clock;
          return;
        }
        p.done = rev;
      },
    };
  }
  /** When a piece made last found no room on the card. */
  private fullAt = -Infinity;
  /** There was no room just now for a piece that is wanted: what is shown holds it all. */
  get full(): boolean {
    return this.clock - this.fullAt < 4;
  }

  /** The count a piece being made was asked for at, where it was changed since. */
  private asked = new Map<string, number>();

  /** Pieces that the boxes touch are made anew; null: all. `pad`: how far a change is felt, pieces' widths. */
  stale(boxes: Box[] | null, crew: Crew, pad: number, padM = 0) {
    for (const p of this.map.values()) {
      if (boxes) {
        const b = this.box(p.level, p.i, p.j);
        const d = (b.x1 - b.x0) * pad + padM;
        const wide = { x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d };
        if (!boxes.some((q) => meets(wide, q))) continue;
      }
      if (crew.making(p.key) && !this.asked.has(p.key)) this.asked.set(p.key, p.rev);
      p.rev++;
    }
  }

  /** Lets go of what was not of use for longest. */
  trim(most: number) {
    if (this.map.size <= most) return;
    const old = [...this.map.values()].filter((p) => p.used < this.clock - 2).sort((a, b) => a.used - b.used);
    for (const p of old.slice(0, this.map.size - most)) this.forget(p);
  }
  forget(p: Piece<T>) {
    if (p.data !== undefined) this.drop(p.data);
    this.map.delete(p.key);
  }
  clear() {
    for (const p of [...this.map.values()]) this.forget(p);
  }
}
