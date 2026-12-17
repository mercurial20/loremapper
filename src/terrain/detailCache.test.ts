import { expect, it } from 'vitest';
import { DetailCache } from './detailCache';

it('shares the budget, releases pinned tiles and shrinks immediately', () => {
  const cache = new DetailCache(10), dropped: string[] = [];
  const a = {}, b = {}, c = {};
  const keep = (key: object, label: string) => cache.keep(key, 5, () => dropped.push(label));
  keep(a, 'a'); keep(b, 'b'); keep(a, 'a'); keep(c, 'c');
  expect(dropped).toEqual(['b']);
  expect(cache.bytes).toBe(10);
  cache.release(a);
  cache.resize(1);
  expect(dropped).toEqual(['b', 'c']);
  expect(cache.bytes).toBe(0);
});
