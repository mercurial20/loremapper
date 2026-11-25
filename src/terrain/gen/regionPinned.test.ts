import { describe, expect, it } from 'vitest';
import { regionalRelief } from './region';
import { PINNED_REGIONS, REGION_FINGERPRINTS, gridOf, regionBytes } from './regionPins';

/*
 * The regional generator makes of each pinned region what it made before, to the bit (see
 * regionPins.ts). `VITE_PINS=print`: their fingerprints said, to be written into regionPins.ts
 * when the regions were meant to change.
 */

const mode: string | undefined = import.meta.env.VITE_PINS;

/** SHA-256 of a region's bytes, in hex. */
async function fingerprintOf(parts: Uint8Array[]): Promise<string> {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', all))].map((v) => v.toString(16).padStart(2, '0')).join('');
}

describe('the regional generator’s regions, kept', () => {
  it('has a fingerprint for every pinned region, and no region twice', () => {
    expect(new Set(PINNED_REGIONS.map((r) => r.name)).size).toBe(PINNED_REGIONS.length);
    if (mode !== 'print') expect(PINNED_REGIONS.map((r) => r.name).filter((name) => !REGION_FINGERPRINTS[name])).toEqual([]);
  });

  it.each(PINNED_REGIONS)('makes $name as it did, to the bit', async (r) => {
    const fingerprint = await fingerprintOf(regionBytes(regionalRelief(gridOf(r), { ...r.options, cellKm: r.km / r.cells })));
    if (mode === 'print') console.log(`PIN  '${r.name}': '${fingerprint}',`);
    else expect(fingerprint).toBe(REGION_FINGERPRINTS[r.name]);
  }, 600000);
});
