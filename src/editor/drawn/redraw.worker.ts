import type { DrawnDoc } from '../../model/drawn/types';
import { redraw, type Redraw } from '../../terrain/drawn/layers';
import type { SketchWish } from '../../terrain/drawn/wish';

export interface RedrawAsk {
  doc: DrawnDoc;
  layer: Redraw;
  wish: SketchWish;
}
export type RedrawAnswer = { patch: ReturnType<typeof redraw> } | { error: string };

self.onmessage = ({ data: { doc, layer, wish } }: MessageEvent<RedrawAsk>) => {
  try {
    self.postMessage({ patch: redraw(doc, layer, wish) } satisfies RedrawAnswer);
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) } satisfies RedrawAnswer);
  }
};
