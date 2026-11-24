import { describe, expect, it } from 'vitest';
import { generate } from './generators/earth/engine/generator';
import { generatedRiverParams, riverScene } from './riverFixtures';

describe('shared river scenes', () => {
  it.each([1, 2, 3] as const)('has the specified scale and slope in C%i', (scene) => {
    const { model, slope } = riverScene(scene);
    expect([model.W, model.H]).toEqual([400, 400]);
    const drop = model.height.get(200, 40) - model.height.get(200, 140);
    expect(drop / model.geo.distanceKm(200, 40, 200, 140)).toBeCloseTo(slope, 5);
    expect(model.height.get(200, 390)).toBeLessThan(model.seaLevel);
  });

  it.each([[4, 8], [5, 80]] as const)('has a %i basin of the specified depth', (scene, depth) => {
    const { model } = riverScene(scene);
    expect(model.height.get(200, 224) - model.height.get(200, 200)).toBeCloseTo(depth, 5);
  });

  it('has a 30 m barrier in C6', () => {
    expect(riverScene(6).model.height.get(200, 200) - riverScene(1).model.height.get(200, 200)).toBe(30);
  });
});

describe('small-map rivers before physical widths', { timeout: 60_000 }, () => {
  // SHA-256 of the complete river lists in Node (seed 11, 1024²): the generator's rivers do not
  // change unnoticed. Pinned again whenever the generator itself is changed.
  it.each([
    [500, '1e69e057a630d17b6c925e7e814fbd07a79871ba3fa6b5c19b5bf03efddb0dbe'],
    [1500, 'ff2653289abba95830db504a2af1b6aef23acbbb2b189095423902c5b609a615'],
    [2900, '13d6dc8dc0763e53eec5f4808cc34537331ea301f40d13fcac904f637b248393'],
  ] as const)('keeps the entire %i km river list bit for bit', async (km, hash) => {
    const { rivers } = generate(generatedRiverParams(km));
    expect(rivers).toHaveLength(32);
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rivers))));
    expect([...bytes].map((v) => v.toString(16).padStart(2, '0')).join('')).toBe(hash);
  });
});
