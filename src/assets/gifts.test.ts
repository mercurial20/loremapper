import { beforeAll, describe, expect, it, vi } from 'vitest';

// (the browser's store, as far as the library asks it: nothing kept yet)
const kept = new Map<string, unknown>();
vi.mock('../persistence/db', () => ({
  db: async () => ({ getAll: async () => [] }),
  getSetting: async (key: string, fallback: unknown) => kept.get(key) ?? fallback,
  setSetting: async (key: string, value: unknown) => void kept.set(key, value),
  hydrateAsset: (r: unknown) => r,
  dehydrateAsset: async (r: unknown) => r,
}));

const { assetLibrary } = await import('./library');
const { FALLEN_STAR, STARTER_ASSETS } = await import('./starter');

describe('a symbol given away', () => {
  beforeAll(() => assetLibrary.init());

  it('is known to every library, so a map that bears it shows it, and offered by none that did not take it', () => {
    expect(STARTER_ASSETS.filter((a) => a.gift).map((a) => a.id)).toEqual([FALLEN_STAR]);
    expect(assetLibrary.has(FALLEN_STAR)).toBe(true);
    expect(assetLibrary.get(FALLEN_STAR)).toMatchObject({ offered: false, hidden: false });
    expect(assetLibrary.get(FALLEN_STAR)?.url).toMatch(/^data:image\/svg/);
    expect(assetLibrary.get('builtin:lake')?.offered).toBe(true);
  });

  it('stays in the library it was taken in, also when that is opened anew', async () => {
    await assetLibrary.takeGift('builtin:lake');
    expect(kept.size).toBe(0);
    await assetLibrary.takeGift(FALLEN_STAR);
    expect(assetLibrary.get(FALLEN_STAR)?.offered).toBe(true);
    await assetLibrary.init();
    expect(assetLibrary.get(FALLEN_STAR)?.offered).toBe(true);
  });
});
