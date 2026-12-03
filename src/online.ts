import { OFFICIAL_SITE } from './analytics';

/**
 * How many people are using Loremapper now. An easter egg: the ` key shows the number to whoever
 * finds it (see ui/OnlineCount.tsx).
 *
 * While its user is doing something, the app tells a small counter "here": at most once in
 * BEAT_MS, with an id made anew on every page load and kept in memory only. A page left open and
 * untouched says nothing. The counter (workers/online) remembers for half a minute which ids it
 * heard from and answers with how many they are; it stores and logs nothing.
 *
 * - "Here" is said only by the official production build at its address, to a counter it was
 *   built with, and not when the browser sends Do Not Track or Global Privacy Control (as the
 *   analytics); a copy in development says it to the counter it was given, to be tried out.
 * - The number may be asked wherever a counter is known.
 * - Failures (no net, a blocked request, the counter's daily limit) are swallowed: the editor
 *   never waits for the counter.
 */

/** "Here" is said at most this often, ms; the counter counts an id for 30 s after it. */
export const BEAT_MS = 20_000;

export interface OnlineEnv {
  prod: boolean;
  dev: boolean;
  /** The counter's address. */
  url?: string;
}

const secure = (url: string | undefined): url is string => !!url && (url.startsWith('https://') || url.startsWith('http://localhost') || url.startsWith('http://127.0.0.1'));

/** Whether this page may say "here": the official build at its address without a privacy signal, or a copy in development given a counter. */
export function presenceAllowed(env: OnlineEnv, loc: Pick<Location, 'hostname' | 'pathname'>, nav: { doNotTrack?: string | null; globalPrivacyControl?: boolean }): boolean {
  if (!secure(env.url)) return false;
  if (nav.globalPrivacyControl === true || nav.doNotTrack === '1' || nav.doNotTrack === 'yes') return false;
  if (env.dev) return true;
  return env.prod && loc.hostname === OFFICIAL_SITE.hostname && loc.pathname.startsWith(OFFICIAL_SITE.path);
}

/** What is needed of the net: a request, answered with JSON or not at all. */
export type Ask = (url: string, method: 'GET' | 'POST') => Promise<unknown>;

const askByFetch: Ask = async (url, method) => {
  const res = await fetch(url, { method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  return res.ok ? res.json() : null;
};

/** A new id for this page load: 32 letters and digits that say nothing of whose it is. */
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * The page's part in the count: `active()` is called whenever the user does something and says
 * "here" when it is time to (if this page may: `speaks`); `count()` asks how many are here, null
 * if it cannot be told.
 */
export function createPresence(url: string | undefined, speaks: boolean, ask: Ask = askByFetch, now: () => number = Date.now, id: string = newId()) {
  let said = -Infinity;
  const online = (answer: unknown): number | null => {
    const n = (answer as { online?: unknown } | null)?.online;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  };
  return {
    /** Whether a counter is known at all. */
    known: secure(url),
    active() {
      if (!speaks || !secure(url) || now() - said < BEAT_MS) return;
      said = now();
      void ask(`${url}?id=${id}`, 'POST').catch(() => null);
    },
    async count(): Promise<number | null> {
      if (!secure(url)) return null;
      try {
        return online(await ask(url, 'GET'));
      } catch {
        return null;
      }
    },
  };
}

const env: OnlineEnv = { prod: import.meta.env.PROD, dev: import.meta.env.DEV, url: import.meta.env.VITE_ONLINE_URL };
const browser = typeof window !== 'undefined';

/** This page's presence. */
export const presence = createPresence(env.url, browser && presenceAllowed(env, window.location, navigator as Navigator & { globalPrivacyControl?: boolean }));

/** Listen for the user doing something (a press, a move, a key, the wheel), for as long as the page lives. */
export function watchActivity() {
  if (!browser) return;
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) window.addEventListener(type, presence.active, { passive: true, capture: true });
}
