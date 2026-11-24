import type { GenResult, GeneratorId, WorldGenerator, WorldRequest } from './contract';
import { loadGenerator } from './load';
import { fetchServices } from './services';

/*
 * Where generators run in the app: a worker, so the page stays live while a world is made. It
 * knows no generator: it is told one by its id, makes it with the page's services, and passes the
 * request on. One world at a time: a world may wait on the net, and the next asked for must not
 * start beside it.
 */

export type WorkerRequest = { kind: 'generate'; generator: GeneratorId; request: WorldRequest } | { kind: 'picture'; id: number; generator: GeneratorId; request: WorldRequest };
export type WorkerReply =
  | { kind: 'progress'; stage: string; fraction: number }
  | { kind: 'done'; result: GenResult }
  | { kind: 'picture'; id: number; image: Uint8ClampedArray; w: number; h: number }
  | { kind: 'error'; id?: number; error: string };

/** Progress is told no more often than this, ms, within one stage. */
const TELL_EVERY_MS = 120;

const post = (m: WorkerReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

const services = fetchServices(import.meta.env.BASE_URL);
/** The generators made so far: each keeps what it has loaded for the worlds that follow. */
const made = new Map<GeneratorId, Promise<WorldGenerator>>();
function generatorOf(id: GeneratorId): Promise<WorldGenerator> {
  let generator = made.get(id);
  if (!generator) made.set(id, (generator = loadGenerator(id, services)));
  return generator;
}

async function picture(req: Extract<WorkerRequest, { kind: 'picture' }>) {
  const { image, w, h } = await (await generatorOf(req.generator)).picture(req.request);
  post({ kind: 'picture', id: req.id, image, w, h }, [image.buffer as ArrayBuffer]);
}

async function generate(req: Extract<WorkerRequest, { kind: 'generate' }>) {
  let told = 0;
  let stageTold = '';
  const result = await (await generatorOf(req.generator)).generate(req.request, (stage, fraction) => {
    const now = performance.now();
    if (stage === stageTold && now - told < TELL_EVERY_MS) return;
    told = now;
    stageTold = stage;
    post({ kind: 'progress', stage, fraction });
  });
  const transfer: Transferable[] = [result.height.buffer as ArrayBuffer];
  if (result.biome) transfer.push(result.biome.buffer as ArrayBuffer);
  if (result.relief) transfer.push(result.relief.buffer as ArrayBuffer);
  if (result.lake) transfer.push(result.lake.buffer as ArrayBuffer);
  post({ kind: 'done', result }, transfer);
}

async function answer(req: WorkerRequest) {
  try {
    await (req.kind === 'picture' ? picture(req) : generate(req));
  } catch (err) {
    post({ kind: 'error', id: req.kind === 'picture' ? req.id : undefined, error: String(err) });
  }
}

let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  queue = queue.then(() => answer(req));
};
