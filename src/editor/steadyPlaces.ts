import { useDoc } from '../store/docStore';
import type { AreaLand } from '../terrain/areaLand';
import type { FlowRequest } from '../terrain/flow.worker';
import type { FlowFrame } from '../terrain/flowGrid';
import { placeWater } from '../terrain/placeWater';

/** Only one place grid in flight, even when several rivers meet the view.
 * Replacing or evicting a request invalidates its reply, including after undo. */
export class SteadyPlaces {
  private worker: Worker | null = null;
  private busy: { land: AreaLand | null } | null = null;
  private waiting = new Map<AreaLand, number>();
  private timer = 0;
  private show: (land: AreaLand, frame: FlowFrame | null) => void;

  constructor(show: (land: AreaLand, frame: FlowFrame | null) => void) {
    this.show = show;
  }

  request(land: AreaLand) {
    this.waiting.set(land, performance.now() + 150);
    this.schedule();
  }

  cancel(land: AreaLand) {
    this.waiting.delete(land);
    if (this.busy?.land === land) this.busy.land = null;
  }

  dispose() {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.waiting.clear();
    this.busy = null;
  }

  private schedule() {
    if (this.busy || !this.waiting.size) return;
    clearTimeout(this.timer);
    const due = Math.min(...this.waiting.values());
    this.timer = window.setTimeout(() => this.next(), Math.max(0, due - performance.now()));
  }

  private next() {
    const land = [...this.waiting].find(([, due]) => due <= performance.now())?.[0];
    if (!land || this.busy) return this.schedule();
    this.waiting.delete(land);
    const { paths, sources } = useDoc.getState().doc;
    if (!land.channels.length && !Object.values(sources).some((s) => land.holds(...s.at))) {
      this.show(land, null);
      return this.schedule();
    }
    const grid = placeWater(land, paths, sources);
    if (!grid.changedBed) {
      this.show(land, null);
      return this.schedule();
    }
    if (!this.worker) {
      this.worker = new Worker(new URL('../terrain/flow.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }: MessageEvent<FlowFrame>) => {
        if (this.busy?.land && !this.waiting.has(this.busy.land)) this.show(this.busy.land, data);
        this.busy = null;
        this.schedule();
      };
      this.worker.onerror = (error) => {
        console.warn('Could not update the water in this place', error.message);
        this.worker?.terminate();
        this.worker = null;
        this.busy = null;
        this.schedule();
      };
    }
    this.busy = { land };
    const transfer = [grid.bed.buffer, grid.depth.buffer, grid.drains.buffer];
    if (grid.lakes) transfer.push(grid.lakes.buffer);
    this.worker.postMessage({ grid, steady: true } satisfies FlowRequest, transfer);
  }
}
