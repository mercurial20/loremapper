import { describe, expect, it } from 'vitest';
import { dayOf, nextDay } from '../core/day';
import { greetsAt, holidaysOn, MIDNIGHT } from './holiday';

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const on = (now: number) => holidaysOn(dayOf(now));

describe('the holidays’ calendar', () => {
  it('gives the symbol away for one day, from its midnight to the next', () => {
    expect(on(at(2026, 12, 24, 23, 59)).gift).toBe(false);
    expect(on(at(2026, 12, 25)).gift).toBe(true);
    expect(on(at(2026, 12, 25, 23, 59)).gift).toBe(true);
    expect(on(at(2026, 12, 26)).gift).toBe(false);
    expect(on(at(2027, 12, 25)).gift).toBe(false);
  });

  it('has the lights up over the new year, the tenth of January included', () => {
    expect(on(at(2026, 12, 24, 23, 59)).season).toBe(false);
    expect(on(at(2026, 12, 25)).season).toBe(true);
    expect(on(at(2027, 1, 1)).season).toBe(true);
    expect(on(at(2027, 1, 10, 23, 59)).season).toBe(true);
    expect(on(at(2027, 1, 11)).season).toBe(false);
  });

  it('greets the new year in a page that was open when it came, and not long after', () => {
    const before = MIDNIGHT - 600_000;
    expect(greetsAt(MIDNIGHT - 1, before)).toBe(false);
    expect(greetsAt(MIDNIGHT, before)).toBe(true);
    expect(greetsAt(MIDNIGHT + 1_800_000, before)).toBe(true);
    expect(greetsAt(MIDNIGHT + 3_600_000, before)).toBe(false);
    expect(greetsAt(MIDNIGHT + 60_000, MIDNIGHT + 30_000)).toBe(false);
  });

  it('knows when the next day begins', () => {
    expect(nextDay(at(2026, 12, 31, 18, 30))).toBe(MIDNIGHT);
    expect(nextDay(at(2026, 12, 25))).toBe(at(2026, 12, 26));
  });
});
