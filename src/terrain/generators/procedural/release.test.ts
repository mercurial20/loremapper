import { describe, expect, it } from 'vitest';
import type { WorldRequest } from '../contract';
import { PINNED, worldBytes } from './pins';
import { generate } from './release/generator';
import { madeAtTrueSize, releaseParams } from './request';

/*
 * The procedural generator is the release's, one to one: the files under release/ are the
 * release's own, and they still make the release's worlds to the bit. (They lean on a few files the
 * rest of the app shares, the noise and the like: a change there that changed these worlds would
 * show here.)
 */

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

describe('the release’s generator, kept', () => {
  it.each(PINNED)('makes $name as the release made it, to the bit', async ({ params, fingerprint }) => {
    expect(await fingerprintOf(worldBytes(generate(params)))).toBe(fingerprint);
  });
});

describe('a request in the release’s terms', () => {
  const choices: WorldRequest['choices'] = { type: 'continents', template: 'part', realism: 'high', seed: 5, landFraction: 0.6, mountains: 0.5, roughness: 0.3, warmth: 0, wetness: 0, biomes: true, rivers: 'normal', climateLat: 30, mountainAge: 0.7 };
  const planet = { radiusKm: 6371, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800 };
  const ask = (map: Partial<WorldRequest['map']>, more: Partial<WorldRequest> = {}): WorldRequest => ({ choices, map: { W: 2048, H: 2048, flat: true, cellKm: 1, ...planet, ...map }, scope: 'world', view: null, preview: null, ...more });

  it('makes a region at its true size, with as many rivers as its land holds', () => {
    const p = releaseParams(ask({ cellKm: 3 }));
    // (6144 km across: a region still, four times the area of one of 3000 km and more)
    expect(p.flat).toEqual({ spanLonDeg: (2048 * 3) / ((Math.PI * 6371) / 180), climateLatDeg: 30, climateSpanDeg: (2048 * 3) / 111.2, cellKm: 3 });
    expect(p.rivers).toBe(Math.round(32 * (6144 / 3000) ** 2));
    expect(madeAtTrueSize(ask({ cellKm: 3 }))).toBe(true);
  });

  it('makes a flat map of 10 000 km and more as a patch of a planet 90° wide, as the release did', () => {
    const p = releaseParams(ask({ cellKm: 5 }));
    expect(p.flat).toEqual({ spanLonDeg: 90, climateLatDeg: 30, climateSpanDeg: 60, cellKm: undefined });
    expect(p.rivers).toBe(32);
    expect(madeAtTrueSize(ask({ cellKm: 5 }))).toBe(false);
  });

  it('knows nothing of what the release did not have: the mountains’ age', () => {
    expect('mountainAge' in releaseParams(ask({}))).toBe(false);
  });

  it('asks for a preview as the quickest small map without rivers, and for land in view only where the world is not made whole', () => {
    const small = releaseParams(ask({ W: 4096, H: 2048 }, { preview: { W: 512, H: 256 } }));
    expect([small.W, small.H, small.realism, small.rivers]).toEqual([512, 256, 'easy', 0]);
    expect(small.flat!.cellKm).toBe(8);
    const view = { x0: 10, y0: 20, x1: 300, y1: 400 };
    expect(releaseParams({ ...ask({}), choices: { ...choices, type: 'island' }, scope: 'view', view }).region).toEqual(view);
    expect(releaseParams({ ...ask({}), scope: 'view', view }).region).toBeNull();
  });
});
