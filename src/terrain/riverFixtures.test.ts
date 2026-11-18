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
    [500, '98f5fd7d73537f1c77d85959cc332a3c6f5a8769446b4f35fbf98c459dfd5d64'],
    [1500, '9ed9e66a50fb77d345ca611f00e492cf42a8e967fbb6b6f6edc5b0c25d841da5'],
    [2900, '3d6c19f36bdb2e78acaffcf24c23acb60c3405b395dd7c7475a40808ca3704eb'],
  ] as const)('keeps the entire %i km river list bit for bit', async (km, hash) => {
    const { rivers } = generate(generatedRiverParams(km));
    expect(rivers).toHaveLength(32);
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rivers))));
    expect([...bytes].map((v) => v.toString(16).padStart(2, '0')).join('')).toBe(hash);
  });
});
