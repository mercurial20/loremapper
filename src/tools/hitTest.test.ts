import { describe, expect, it } from 'vitest';
import { Geo } from '../core/geo';
import { flatMap } from '../core/planet';
import { emptyDocument, type PathFeature } from '../model/types';
import { hitPath, type HitContext } from './hitTest';

describe('picking a physically thin river', () => {
  it.each([0.25, 4, 1000])('keeps a six-pixel tolerance at zoom %s', (zoom) => {
    const river: PathFeature = { id: 'r', kind: 'river', points: [[100, 100], [200, 100]], width: 0.002, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: false, name: '', hidden: false, locked: false };
    const ctx: HitContext = { geo: new Geo(flatMap(6000, 6000)), zoom, doc: { ...emptyDocument(), paths: { r: river } }, peaks: [], labelBounds: () => null, peakMin: 0, layersVisible: { objects: true, paths: true, territories: true, labels: true, peaks: true } };
    expect(hitPath(ctx, 150, 100 + 5.9 / zoom)).toBe('r');
    expect(hitPath(ctx, 150, 100 + 6.1 / zoom)).toBeNull();
  });
});
