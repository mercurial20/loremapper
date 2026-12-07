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

describe('picking a river that narrows upstream', () => {
  // a river along y = 100, 40 cells wide at its mouth (its `width`), drawn 4 cells wide here: its banks at y = 98 and y = 102
  const river: PathFeature = { id: 'r', kind: 'river', points: [[100, 100], [200, 100]], width: 40, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: true, name: '', hidden: false, locked: false };
  const ctx = (riverBank?: HitContext['riverBank']): HitContext => ({ geo: new Geo(flatMap(6000, 6000)), zoom: 20, doc: { ...emptyDocument(), paths: { r: river } }, peaks: [], labelBounds: () => null, peakMin: 0, layersVisible: { objects: true, territories: true, labels: true, peaks: true }, riverBank });
  const bank = (_x: number, y: number) => Math.abs(y - 100) - 2;

  it('is picked on its water as it is drawn there and a few pixels beside it, not on the land within its greatest breadth', () => {
    const c = ctx(bank);
    expect(hitPath(c, 150, 100)).toBe('r');
    expect(hitPath(c, 150, 101.9)).toBe('r');
    // (six pixels are 0.3 of a cell here: just past the bank still the river, a cell past it the land)
    expect(hitPath(c, 150, 102.25)).toBe('r');
    expect(hitPath(c, 150, 103)).toBeNull();
    expect(hitPath(c, 150, 115)).toBeNull();
  });

  it('without the drawn banks it is picked within half its greatest breadth, as before', () => {
    expect(hitPath(ctx(), 150, 115)).toBe('r');
  });
});

describe('picking a line among thousands', () => {
  // (a line the pointer is nowhere near is passed over by the rectangle of its points: the curve through them swings past that rectangle at a turn)
  const turn: PathFeature = { id: 't', kind: 'road', points: [[100, 100], [200, 100], [200, 200], [100, 200]], width: 1, color: '#4f86ad', style: 'solid', taper: false, name: '', hidden: false, locked: false };
  const ctx: HitContext = { geo: new Geo(flatMap(6000, 6000)), zoom: 4, doc: { ...emptyDocument(), paths: { t: turn } }, peaks: [], labelBounds: () => null, peakMin: 0, layersVisible: { objects: true, territories: true, labels: true, peaks: true } };

  it('is picked on its curve where the curve lies outside its points', () => {
    expect(hitPath(ctx, 212.5, 150)).toBe('t');
    expect(hitPath(ctx, 200, 100)).toBe('t');
  });

  it('is not picked away from it', () => {
    expect(hitPath(ctx, 230, 150)).toBeNull();
    expect(hitPath(ctx, 150, 150)).toBeNull();
    expect(hitPath(ctx, 1500, 1500)).toBeNull();
  });
});
