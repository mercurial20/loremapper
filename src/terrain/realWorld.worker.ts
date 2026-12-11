import { parseRealWorld, type RealWorld } from './realWorld';

/** What comes back for a region's file: the map's layers, or why there are none. */
export type RealWorldReply = { ok: RealWorld } | { error: string };

self.onmessage = (e: MessageEvent<ArrayBuffer>) => {
  parseRealWorld(e.data).then(
    (world) => self.postMessage({ ok: world } satisfies RealWorldReply, { transfer: [world.height.buffer, world.lake.buffer, world.biome.buffer] }),
    (err: unknown) => self.postMessage({ error: err instanceof Error ? err.message : String(err) } satisfies RealWorldReply),
  );
};
