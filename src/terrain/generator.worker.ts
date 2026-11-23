import { generate, generateOnEarth, previewImage, type GenParams } from './generator';
import { parseLandLibrary, setLandLibrary } from './gen/realLand';
import { parseEarth, setEarth } from './gen/earth';
import { decodeTile, tileUrl, type Tile } from './gen/tiles';

const file = (name: string) =>
  fetch(`${import.meta.env.BASE_URL}relief/${name}`)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .catch(() => null);
/**
 * The libraries, loaded once: of real land (public/relief/land.bin: without it the generator
 * carves the land itself) and of the whole Earth (earth.bin: with it, and the Earth's own tiles
 * over the net, a map's land is laid of whole pieces of the real Earth).
 */
let libraries: Promise<void> | null = null;
const loadLibraries = () =>
  (libraries ??= Promise.all([
    file('land.bin').then(async (b) => {
      if (b) setLandLibrary(await parseLandLibrary(b));
    }),
    file('earth.bin').then(async (b) => {
      if (b) setEarth(await parseEarth(b));
    }),
  ])
    .then(() => {})
    .catch(() => {}));

/** A tile is waited for this long, ms; and this many tiles are kept (a preview and the map made after it read the same places). */
const TILE_WAIT = 20000;
const TILES_KEPT = 160;
const tiles = new Map<string, Promise<Tile | undefined>>();
/** A tile of the Earth's heights, over the net: undefined if it cannot be had. */
const fetchTile = (z: number, x: number, y: number): Promise<Tile | undefined> => {
  const key = `${z}/${x}/${y}`;
  const kept = tiles.get(key);
  if (kept) return kept;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TILE_WAIT);
  const tile = fetch(tileUrl(z, x, y), { signal: stop.signal })
    .then((r) => (r.ok ? r.arrayBuffer() : undefined))
    .then((b) => (b ? decodeTile(b) : undefined))
    .catch(() => undefined)
    .finally(() => clearTimeout(timer));
  tiles.set(key, tile);
  if (tiles.size > TILES_KEPT) tiles.delete(tiles.keys().next().value as string);
  // (a tile that could not be had is asked for again the next time)
  void tile.then((t) => {
    if (!t) tiles.delete(key);
  });
  return tile;
};

export type WorkerRequest = { kind: 'generate'; params: GenParams } | { kind: 'preview'; id: number; params: GenParams };
export type WorkerReply =
  | { kind: 'progress'; stage: string; fraction: number }
  | { kind: 'done'; result: ReturnType<typeof generate> }
  | { kind: 'preview'; id: number; image: Uint8ClampedArray; w: number; h: number }
  | { kind: 'error'; id?: number; error: string };

const post = (m: WorkerReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

async function answer(req: WorkerRequest) {
  await loadLibraries();
  try {
    if (req.kind === 'preview') {
      const r = await generateOnEarth(req.params, () => {}, fetchTile);
      const image = previewImage(r, req.params.W);
      post({ kind: 'preview', id: req.id, image, w: req.params.W, h: req.params.H }, [image.buffer as ArrayBuffer]);
      return;
    }
    let last = 0;
    let lastStage = '';
    const r = await generateOnEarth(
      req.params,
      (stage, fraction) => {
        const now = performance.now();
        if (stage === lastStage && now - last < 120) return;
        last = now;
        lastStage = stage;
        post({ kind: 'progress', stage, fraction });
      },
      fetchTile,
    );
    const transfer: Transferable[] = [r.height.buffer as ArrayBuffer];
    if (r.biome) transfer.push(r.biome.buffer as ArrayBuffer);
    if (r.relief) transfer.push(r.relief.buffer as ArrayBuffer);
    if (r.lake) transfer.push(r.lake.buffer as ArrayBuffer);
    post({ kind: 'done', result: r }, transfer);
  } catch (err) {
    post({ kind: 'error', id: req.kind === 'preview' ? req.id : undefined, error: String(err) });
  }
}

// (one map at a time: a map waits for its tiles, and the next asked for must not start beside it)
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  queue = queue.then(() => answer(req));
};
