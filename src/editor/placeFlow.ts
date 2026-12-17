import { create } from 'zustand';
import { t } from '../i18n';
import { packWater } from '../persistence/placeWater';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { AreaLand } from '../terrain/areaLand';
import type { FlowFrame } from '../terrain/flowGrid';
import type { FlowRequest } from '../terrain/flow.worker';
import { placeWater } from '../terrain/placeWater';
import type { RasterLayer } from '../terrain/TerrainModel';

type View = { land: AreaLand | null; frame: FlowFrame | null; paused: boolean; changing: boolean };
const off: View = { land: null, frame: null, paused: false, changing: false };
export const usePlaceFlow = create<View>(() => off);

/** One running place. Keep the last picture until the replacement is on the map. Only
 * one request may be in flight, even when the ground changes faster than it is drawn. */
class PlaceFlow {
  private worker: Worker | null = null;
  private show: ((frame: FlowFrame | null) => void) | null = null;
  private unsub: (() => void)[] = [];
  private busy = false;
  private refresh: 'reset' | 'reshape' | null = null;
  private timer = 0;
  private saved?: FlowFrame;
  private recycle?: Float32Array<ArrayBuffer>;

  start(land: AreaLand, show: (frame: FlowFrame | null) => void, saved?: FlowFrame) {
    this.stop();
    this.show = show;
    try {
      const worker = new Worker(new URL('../terrain/flow.worker.ts', import.meta.url), { type: 'module' });
      this.worker = worker;
      worker.onmessage = ({ data }: MessageEvent<FlowFrame>) => {
        if (this.worker !== worker) return;
        this.busy = false;
        this.recycle = usePlaceFlow.getState().frame?.data;
        show(data);
        usePlaceFlow.setState({ frame: data, changing: !!this.refresh });
        this.schedule();
      };
      worker.onerror = () => {
        if (this.worker === worker) this.failed();
      };
      usePlaceFlow.setState({ land });
      const changed = (layer: RasterLayer) => {
        if (layer === 'height' || layer === 'lake') this.reshape();
      };
      const visible = () => this.schedule();
      document.addEventListener('visibilitychange', visible);
      this.unsub = [
        () => document.removeEventListener('visibilitychange', visible),
        land.model.subscribe(changed),
        land.model.onRedraw(changed),
        useDoc.subscribe((s, prev) => {
          if (s.doc.sources !== prev.doc.sources || s.doc.paths !== prev.doc.paths) this.reshape();
        }),
      ];
      if (land.middle) this.unsub.push(land.middle.model.subscribe(changed));
      this.reset();
      this.saved = saved;
    } catch {
      this.failed();
    }
  }

  private failed() {
    this.stop();
    useEditor.getState().notify(t('Could not calculate the water in this place.'));
  }

  private reshape() {
    this.refresh ??= 'reshape';
    usePlaceFlow.setState({ changing: true });
    this.schedule();
  }

  reset() {
    this.saved = undefined;
    this.refresh = 'reset';
    usePlaceFlow.setState({ changing: true });
    this.schedule();
  }

  pause() {
    usePlaceFlow.setState((s) => ({ paused: !s.paused }));
    this.schedule();
  }

  private schedule() {
    clearTimeout(this.timer);
    const { paused, frame } = usePlaceFlow.getState();
    if (this.busy || !this.worker || document.hidden || (!this.refresh && (paused || frame?.still))) return;
    this.timer = window.setTimeout(() => {
      try {
        this.send();
      } catch {
        this.failed();
      }
    }, this.refresh === 'reshape' ? 120 : this.refresh ? 0 : 40);
  }

  private send() {
    const { land } = usePlaceFlow.getState();
    if (!land || !this.worker) return;
    const request: FlowRequest = { recycle: this.recycle };
    const transfer: Transferable[] = this.recycle ? [this.recycle.buffer] : [];
    if (this.refresh) {
      const { paths, sources } = useDoc.getState().doc;
      const grid = placeWater(land, paths, sources);
      request.grid = grid;
      request.saved = this.saved;
      this.saved = undefined;
      request.reset = this.refresh === 'reset';
      transfer.push(grid.bed.buffer, grid.depth.buffer, grid.drains.buffer);
      if (grid.lakes) transfer.push(grid.lakes.buffer);
    }
    this.refresh = null;
    this.busy = true;
    this.worker.postMessage(request, transfer);
    this.recycle = undefined;
  }

  keep() {
    const { land, frame } = usePlaceFlow.getState();
    if (!land || !frame || this.refresh || !useDoc.getState().doc.areas[land.id]) return;
    const water = packWater(land, frame);
    useDoc.getState().commit(t('Keep water on the map'), (doc) => {
      const area = doc.areas[land.id];
      return { areas: { ...doc.areas, [land.id]: { ...area, kernel: land.kernelVersion, water } } };
    });
    this.stop();
  }

  clear(id: string) {
    useDoc.getState().commit(t('Remove saved water'), (doc) => {
      const { water: _water, ...area } = doc.areas[id];
      return { areas: { ...doc.areas, [id]: area } };
    });
  }

  stop() {
    clearTimeout(this.timer);
    this.unsub.forEach((stop) => stop());
    this.unsub = [];
    this.worker?.terminate();
    this.worker = null;
    this.show?.(null);
    this.show = null;
    this.saved = undefined;
    this.recycle = undefined;
    this.busy = false;
    this.refresh = null;
    usePlaceFlow.setState(off);
  }
}

export const placeFlow = new PlaceFlow();
