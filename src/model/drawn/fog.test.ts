import { describe, expect, it } from 'vitest';
import { readDrawn } from '../../persistence/drawnMaps';
import { fogAt, hasFog, withFog } from './fog';
import { emptyDrawn, type DrawnDoc, type FogStroke } from './types';

const stroke = (p: Partial<FogStroke>): FogStroke => ({ id: Math.random().toString(), hide: true, r: 100, pts: [[500, 500]], dense: 1, soft: 0.5, ...p });
const map = (kind?: 'planet'): DrawnDoc => ({ ...emptyDrawn('x', 4000, 2000, 'land'), ...(kind ? { kind } : {}) });

describe('the fog of war on a drawn map', () => {
  it('is whole about the brush’s middle and fades to nothing at its edge', () => {
    const d = withFog(map(), [stroke({ pts: [[500, 500], [900, 500]] })]);
    expect(fogAt(d, 700, 500)).toBe(1);
    expect(fogAt(d, 700, 549)).toBe(1);
    expect(fogAt(d, 700, 575)).toBeCloseTo(0.5);
    expect(fogAt(d, 700, 601)).toBe(0);
  });

  it('goes by the order of the strokes, each as dense as it was laid', () => {
    const d = withFog(map(), [stroke({ dense: 0.5 }), stroke({ dense: 0.5 })]);
    expect(fogAt(d, 500, 500)).toBeCloseTo(0.75);
    expect(fogAt(withFog(d, [stroke({ hide: false })]), 500, 500)).toBe(0);
    const all = { ...map(), fog: { all: 1, strokes: [stroke({ hide: false })] } };
    expect([fogAt(all, 500, 500), fogAt(all, 2000, 500)]).toEqual([0, 1]);
  });

  it('covers all within an outline, and some way past it', () => {
    const d = withFog(map(), [stroke({ ring: true, r: 20, pts: [[1000, 500], [2000, 500], [2000, 1500], [1000, 1500]] })]);
    expect(fogAt(d, 1500, 1000)).toBe(1);
    expect(fogAt(d, 995, 1000)).toBe(1);
    expect(fogAt(d, 975, 1000)).toBe(0);
  });

  it('goes on over a planet’s seam', () => {
    const over = [stroke({ pts: [[3900, 500], [4300, 500]] })];
    expect(fogAt(withFog(map('planet'), over), 200, 500)).toBe(1);
    expect(fogAt(withFog(map(), over), 200, 500)).toBe(0);
  });

  it('is not there where only clearing was done, nor on a map of before', () => {
    expect(hasFog(withFog(map(), [stroke({ hide: false })]).fog)).toBe(false);
    const { fog: _f, ...view } = map().view;
    const old = readDrawn({ ...map(), view } as DrawnDoc);
    expect([old.fog, old.view.fog, fogAt(old, 500, 500)]).toEqual([undefined, true, 0]);
  });
});
