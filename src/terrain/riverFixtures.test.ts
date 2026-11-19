import { describe, expect, it } from 'vitest';
import { generate } from './generator';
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
    [500, 'f11a5e331772e94306c398d52f235a28ac8555dbdfcaf0165461f2c840712e79'],
    [1500, 'ac4eee37210a377e9ba48e4770b4a39872e289ef6d31571c17a0db82dd43e00b'],
    [2900, 'd44534828f22c514249455814f35d31b59da26153a1661151697f9b7da5eab5a'],
  ] as const)('keeps the entire %i km river list bit for bit', async (km, hash) => {
    const { rivers } = generate(generatedRiverParams(km));
    expect(rivers).toHaveLength(32);
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rivers))));
    expect([...bytes].map((v) => v.toString(16).padStart(2, '0')).join('')).toBe(hash);
  });
});
