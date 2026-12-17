import { steadyWater } from './steadyWater';
import { FlowState, type FlowFrame, type FlowGrid } from './flowGrid';

export interface FlowRequest {
  grid?: FlowGrid;
  steady?: boolean;
  reset?: boolean;
  saved?: FlowFrame;
  recycle?: Float32Array<ArrayBuffer>;
}

// Each request returns one picture. Bound the work so a pause or a brush stroke takes
// effect promptly even with the whole place in view.
let flow: FlowState | undefined;
self.onmessage = ({ data: { grid, reset, recycle, saved, steady } }: MessageEvent<FlowRequest>) => {
  if (grid && steady) {
    const frame = steadyWater(grid);
    self.postMessage(frame, { transfer: [frame.data.buffer] });
    return;
  }
  if (grid) {
    if (!flow || reset) flow = new FlowState(grid, saved);
    else flow.reshape(grid);
  }
  if (!flow) return;
  const { w, h, cellM, feeds } = flow.grid;
  let inflow = 0;
  for (const q of feeds.values()) inflow += q;
  const start = flow.seconds, left = flow.left;
  if (!grid) {
    const until = performance.now() + 32;
    do {
      flow.step();
    } while (flow.rate > 0 && flow.seconds - start < 30 && performance.now() < until);
  }
  const outflow = flow.seconds > start ? (flow.left - left) / (flow.seconds - start) : 0;
  const data = flow.picture(recycle);
  const still = !grid && inflow === 0 && flow.rate === 0;
  const frame: FlowFrame = { w, h, cellM, data, seconds: flow.seconds, volume: flow.volume, inflow, outflow, still };
  self.postMessage(frame, { transfer: [data.buffer] });
};
