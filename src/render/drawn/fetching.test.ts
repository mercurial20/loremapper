import { describe, expect, it } from 'vitest';
import { getAll, tryAgain } from './fetching';

describe('fetching the pack', () => {
  it('asks again for what failed', async () => {
    let asked = 0;
    const got = await tryAgain(async () => {
      if (++asked < 3) throw new Error('503');
      return 'oak';
    }, [0, 0, 0]);
    expect([got, asked]).toEqual(['oak', 3]);
  });

  it('gives up at last', async () => {
    let asked = 0;
    await expect(tryAgain(() => (asked++, Promise.reject(new Error('503'))), [0, 0])).rejects.toThrow('503');
    expect(asked).toBe(3);
  });

  it('gets the rest when one cannot be got, in order and a few at a time', async () => {
    let now = 0;
    let most = 0;
    const get = async (k: number) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 1));
      now--;
      if (k === 2) throw new Error('503');
      return k * 10;
    };
    expect(await getAll([0, 1, 2, 3, 4], get, [0], 2)).toEqual([0, 10, null, 30, 40]);
    expect(most).toBe(2);
  });
});
