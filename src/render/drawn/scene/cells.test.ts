import { describe, expect, it } from 'vitest';
import type { Made } from '../crew.worker';
import { Cells } from './Cells';
import type { Crew, Job } from './Crew';
import { Pieces } from './Pieces';

/** Pieces of a metre at level 0, for which there is so much room and no more; every job is done at once. */
function card(room: number) {
  let held = 0;
  const crew = { making: () => false } as unknown as Crew;
  const pieces = new Pieces<object>('t', [1, 1], (_, had) => {
    if (had) return had;
    if (held >= room) pieces.trim(room - 4);
    if (held >= room) return undefined;
    held++;
    return {};
  }, () => held--);
  const cells = new Cells<object>();
  let now = 0;
  /** A frame of a view of 16 by 16 m of a map of 64 by 64, the pieces wanted made after it. */
  const frame = (target: number) => {
    pieces.clock++;
    now += 100;
    const need = cells.plan(pieces, target, 6, { x0: 0, y0: 0, x1: 16, y1: 16 }, 64, 64, now, false);
    const jobs = [pieces.at(6, 0, 0), ...need].map((p) => pieces.job(p, crew, {} as Job['ask'])).filter((j) => j !== null);
    for (const j of jobs) j.done({} as Made);
    pieces.trim(room - 4);
    return { asked: jobs.length, blank: [...cells.cells.values()].filter((c) => !c.a).length };
  };
  const rest = (target: number) => {
    let last = frame(target);
    for (let i = 0; i < 20; i++) last = frame(target);
    return last;
  };
  return { cells, frame, rest };
}

describe('the pieces a view of a drawn map shows', () => {
  it('stepping back, stay until all the coarser ones are there', () => {
    const { cells, frame, rest } = card(1000);
    rest(0);
    expect([cells.level, cells.cells.size]).toEqual([0, 256]);
    frame(1);
    expect([...cells.cells.values()].every((c) => c.a?.level === 0 && !c.b)).toBe(true);
    expect(rest(1)).toEqual({ asked: 0, blank: 0 });
    expect([cells.level, cells.cells.size]).toEqual([1, 64]);
  });

  it('give way where there is no room for the last of those, and all come to rest', () => {
    // (256 fine ones, one of the whole map, and 64 coarser: 321)
    const { cells, frame, rest } = card(300);
    rest(0);
    for (let i = 0; i < 20; i++) expect(frame(1).blank).toBe(0);
    expect(rest(1)).toEqual({ asked: 0, blank: 0 });
    expect(cells.level).toBe(1);
    expect([...cells.cells.values()].every((c) => c.a?.level === 1)).toBe(true);
  });
});
