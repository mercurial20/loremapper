import { describe, expect, it } from 'vitest';
import { dayOf } from '../../core/day';
import { isDue, NOTHING_YET, QUIET_AFTER_OPENED, SHOWN_EVERY, withVisit } from './reminder';

const DAY = 86_400_000;
const T = new Date(2026, 11, 19, 12).getTime();

describe('when the support card may be shown', () => {
  it('counts days of use, not openings, and waits for the third', () => {
    let m = withVisit(withVisit(NOTHING_YET, T), T + 3_600_000);
    expect(m.days).toBe(1);
    m = withVisit(m, T + 4 * DAY);
    expect(isDue(m, T + 4 * DAY)).toBe(false);
    m = withVisit(m, T + 9 * DAY);
    expect(isDue(m, T + 9 * DAY)).toBe(true);
  });

  it('not oftener than once in thirty days', () => {
    const m = { ...NOTHING_YET, days: 3, shownAt: T };
    expect(isDue(m, T + SHOWN_EVERY - 1)).toBe(false);
    expect(isDue(m, T + SHOWN_EVERY)).toBe(true);
  });

  it('stays away long after a way to support was opened, and for the day the news was shown on', () => {
    const opened = { ...NOTHING_YET, days: 3, openedAt: T };
    expect(isDue(opened, T + SHOWN_EVERY)).toBe(false);
    expect(isDue(opened, T + QUIET_AFTER_OPENED)).toBe(true);
    const held = { ...NOTHING_YET, days: 3, heldDay: dayOf(T) };
    expect(isDue(held, T)).toBe(false);
    expect(isDue(held, T + DAY)).toBe(true);
  });
});
