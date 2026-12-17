import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Plan } from '../model/drawn/types';

/** Disposable, local to this browser. No map upgrade and no cache in exports. */
type Key = [string, string];
interface PlanDB extends DBSchema {
  plans: { key: Key; value: { inputs: string; plan: Plan } };
  sizes: { key: Key; value: { key: Key; bytes: number; time: number } };
}

let opened: Promise<IDBPDatabase<PlanDB>> | undefined;
const db = () => (opened ??= openDB<PlanDB>('loremapper-drawn-plans', 1, {
  upgrade(d) {
    d.createObjectStore('plans');
    d.createObjectStore('sizes');
  },
}));

const LIMIT = 48 * 1024 * 1024;
const COUNT = 64;

/** The metadata is kept apart so trimming never reads the other cities. */
async function keep(key: Key, inputs: string, plan: Plan) {
  const bytes = 2 * (inputs.length + JSON.stringify(plan).length);
  if (bytes > LIMIT) return;
  const tx = (await db()).transaction(['plans', 'sizes'], 'readwrite');
  const plans = tx.objectStore('plans');
  const sizes = tx.objectStore('sizes');
  await sizes.put({ key, bytes, time: Date.now() }, key);
  const rows = (await sizes.getAll()).sort((a, b) => b.time - a.time);
  let sum = 0;
  for (const [i, row] of rows.entries()) {
    sum += row.bytes;
    if (i < COUNT && sum <= LIMIT) continue;
    await plans.delete(row.key);
    await sizes.delete(row.key);
  }
  await plans.put({ inputs, plan }, key);
  await tx.done;
}

export const drawnPlans = {
  async read(map: string, id: string, inputs: string) {
    try {
      const row = await (await db()).get('plans', [map, id]);
      if (row?.inputs === inputs && row.plan.place.id === id && row.plan.one.id === id) return row.plan;
    } catch { /* unavailable storage is a cache miss */ }
    return null;
  },
  write(map: string, id: string, inputs: string, plan: Plan) {
    void keep([map, id], inputs, plan).catch(() => { /* quota errors must not affect map saves */ });
  },
};

export async function forgetPlans(map: string) {
  try {
    const tx = (await db()).transaction(['plans', 'sizes'], 'readwrite');
    for (const key of await tx.objectStore('sizes').getAllKeys()) {
      if (key[0] !== map) continue;
      await tx.objectStore('plans').delete(key);
      await tx.objectStore('sizes').delete(key);
    }
    await tx.done;
  } catch { /* independent of the map database */ }
}
