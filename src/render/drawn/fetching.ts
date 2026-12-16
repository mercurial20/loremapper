/**
 * Fetching the pack's files. They are some three hundred, and a host asked for all of them at once
 * now and then answers one with an error: so few are asked for at a time, and one that fails is asked for again.
 */

/** How many are asked for at once. */
const AT_ONCE = 24;
/** How long to wait before each further try, ms. */
const WAITS = [300, 1000, 3000];

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Does a thing, and tries again if it fails; the last failure is the caller's. */
export async function tryAgain<T>(get: () => Promise<T>, waits: readonly number[] = WAITS): Promise<T> {
  for (const ms of waits) {
    try {
      return await get();
    } catch {
      await pause(ms);
    }
  }
  return get();
}

/** Gets every one of a list, a few at a time, in the list's order; one that could not be got is null. */
export async function getAll<K, T>(list: readonly K[], get: (k: K) => Promise<T>, waits: readonly number[] = WAITS, atOnce = AT_ONCE): Promise<(T | null)[]> {
  const got: (T | null)[] = list.map(() => null);
  let next = 0;
  const hand = async () => {
    while (next < list.length) {
      const i = next++;
      got[i] = await tryAgain(() => get(list[i]), waits).catch(() => null);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, hand));
  return got;
}
