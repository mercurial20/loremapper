import { describe, expect, it } from 'vitest';
import { tileOfLibrary } from './earthTilesFixtures';
import { generate, generateOnEarth } from './generator';
import { FINGERPRINTS, PINNED, worldBytes } from './pins';

/*
 * The engine makes of each pinned map what it made before, to the bit (see pins.ts).
 * `VITE_PINS=all`: the extra maps too. `VITE_PINS=print`: all of them, and their fingerprints said, to be
 * written into pins.ts when the worlds were meant to change.
 */

const mode: string | undefined = import.meta.env.VITE_PINS;

/** SHA-256 of a world's bytes, in hex. */
async function fingerprintOf(parts: Uint8Array[]): Promise<string> {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map((v) => v.toString(16).padStart(2, '0')).join('');
}

describe('the engine’s worlds, kept', () => {
  it('has a fingerprint for every pinned map, and no map twice', () => {
    expect(new Set(PINNED.map((m) => m.name)).size).toBe(PINNED.length);
    if (mode !== 'print') expect(PINNED.map((m) => m.name).filter((name) => !FINGERPRINTS[name])).toEqual([]);
  });

  it.each(PINNED.filter((m) => mode || !m.extra))('makes $name as it did, to the bit', async ({ name, params, earth }) => {
    const world = earth ? await generateOnEarth(params, () => {}, tileOfLibrary, earth === true ? {} : earth) : generate(params);
    const fingerprint = await fingerprintOf(worldBytes(world));
    if (mode === 'print') console.log(`PIN  '${name}': '${fingerprint}',`);
    else expect(fingerprint).toBe(FINGERPRINTS[name]);
  }, 600000);
});
