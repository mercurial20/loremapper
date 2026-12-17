import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import type { PlaceWater } from '../model/types';
import type { AreaLand } from '../terrain/areaLand';
import type { FlowFrame } from '../terrain/flowGrid';
import { FLOW_SIDE, waterSize } from '../terrain/placeWater';

/** Store only a surface the author chose to keep. Dry ground is already on the map;
 * zeroing its four samples makes an almost empty flood plain cheap to keep. */
export function packWater(land: AreaLand, frame: FlowFrame): PlaceWater {
  const { x, y, w, h } = land.rect;
  const cells = frame.data.slice();
  for (let k = 0; k < cells.length; k += 4) if (!cells[k + 1]) cells.fill(0, k, k + 4);
  const data = btoa(strFromU8(deflateSync(new Uint8Array(cells.buffer)), true));
  return { x, y, w, h, nx: frame.w, ny: frame.h, seconds: frame.seconds, data };
}

/** Read a saved surface in the current frame. A bad or older imported record must
 * never prevent the editor from opening the underlying terrain. */
export function unpackWater(land: AreaLand, saved: PlaceWater): FlowFrame | null {
  const { nx, ny, seconds } = saved;
  if (![nx, ny].every((n) => Number.isInteger(n) && n >= 1 && n <= FLOW_SIDE)) return null;
  if (![saved.x, saved.y, saved.w, saved.h, seconds].every(Number.isFinite) || saved.w <= 0 || saved.h <= 0 || seconds < 0) return null;
  const bytes = nx * ny * 16;
  if (typeof saved.data !== 'string' || saved.data.length > 2 * bytes + 256) return null;
  const raw = new Float32Array(nx * ny * 4);
  try {
    const out = new Uint8Array(raw.buffer);
    const result = inflateSync(strToU8(atob(saved.data), true), { out });
    if (result.length !== bytes || !raw.every(Number.isFinite)) return null;
  } catch {
    return null;
  }
  const { w, h, cellM } = waterSize(land);
  const { rect } = land;
  const dx = land.world.geo.deltaX(saved.x, rect.x), dy = rect.y - saved.y;
  const same = dx === 0 && dy === 0 && rect.w === saved.w && rect.h === saved.h && w === nx && h === ny;
  const data = same ? raw : new Float32Array(w * h * 4);
  let volume = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = 4 * (j * w + i);
    if (!same) {
      const x = Math.floor((dx + (i + 0.5) * rect.w / w) * nx / saved.w);
      const y = Math.floor((dy + (j + 0.5) * rect.h / h) * ny / saved.h);
      if (x < 0 || x >= nx || y < 0 || y >= ny) continue;
      const src = 4 * (y * nx + x);
      for (let c = 0; c < 4; c++) data[k + c] = raw[src + c];
    }
    if (data[k + 1] < 0) return null;
    volume += data[k + 1] * cellM ** 2;
  }
  return { w, h, cellM, data, seconds, volume, inflow: 0, outflow: 0 };
}
