import { describe, expect, it } from 'vitest';
import { REAL_REGIONS } from '../presets/realWorld';
import { parseRealWorld } from './realWorld';
import { DRY_LAND, isLake } from './TerrainModel';

// (Node's own module, by a name the app's types need not know)
const FS = 'node:fs';

const load = async (id: string) => {
  const { readFileSync } = (await import(/* @vite-ignore */ FS)) as { readFileSync(path: URL): Uint8Array };
  const file = readFileSync(new URL(`../../public/real-world/${id}.bin`, import.meta.url));
  return parseRealWorld(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
};

// Summits as they are known, told here apart from the build's own sources.
const KNOWN: Record<string, [name: string, metres: number][]> = {
  caucasus: [
    ['Mount Elbrus', 5642],
    ['Mount Ararat', 5137],
    ['Mount Kazbek', 5033],
    ['Mount Aragats', 4090],
    ['Mount Bazardüzü', 4466],
  ],
  europe: [['Mont Blanc', 4806], ['Mount Etna', 3403], ['Ben Nevis', 1345]],
  mediterranean: [['Mont Blanc', 4806], ['Mount Vesuvius', 1281], ['Mount Olympus', 2918]],
  levant: [['Mount Hermon', 2814], ['Mount Olympus', 1952]],
  'central-asia': [['Jengish Chokusu', 7439], ['Khan Tengri', 7010]],
  cis: [['Mount Elbrus', 5642], ['Belukha Mountain', 4506], ['Klyuchevskaya Sopka', 4754], ['Peak Pobeda, Sakha', 3003]],
  india: [['Mount Everest', 8849], ['K2', 8611], ['Kangchenjunga', 8586]],
  'east-asia': [['Mount Fuji', 3777], ['Mount Everest', 8849]],
  'southeast-asia': [['Mount Kinabalu', 4095], ['Puncak Jaya', 4884]],
  oceania: [['Mount Kosciuszko', 2228], ['Aoraki / Mount Cook', 3724]],
  africa: [['Mount Kilimanjaro', 5895], ['Mount Kenya', 5199]],
  'north-america': [['Denali', 6190], ['Mount Whitney', 4421]],
  'central-america': [['Pico de Orizaba', 5636], ['Pico Duarte', 3101]],
  'south-america': [['Aconcagua', 6962], ['Chimborazo', 6263]],
};

describe.each(REAL_REGIONS)('a region of the real Earth: $id', ({ id, widthKm, heightKm }) => {
  it('is whole, its summits stand where they do, as high as they are, and no water stands over the land beside it', async () => {
    const { head, height, lake, biome } = await load(id);
    const { W, H } = head;
    expect([W * head.cellKm, H * head.cellKm].map(Math.round)).toEqual([widthKm, heightKm]);
    expect(biome.length).toBe((W / 2) * (H / 2) * 8);
    for (const p of head.peaks) {
      const k = p.y * W + p.x;
      expect(height[k], p.en).toBe(p.m);
      expect(isLake(lake[k]), p.en).toBe(false);
      for (const o of [-W - 1, -W, -W + 1, -1, 1, W - 1, W, W + 1]) expect(height[k + o], p.en).toBeLessThan(p.m);
    }
    for (const [name, metres] of KNOWN[id]) expect(head.peaks.find((p) => p.en === name)?.m, name).toBe(metres);

    // no water stands over the land beside it
    let walls = 0;
    let dryUnderSea = 0;
    for (let k = W; k < W * (H - 1); k++) {
      if (isLake(lake[k])) {
        if (height[k] >= lake[k]) walls++;
        for (const o of [-1, 1, -W, W]) if (!isLake(lake[k + o]) && height[k + o] < lake[k] && (k % W) % (W - 1) !== 0) walls++;
      } else if (lake[k] === DRY_LAND) for (const o of [-1, 1, -W, W]) if (height[k + o] < 0 && lake[k + o] < DRY_LAND && !isLake(lake[k + o])) dryUnderSea++;
    }
    expect({ walls, dryUnderSea }).toEqual({ walls: 0, dryUnderSea: 0 });
  }, 30000);
});
