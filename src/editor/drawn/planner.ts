import type { DrawnDoc, DrawnPlace, Settled, StreetPlan } from '../../model/drawn/types';
import type { PlanAnswer, PlanAsk, PlanProgress } from './plan.worker';

type Progress = (draft: StreetPlan) => void;
export type Planner = (doc: DrawnDoc, place: DrawnPlace, one: Settled, kind?: PlanAsk['kind'], progress?: Progress) => Promise<PlanAnswer>;

/** One worker per lane. A manual trial never waits behind a speculative town. */
export function planner() {
  let worker: Worker | null = null;
  let asked = 0;
  const waiting = new Map<number, { done: (answer: PlanAnswer) => void; progress?: Progress }>();

  function stop(error = 'Aborted') {
    worker?.terminate();
    worker = null;
    for (const [id, w] of waiting) w.done({ id, plan: null, error });
    waiting.clear();
  }

  const plan: Planner = (doc, place, one, kind = 'plan', progress) => {
    if (!worker) {
      worker = new Worker(new URL('./plan.worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = (e) => stop(e.message);
      worker.onmessage = ({ data }: MessageEvent<PlanAnswer | PlanProgress>) => {
        const w = waiting.get(data.id);
        if ('preview' in data) return w?.progress?.(data.preview);
        waiting.delete(data.id);
        if (data.error) console.error('settlement', data.error);
        w?.done(data);
      };
    }
    const id = ++asked;
    worker.postMessage({ id, kind, doc, place, one, preview: !!progress } satisfies PlanAsk);
    return new Promise((done) => waiting.set(id, { done, progress }));
  };
  return { plan, stop };
}
