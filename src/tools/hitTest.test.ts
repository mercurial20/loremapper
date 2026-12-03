import { describe, expect, it } from 'vitest';
import { Geo } from '../core/geo';
import { flatMap } from '../core/planet';
import { emptyDocument, type PathFeature } from '../model/types';
import { hitPath, type HitContext } from './hitTest';

describe('picking a physically thin river', () => {
  it.each([0.25, 4, 1000])('keeps a six-pixel tolerance at zoom %s', (zoom) => {
    const river: PathFeature = { id: 'r', kind: 'river', points: [[100, 100], [200, 100]], width: 0.002, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: false, name: '', hidden: false, locked: false };
    const ctx: HitContext = { geo: new Geo(flatMap(6000, 6000)), zoom, doc: { ...emptyDocument(), paths: { r: river } }, peaks: [], labelBounds: () => null, peakMin: 0, layersVisible: { objects: true, territories: true, labels: true, peaks: true } };
    expect(hitPath(ctx, 150, 100 + 5.9 / zoom)).toBe('r');
    expect(hitPath(ctx, 150, 100 + 6.1 / zoom)).toBeNull();
  });
});

describe('picking a line by its layer', () => {
  const line = (id: string, kind: PathFeature['kind'], y: number): PathFeature => ({ id, kind, points: [[100, y], [200, y]], width: 1, color: '#4f86ad', style: 'solid', taper: false, name: '', hidden: false, locked: false });
  const ctxOf = (layers: Partial<ReturnType<typeof emptyDocument>['systemLayers']>): HitContext => {
    const doc = emptyDocument();
    return {
      geo: new Geo(flatMap(6000, 6000)),
      zoom: 4,
      doc: { ...doc, paths: { river: line('river', 'river', 100), road: line('road', 'road', 300) }, systemLayers: { ...doc.systemLayers, ...layers } },
      peaks: [],
      labelBounds: () => null,
      peakMin: 0,
      layersVisible: { objects: true, territories: true, labels: true, peaks: true },
    };
  };
  const shown = { visible: true, opacity: 1, locked: false };

  it('picks a river and a road, each on its own layer', () => {
    const ctx = ctxOf({});
    expect(hitPath(ctx, 150, 100)).toBe('river');
    expect(hitPath(ctx, 150, 300)).toBe('road');
  });

  it('leaves the rivers when their layer is locked or hidden, the roads still picked (and the other way)', () => {
    for (const off of [{ ...shown, locked: true }, { ...shown, visible: false }]) {
      const rivers = ctxOf({ paths: off });
      expect(hitPath(rivers, 150, 100)).toBeNull();
      expect(hitPath(rivers, 150, 300)).toBe('road');
      const roads = ctxOf({ roads: off });
      expect(hitPath(roads, 150, 100)).toBe('river');
      expect(hitPath(roads, 150, 300)).toBeNull();
    }
  });
});
