import { useEditor } from '../../store/editorStore';
import type { GenResult, GeneratorId, WorldRequest } from '../../terrain/generators/contract';
import type { WorkerReply, WorkerRequest } from '../../terrain/generators/worker';
import { t } from '../../i18n';

/*
 * The generators run in a worker (terrain/generators/worker.ts). Here is the editor's side of it:
 * a worker kept for the dialog's small pictures, and one started for each map that is made.
 */

const newWorker = () => new Worker(new URL('../../terrain/generators/worker.ts', import.meta.url), { type: 'module' });

/** A long-lived worker that draws small pictures of worlds (the dialog's previews); stale requests are dropped. */
export class PreviewWorker {
  private w = newWorker();
  private id = 0;
  private waiting = new Map<number, (img: ImageData | null) => void>();
  constructor() {
    this.w.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data;
      if (m.kind === 'picture') this.waiting.get(m.id)?.(new ImageData(new Uint8ClampedArray(m.image), m.w, m.h));
      else if (m.kind === 'error' && m.id !== undefined) this.waiting.get(m.id)?.(null);
      if ((m.kind === 'picture' || m.kind === 'error') && m.id !== undefined) this.waiting.delete(m.id);
    };
  }
  render(generator: GeneratorId, request: WorldRequest): Promise<ImageData | null> {
    const id = ++this.id;
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.w.postMessage({ kind: 'picture', id, generator, request } satisfies WorkerRequest);
    });
  }
  dispose() {
    this.w.terminate();
    for (const r of this.waiting.values()) r(null);
    this.waiting.clear();
  }
}

/** A generation the map maker called off. */
export class Cancelled extends Error {}

/** Have a generator make a world, in a worker; the busy overlay shows its progress and can cancel it. */
export function generateInWorker(generator: GeneratorId, request: WorldRequest): Promise<GenResult> {
  return new Promise((resolve, reject) => {
    const w = newWorker();
    const done = () => {
      w.terminate();
      useEditor.getState().set({ busyCancel: null });
    };
    useEditor.getState().set({
      busyCancel: () => {
        done();
        reject(new Cancelled(t('Generation cancelled')));
      },
    });
    w.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data;
      if (m.kind === 'progress') {
        const pct = m.fraction > 0 && m.fraction < 1 ? ` ${Math.round(m.fraction * 100)}%` : '';
        useEditor.getState().set({ busy: `${m.stage}…${pct}` });
      } else if (m.kind === 'done') {
        done();
        resolve(m.result);
      } else if (m.kind === 'error') {
        done();
        reject(new Error(m.error));
      }
    };
    w.onerror = (e) => {
      done();
      reject(new Error(e.message));
    };
    w.postMessage({ kind: 'generate', generator, request } satisfies WorkerRequest);
  });
}
