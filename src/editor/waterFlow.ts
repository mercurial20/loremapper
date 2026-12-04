import type { MapRenderer } from '../render/MapRenderer';
import { useDoc } from '../store/docStore';
import { useDrawProbes } from '../store/viewInfo';
import type { TerrainModel } from '../terrain/TerrainModel';

/*
 * The rivers' running current. The map is drawn only when something changes; for the current to
 * run it must be drawn again and again. So it is, a few times a second, but only while it can be
 * seen: the switch is on, the view is close enough for the current's strokes to be drawn, a river
 * lies in or near the view, and the page is shown.
 */

/** The current's strokes are drawn from this close, m a pixel (see the terrain shader, a river's bank close up). */
const SHOWN_UNDER_M = 8;
/** The map is drawn anew this often while the current runs, ms. */
const FRAME_MS = 50;
/** The time given to the map goes round after this long, s: a whole number of the current's turns (7 s each), so nothing jumps, and small enough to stay exact. */
const ROUND_S = 700;

class WaterFlow {
  private renderer: MapRenderer | null = null;
  private model: TerrainModel | null = null;
  private unsubs: (() => void)[] = [];
  private timer = 0;
  /** Where the rivers lie: each one's bounds, cells (worked out again when the map's lines change). */
  private bounds: [number, number, number, number][] = [];
  private paths: unknown = null;

  mount(renderer: MapRenderer, model: TerrainModel) {
    this.unmount();
    this.renderer = renderer;
    this.model = model;
    const check = () => this.check();
    this.unsubs = [renderer.onView(check), useDrawProbes.subscribe(check), useDoc.subscribe(check)];
    document.addEventListener('visibilitychange', check);
    this.unsubs.push(() => document.removeEventListener('visibilitychange', check));
    this.check();
  }

  unmount() {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    this.stop();
    this.renderer = null;
    this.model = null;
    this.paths = null;
    this.bounds = [];
  }

  /** Whether a river lies in the view or near it. */
  private riverInView(): boolean {
    const { renderer } = this;
    if (!renderer) return false;
    const paths = useDoc.getState().doc.paths;
    if (paths !== this.paths) {
      this.paths = paths;
      this.bounds = [];
      for (const p of Object.values(paths)) {
        if (p.kind !== 'river' || p.hidden || p.points.length < 2) continue;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const [x, y] of p.points) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
        // (a river is broader than its line)
        this.bounds.push([x0 - p.width, y0 - p.width, x1 + p.width, y1 + p.width]);
      }
    }
    const cam = renderer.camera;
    const hw = cam.viewW / cam.zoom / 2;
    const hh = cam.viewH / cam.zoom / 2;
    for (const [x0, y0, x1, y1] of this.bounds) if (cam.x + hw >= x0 && cam.x - hw <= x1 && cam.y + hh >= y0 && cam.y - hh <= y1) return true;
    return false;
  }

  private check() {
    const { renderer, model } = this;
    const probes = useDrawProbes.getState();
    const runs = !!renderer && !!model && probes.waterFlow && probes.coverDetail && !document.hidden && (model.geo.kmPerCellY * 1000) / renderer.camera.zoom < SHOWN_UNDER_M && this.riverInView();
    if (runs && !this.timer) this.timer = window.setInterval(() => this.renderer?.setFlowTime((performance.now() / 1000) % ROUND_S), FRAME_MS);
    else if (!runs) this.stop();
  }

  private stop() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = 0;
  }
}

export const waterFlow = new WaterFlow();
