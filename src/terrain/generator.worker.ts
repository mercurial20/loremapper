import { generate, previewImage, type GenParams } from './generator';
import { parseLandLibrary, setLandLibrary } from './gen/realLand';

/** The library of real land (public/relief/land.bin), loaded once; the generator carves the land itself if it can't be had. */
let library: Promise<void> | null = null;
const loadLibrary = () =>
  (library ??= fetch(`${import.meta.env.BASE_URL}relief/land.bin`)
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then(async (b) => {
      if (b) setLandLibrary(await parseLandLibrary(b));
    })
    .catch(() => {}));

export type WorkerRequest = { kind: 'generate'; params: GenParams } | { kind: 'preview'; id: number; params: GenParams };
export type WorkerReply =
  | { kind: 'progress'; stage: string; fraction: number }
  | { kind: 'done'; result: ReturnType<typeof generate> }
  | { kind: 'preview'; id: number; image: Uint8ClampedArray; w: number; h: number }
  | { kind: 'error'; id?: number; error: string };

const post = (m: WorkerReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  await loadLibrary();
  try {
    if (req.kind === 'preview') {
      const r = generate(req.params);
      const image = previewImage(r, req.params.W);
      post({ kind: 'preview', id: req.id, image, w: req.params.W, h: req.params.H }, [image.buffer as ArrayBuffer]);
      return;
    }
    let last = 0;
    let lastStage = '';
    const r = generate(req.params, (stage, fraction) => {
      const now = performance.now();
      if (stage === lastStage && now - last < 120) return;
      last = now;
      lastStage = stage;
      post({ kind: 'progress', stage, fraction });
    });
    const transfer: Transferable[] = [r.height.buffer as ArrayBuffer];
    if (r.biome) transfer.push(r.biome.buffer as ArrayBuffer);
    if (r.relief) transfer.push(r.relief.buffer as ArrayBuffer);
    if (r.lake) transfer.push(r.lake.buffer as ArrayBuffer);
    post({ kind: 'done', result: r }, transfer);
  } catch (err) {
    post({ kind: 'error', id: req.kind === 'preview' ? req.id : undefined, error: String(err) });
  }
};
