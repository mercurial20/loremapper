import { describe, expect, it } from 'vitest';
import { RU } from './drawn.ru';

/** The drawn maps' texts: each that is shown has its Russian, with the same places to fill in, and none is left over. */
const sources = import.meta.glob<string>('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });

const shown = new Set<string>();
for (const [path, text] of Object.entries(sources)) {
  if (/\.test\.ts$/.test(path) || !(/i18n\/drawn'/.test(text) || path === './drawn.ts')) continue;
  for (const m of text.matchAll(/\b(?:say|W_)\(\s*'((?:[^'\\]|\\.)*)'/g)) shown.add(m[1]);
}
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('the drawn maps’ texts', () => {
  it('finds them', () => expect(shown.size).toBeGreaterThan(150));
  it('has each in Russian', () => expect([...shown].filter((k) => !RU[k])).toEqual([]));
  it('keeps none that is not shown', () => expect(Object.keys(RU).filter((k) => !shown.has(k))).toEqual([]));
  it('fills in the same places', () => expect(Object.entries(RU).filter(([k, v]) => holes(k).join() !== holes(v).join())).toEqual([]));
});
