import { create } from 'zustand';
import { dayOf, nextDay } from '../core/day';

/*
 * The holidays: the New Year's lights over the interface, and a symbol given away for one day.
 *
 * All of it is dress. It lies over the page and is no part of a map: neither a saved map nor an
 * exported picture knows of it. It comes and goes by the user's own calendar, also in a page left
 * open overnight, so nothing has to be released to take it down.
 */

/** The day the symbol is given away on, and the days the lights are up, the last one included. */
export const GIFT_DAY = '2026-12-25';
export const LIGHTS = { from: '2026-12-25', to: '2027-01-10' };
/** The year that comes while the lights are up, and the moment it does. */
export const NEW_YEAR = 2027;
export const MIDNIGHT = new Date(NEW_YEAR, 0, 1).getTime();
/** Someone who looks at the page this long after midnight is still greeted, ms. */
const GREETED_WITHIN = 3_600_000;

/** What a day has. */
export const holidaysOn = (day: string) => ({ gift: day === GIFT_DAY, season: day >= LIGHTS.from && day <= LIGHTS.to });

/** Whether the new year is to be greeted now, in a page opened at `opened`: only by one that was open when it came. */
export const greetsAt = (now: number, opened: number) => opened < MIDNIGHT && now >= MIDNIGHT && now < MIDNIGHT + GREETED_WITHIN;

/** (while developing, ?holiday=2026-12-31T23:59:50 in the address sets the holidays' clock) */
function clockShift(): number {
  if (!import.meta.env.DEV || typeof location === 'undefined') return 0;
  const asked = Date.parse(new URLSearchParams(location.search).get('holiday') ?? '');
  return Number.isNaN(asked) ? 0 : asked - Date.now();
}
const shift = clockShift();
/** The holidays' clock. */
export const holidayNow = () => Date.now() + shift;

/** What is remembered in this browser: the lights turned off, the gift's card shown. */
interface Memory {
  off?: boolean;
  cardShown?: boolean;
  /** Whoever took the star was told of the walls' dress. */
  dressTold?: boolean;
}
const KEY = 'loremapper.holiday';

function remembered(): Memory {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Memory;
  } catch {
    return {};
  }
}

function remember(m: Memory) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...remembered(), ...m }));
  } catch {
    // nothing can be kept here: it holds for as long as the page is open
  }
}

interface HolidayState {
  /** The symbol is given away today. */
  gift: boolean;
  /** The lights are in season. */
  season: boolean;
  /** The user has turned them off. */
  off: boolean;
  /** The gift's card: away, shown, or taken, its star on the way; or the word of the walls' dress that came with it. */
  card: 'away' | 'shown' | 'flying' | 'dress';
  /** The gift was taken in this very visit. */
  justTaken: boolean;
}

export const useHoliday = create<HolidayState>(() => ({ ...holidaysOn(dayOf(holidayNow())), off: !!remembered().off, card: 'away', justTaken: false }));

const up = (s: HolidayState) => s.season && !s.off;
/** Whether the lights are up; and the same outside of a component. */
export const useLights = () => useHoliday(up);
export const lightsUp = () => up(useHoliday.getState());

export function turnLights(on: boolean) {
  remember({ off: !on });
  useHoliday.setState({ off: !on });
}

export const cardWasShown = () => !!remembered().cardShown;
export function showCard() {
  remember({ cardShown: true });
  useHoliday.setState({ card: 'shown' });
}

export const dressWasTold = () => !!remembered().dressTold;
export function tellOfDress() {
  remember({ dressTold: true });
  useHoliday.setState({ card: 'dress' });
}

/** Follow the calendar while the page is open; returns what stops it. */
export function watchCalendar(): () => void {
  let timer = 0;
  const look = () => {
    window.clearTimeout(timer);
    const now = holidayNow();
    useHoliday.setState(holidaysOn(dayOf(now)));
    timer = window.setTimeout(look, nextDay(now) - now + 50);
  };
  look();
  // (a computer that slept through midnight looks again when it is woken)
  document.addEventListener('visibilitychange', look);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', look);
  };
}
