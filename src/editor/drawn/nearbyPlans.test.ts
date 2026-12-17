import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyDrawn, PLAIN_WISH, type DrawnDoc, type DrawnPlace, type Plan } from '../../model/drawn/types';
import type { ViewGoal } from '../../render/drawn/Stage';
import { useDrawn } from '../../store/drawn';
import { neighbourhood, planKey } from './buildGenerated';
import { destinations, nearbyPlans } from './nearbyPlans';
import type { Planner } from './planner';

const S = useDrawn.getState;
const place = (id: string, x: number): DrawnPlace => ({
  ...PLAIN_WISH, id, x: x - 300, y: 4700, w: 600, h: 600, name: id, buildings: [], plots: [], settled: [],
  settlement: { pending: true, seed: 13, role: 'market', resource: 'grain', people: 1000, showAt: 300 },
});
const map = (): DrawnDoc => ({
  ...emptyDrawn('map', 40000, 10000, 'land'),
  places: { a: place('a', 5000), b: place('b', 8000), c: place('c', 11000) },
});
const view = (x = 5000, mpp = 5): ViewGoal => ({ x, y: 5000, mpp, now: { x, y: 5000, mpp }, w: 1600, h: 1000 });
const tick = () => vi.advanceTimersByTimeAsync(0);
const cleanup: (() => void)[] = [];

function setup(cores = 8) {
  const calls: { id: string; finish: () => void; preview: () => void }[] = [];
  const memory = new Map<string, Plan>();
  const cache = {
    read: async (_map: string, _id: string, inputs: string) => memory.get(inputs) ?? null,
    write: (_map: string, _id: string, inputs: string, plan: Plan) => { memory.set(inputs, plan); },
  };
  const preview = vi.fn();
  const plan: Planner = async (_doc, p, one, _kind, progress) => new Promise((done) => {
    const made = { place: { ...p, settled: [one] }, one, streets: [] };
    calls.push({ id: p.id, finish: () => done({ id: calls.length, plan: made }), preview: () => progress?.({ streets: [], buildings: [] }) });
  });
  function open() {
    const queue = nearbyPlans({ preview }, cache, () => ({ plan, stop: vi.fn() }), cores);
    const off = useDrawn.subscribe(queue.changed);
    function close() { off(); queue.stop(); }
    cleanup.push(close);
    return { view: queue.view, close };
  }
  return { ...open(), open, calls, memory, preview };
}

describe('settlements on the way into a drawn map', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    S().open(map());
    S().set({ planet: false, dialog: null });
  });
  afterEach(() => {
    for (const close of cleanup.splice(0)) close();
    vi.useRealTimers();
  });

  it('puts the zoom anchor first, then the middle, then the other side of the seam', () => {
    const d = map();
    const v = view();
    expect(destinations(d, v, null).target?.id).toBe('a');
    expect(destinations(d, { ...v, focus: [8000, 5000] }, null).target?.id).toBe('b');
    expect(destinations(d, v, 'c').target?.id).toBe('c');
    expect(destinations(d, v, null).near.map((p) => p.id)).toEqual(['b', 'c']);
    d.kind = 'planet';
    d.places.z = place('z', d.w - 200);
    expect(destinations(d, view(100), null).target?.id).toBe('z');
  });

  it('starts during zoom, reuses a moving request, commits only on arrival and respects undo', async () => {
    const q = setup();
    const original = S().doc;
    q.view({ ...view(), now: view(5000, 40) });
    await tick();
    expect(q.calls).toHaveLength(1);
    q.calls[0].finish();
    await tick();
    expect(S().doc).toBe(original);
    q.view(view(5015));
    await tick();
    expect(q.calls).toHaveLength(1);
    expect(S().past).toHaveLength(1);
    expect(S().doc!.places.a.settlement?.pending).toBe(false);
    S().undo();
    q.view(view());
    await tick();
    expect(S().doc).toBe(original);
    expect(S().future).toHaveLength(1);
  });

  it('uses an in-flight neighbour without asking twice, even after a small pan', async () => {
    const q = setup();
    q.view(view(5000, 20));
    await vi.advanceTimersByTimeAsync(500);
    expect(q.calls.map((c) => c.id)).toEqual(['a']);
    q.calls[0].finish();
    await tick();
    expect(q.calls[1].id).toBe('b');
    expect(S().saved).toBe(true);
    expect(S().past).toHaveLength(0);
    q.view(view(8000));
    await tick();
    q.calls[1].preview();
    q.view(view(8015));
    await tick();
    expect(q.preview).toHaveBeenCalledWith(S().doc!.places.b, expect.anything());
    expect(q.calls).toHaveLength(2);
    q.calls[1].finish();
    await tick();
    expect(S().doc!.places.a.settled).toHaveLength(0);
    expect(S().doc!.places.b.settled).toHaveLength(1);
  });

  it('keeps a warmed plan across reopening without marking the map edited', async () => {
    const q = setup();
    const initial = S().doc!;
    q.view(view(5000, 20));
    await vi.advanceTimersByTimeAsync(500);
    q.calls[0].finish();
    await tick();
    expect(q.memory.size).toBe(1);
    q.close();
    expect(S().doc).toBe(initial);
    expect(S().saved).toBe(true);
    S().open(structuredClone(initial));
    q.open().view(view());
    await tick();
    expect(q.calls.filter((c) => c.id === 'a')).toHaveLength(1);
    expect(S().doc!.places.a.settled).toHaveLength(1);
  });

  it('rejects obsolete plans after road edits and never replaces hand-drawn streets', async () => {
    const q = setup();
    q.view(view());
    await tick();
    S().apply('', (d) => ({ ...d, lines: { r: { id: 'r', kind: 'road', width: 4, wind: 0, pts: [[5000, 5000], [6000, 5000]] } } }));
    await tick();
    q.calls[0].finish();
    await tick();
    expect(q.calls).toHaveLength(2);
    expect(S().doc!.places.a.settled).toHaveLength(0);
    S().apply('', (d) => ({ ...d, lines: { r: { ...d.lines.r, place: 'a' } } }));
    q.calls[1].finish();
    await tick();
    expect(S().doc!.lines.r.place).toBe('a');
    expect(S().doc!.places.a.settled).toHaveLength(0);
  });

  it('invalidates only for local planning inputs, including ground, biomes, and the settlement seed', () => {
    const d = map();
    const key = (doc: DrawnDoc) => planKey(neighbourhood(doc, doc.places.a), doc.places.a);
    const k = key(d);
    expect(key({ ...d, name: 'new', places: { ...d.places, c: place('c', 21000) } })).toBe(k);
    const stroke = { id: 's', pts: [[5000, 5000] as [number, number]], r: 80 };
    expect(key({ ...d, ground: [{ ...stroke, rough: 0, kind: 'water' }] })).not.toBe(k);
    expect(key({ ...d, cover: [{ ...stroke, biome: 'pine', density: 1 }] })).not.toBe(k);
    d.places.a.settlement!.seed++;
    expect(key(d)).not.toBe(k);
  });

  it('keeps an off-screen reply for later without editing the map', async () => {
    const q = setup();
    const initial = S().doc;
    q.view(view());
    await tick();
    q.view(view(28000, 4));
    q.calls[0].finish();
    await tick();
    expect(S().doc).toBe(initial);
    expect(S().past).toHaveLength(0);
    q.view(view());
    await tick();
    expect(q.calls).toHaveLength(1);
    expect(S().doc!.places.a.settled).toHaveLength(1);
  });

  it('leaves locked, hidden and manually occupied frames alone', async () => {
    const q = setup();
    const d = map();
    d.places.a.locked = true;
    d.places.b.hidden = true;
    d.places.c.plots.push({ id: 'plot', x: 11000, y: 5000, w: 10, d: 10, rot: 0, use: 'strip' });
    S().open(d);
    q.view(view());
    await vi.advanceTimersByTimeAsync(500);
    expect(q.calls).toHaveLength(0);
    expect(S().doc).toBe(d);
  });

  it('does not prefetch on small machines or during player view and ignores late replies on close', async () => {
    const q = setup(2);
    q.view(view(5000, 20));
    await vi.advanceTimersByTimeAsync(1000);
    S().apply('', (d) => ({ ...d, view: { ...d.view, players: true } }));
    q.view(view());
    await tick();
    expect(q.calls).toHaveLength(0);
    S().undo();
    await tick();
    expect(q.calls).toHaveLength(1);
    q.close();
    q.calls[0].finish();
    await tick();
    expect(S().doc!.places.a.settled).toHaveLength(0);
    expect(q.memory.size).toBe(0);
  });
});
