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
    [500, '8708072ec98c31dc147a20ee7718926a145fc1a559e2e4507b35c96932c0e89e'],
    [1500, 'ee40ad8d1bb2197630cb10812c4553d416d934aff416d3197ea92f67480b6b07'],
    [2900, '171a9915374eb2e5c229eb8def5e0dd83a844536ddc6b2e8be93bfa12607c511'],
  ] as const)('keeps the entire %i km river list bit for bit', async (km, hash) => {
    const { rivers } = generate(generatedRiverParams(km));
    expect(rivers).toHaveLength(32);
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rivers))));
    expect([...bytes].map((v) => v.toString(16).padStart(2, '0')).join('')).toBe(hash);
  });
});
