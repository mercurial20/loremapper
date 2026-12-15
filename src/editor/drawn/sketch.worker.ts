import { sketchMap, type Sketch } from '../../terrain/drawn/sketch';
import type { SketchWish } from '../../terrain/drawn/wish';

/** Thinks a drawn map out beside the page. */
export interface SketchAsk {
  id: number;
  wish: SketchWish;
}
export type SketchAnswer = { id: number; sketch: Sketch } | { id: number; error: string };

self.onmessage = (e: MessageEvent<SketchAsk>) => {
  const { id, wish } = e.data;
  try {
    self.postMessage({ id, sketch: sketchMap(wish) } satisfies SketchAnswer);
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies SketchAnswer);
  }
};
