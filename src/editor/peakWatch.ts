import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { landStats } from '../terrain/landStats';
import { detectPeaks, resolvePeaks, type DetectedPeak } from '../terrain/peaks';
import { refreshGeographyIfShown } from './geography/current';
import type { OpenMap } from './mapLayers';

/**
 * The summits of the open map: found again a moment after the land changes, set against what the
 * map maker named or took off, and handed to the layer that draws them.
 */
export class PeakWatch {
  private timer = 0;
  private detected: DetectedPeak[] = [];

  private map: OpenMap;

  constructor(map: OpenMap) {
    this.map = map;
  }

  /** The map is closed: nothing is waited for, nothing remembered. */
  reset() {
    clearTimeout(this.timer);
    this.detected = [];
  }

  schedule(delay = 450) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.compute(), delay);
  }

  private compute() {
    const model = this.map.model;
    if (!model) return;
    // a summit is the highest point within ~160 km on a planet; on a flat map,
    // within a fortieth of its width (the search cost grows with the radius in cells)
    const geo = model.geo;
    this.detected = detectPeaks(model, 300, geo.flat ? (geo.W * geo.cellKm) / 40 : 160);
    const anns = Object.values(useDoc.getState().doc.peaks);
    useEditor.getState().set({ peaks: resolvePeaks(model, this.detected, anns), landStats: landStats(model) });
    refreshGeographyIfShown();
  }

  /** Re-apply annotations to the last detection (cheap; no terrain scan). */
  resolveNow() {
    const model = this.map.model;
    if (!model) return;
    useEditor.getState().set({ peaks: resolvePeaks(model, this.detected, Object.values(useDoc.getState().doc.peaks)) });
  }

  /** Hand the peaks to the layer that draws them. */
  push() {
    const L = this.map.layers;
    if (!L) return;
    const { doc } = useDoc.getState();
    const sel = useEditor.getState().selection.find((s) => s.kind === 'peak')?.id ?? null;
    L.peaks.setPeaks(useEditor.getState().peaks, doc.view.peakMinElevation, sel);
    this.map.renderer?.requestRender();
  }
}
