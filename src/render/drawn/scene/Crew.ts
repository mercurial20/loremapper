import type { DrawnDoc } from '../../../model/drawn/types';
import type { DrawnPatch } from '../../../model/drawn/changes';
import type { Asked, FromCrew, Made, ToCrew } from '../crew.worker';

/*
 * The workers that make the pieces of the picture. What is wanted is told anew for each frame,
 * the most wanted first, so what has left the view before its turn came is never made.
 */

export interface Job {
  key: string;
  ask: Asked;
  done(made: Made | null): void;
}

/** How many jobs a worker is given ahead: the next is at hand when one is finished. */
const AHEAD = 2;

export class Crew {
  private hands: { worker: Worker; jobs: Map<number, Job> }[] = [];
  private lists = new Map<object, Job[]>();
  private busy = new Set<string>();
  private told = 0;
  private gone = false;
  private after: () => void;

  constructor(after: () => void, most = 6) {
    this.after = after;
    const n = Math.max(1, Math.min(most, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      const hand = { worker: new Worker(new URL('../crew.worker.ts', import.meta.url), { type: 'module' }), jobs: new Map<number, Job>() };
      hand.worker.onmessage = (e: MessageEvent<FromCrew>) => {
        const job = hand.jobs.get(e.data.id);
        if (!job || this.gone) return;
        hand.jobs.delete(e.data.id);
        this.busy.delete(job.key);
        if (e.data.error) console.error('drawn map', job.key, e.data.error);
        job.done(e.data.made);
        this.feed();
        this.after();
      };
      this.hands.push(hand);
    }
  }

  tell(m: ToCrew) {
    for (const h of this.hands) h.worker.postMessage(m);
  }

  /** What one picture wants now (the screen's, or one to save), the most wanted first. */
  want(of: object, jobs: Job[]) {
    if (jobs.length) this.lists.set(of, jobs);
    else this.lists.delete(of);
    this.feed();
  }

  making(key: string) {
    return this.busy.has(key);
  }

  get idle() {
    return !this.lists.size && this.hands.every((h) => !h.jobs.size);
  }

  destroy() {
    this.gone = true;
    for (const h of this.hands) h.worker.terminate();
    this.lists.clear();
  }

  private next(): Job | undefined {
    for (const [of, list] of this.lists) {
      while (list.length) {
        const job = list.shift()!;
        if (!this.busy.has(job.key)) return job;
      }
      this.lists.delete(of);
    }
    return undefined;
  }

  private feed() {
    for (let ahead = 1; ahead <= AHEAD; ahead++)
      for (const h of this.hands) {
        if (h.jobs.size >= ahead) continue;
        const job = this.next();
        if (!job) return;
        const id = ++this.told;
        h.jobs.set(id, job);
        this.busy.add(job.key);
        h.worker.postMessage({ type: 'make', id, ask: job.ask } satisfies ToCrew);
      }
  }
}

export type { DrawnDoc, DrawnPatch };
