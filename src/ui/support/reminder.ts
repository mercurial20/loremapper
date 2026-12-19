/**
 * When the small card that asks for support may be shown: not to someone who is only trying
 * Loremapper, not often, and not on top of other news. What is remembered is kept in this browser
 * alone.
 */
export interface SupportMemory {
  /** Days on which Loremapper was opened here, counted up to the first one the card may be shown on. */
  days: number;
  /** The last of them (YYYY-MM-DD). */
  lastDay: string | null;
  /** When the card was last shown, ms. */
  shownAt: number | null;
  /** When a way to support was last opened, ms: whether anything was given is not known here. */
  openedAt: number | null;
  /** A day the card stays away, the news having been shown on it (YYYY-MM-DD). */
  heldDay: string | null;
}

const DAY = 86_400_000;
/** The card is first shown on this day of use. */
export const FIRST_ON_DAY = 3;
/** It is not shown again sooner than this. */
export const SHOWN_EVERY = 30 * DAY;
/** Nor sooner than this after a way to support was opened. */
export const QUIET_AFTER_OPENED = 180 * DAY;

export const NOTHING_YET: SupportMemory = { days: 0, lastDay: null, shownAt: null, openedAt: null, heldDay: null };

/** The day by the user's own clock. */
export const dayOf = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const withVisit = (m: SupportMemory, now: number): SupportMemory => (m.lastDay === dayOf(now) ? m : { ...m, days: Math.min(m.days + 1, FIRST_ON_DAY), lastDay: dayOf(now) });

export const isDue = (m: SupportMemory, now: number) =>
  m.days >= FIRST_ON_DAY && m.heldDay !== dayOf(now) && (m.shownAt === null || now - m.shownAt >= SHOWN_EVERY) && (m.openedAt === null || now - m.openedAt >= QUIET_AFTER_OPENED);

const KEY = 'loremapper.support';

function read(): SupportMemory | null {
  try {
    return { ...NOTHING_YET, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SupportMemory>) };
  } catch {
    return null;
  }
}

/** Remember a change. False when nothing can be kept here: then the card is not shown at all, as it would come every time. */
function keep(change: (m: SupportMemory) => SupportMemory): boolean {
  const m = read();
  if (!m) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify(change(m)));
    return true;
  } catch {
    return false;
  }
}

/** Loremapper is opened: whether the card may be shown now. */
export function visitAndAsk(now = Date.now()): boolean {
  return keep((m) => withVisit(m, now)) && isDue(read() ?? NOTHING_YET, now);
}
export const noteShown = (now = Date.now()) => void keep((m) => ({ ...m, shownAt: now }));
export const noteOpened = (now = Date.now()) => void keep((m) => ({ ...m, openedAt: now }));
/** The news is shown: the card stays away for the day. */
export const holdToday = (now = Date.now()) => void keep((m) => ({ ...m, heldDay: dayOf(now) }));
