import { describe, expect, it } from 'vitest';
import { earth, placeAt, type Place } from './earth';
import { decodeTile, despike, jobTiles, readJob, type Job } from './tiles';

/*
 * The Earth's tiles: a tile's file read to heights; a piece's cells read from tiles at their
 * true places.
 */

// (the library as the tests' setup has it at hand: see vitest.setup.ts)
const e = earth()!;

/** A tile's file from heights: an 8-bit RGB PNG, its lines packed with each of the five filters in turn. */
async function png(heights: (x: number, y: number) => number, size = 256): Promise<Uint8Array> {
  const stride = size * 3;
  const raw = new Uint8Array(size * (stride + 1));
  let prev = new Uint8Array(stride);
  for (let y = 0; y < size; y++) {
    const line = new Uint8Array(stride);
    for (let x = 0; x < size; x++) {
      const v = Math.round((heights(x, y) + 32768) * 256);
      line[3 * x] = (v >> 16) & 255;
      line[3 * x + 1] = (v >> 8) & 255;
      line[3 * x + 2] = v & 255;
    }
    const f = y % 5;
    raw[y * (stride + 1)] = f;
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? line[x - 3] : 0;
      const b = prev[x];
      const c = x >= 3 ? prev[x - 3] : 0;
      const pa = Math.abs(b - c);
      const pb = Math.abs(a - c);
      const pc = Math.abs(a + b - 2 * c);
      const guess = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      raw[y * (stride + 1) + 1 + x] = (line[x] - guess) & 255;
    }
    prev = line;
  }
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    new DataView(out.buffer).setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    return out;
  };
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, size);
  view.setUint32(4, size);
  head[8] = 8;
  head[9] = 2;
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  // (the packed lines in two parts, as a file may hold them)
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', packed.subarray(0, 1000)), chunk('IDAT', packed.subarray(1000)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

describe("the Earth's tiles", () => {
  it('reads a tile to its heights', async () => {
    const heights = (x: number, y: number) => -400 + 13.25 * x + 7.5 * y + 300 * Math.sin(x / 9) * Math.cos(y / 7);
    const bytes = await png(heights);
    const t = await decodeTile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(t.length).toBe(65536);
    let most = 0;
    for (let y = 0; y < 256; y += 5) for (let x = 0; x < 256; x += 3) most = Math.max(most, Math.abs(t[y * 256 + x] - heights(x, y)));
    expect(most).toBeLessThan(1 / 256);
  });

  it("reads a piece's cells at their true places", () => {
    // (tiles whose heights are a plain slope of the world's own pixels: read between pixels and averaged over a cell, a slope stays itself)
    const z = 8;
    const world = 256 * 2 ** z;
    const slope = (px: number, py: number) => 0.01 * px + 0.02 * py - 300;
    const asked = new Set<string>();
    const tile = (zz: number, x: number, y: number) => {
      asked.add(`${zz}/${x}/${y}`);
      const t = new Float32Array(65536);
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) t[j * 256 + i] = slope(x * 256 + i, y * 256 + j);
      return t;
    };
    const place: Place = { lat: 41, lon: 17, theta: 0.6, turn: 1, mirror: true, bend: 9 };
    const w = 40;
    const h = 30;
    const spans = new Int32Array(2 * h);
    for (let j = 0; j < h; j++) {
      spans[2 * j] = j < 3 ? 0 : 5;
      spans[2 * j + 1] = j < 3 ? 0 : w - j;
    }
    // (cells of 0.47 km: read from the tiles' zoom 8, whose pixel there is 0.46 km)
    const job: Job = { place, reachKm: 60, cellKm: 0.47, x0: -25, y0: -14, w, h, spans };
    const cells = readJob(e, job, tile);
    const named = new Set(jobTiles(e, job).map(([zz, x, y]) => `${zz}/${x}/${y}`));
    for (const k of asked) expect(named.has(k)).toBe(true);
    const at = new Float64Array(2);
    let most = 0;
    let read = 0;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const v = cells[j * w + i];
        if (i < spans[2 * j] || i >= spans[2 * j + 1]) {
          expect(v).toBeNaN();
          continue;
        }
        read++;
        // (the cell's middle on the Earth, and so among the world's pixels; the bending is a few km and changes little over a cell: within it the slope's own gradient bounds what it can change)
        placeAt(e, place, null, job.x0 + i * job.cellKm, job.y0 + j * job.cellKm, at);
        const fi = (at[0] * Math.PI) / 180;
        const want = slope(((at[1] + 180) / 360) * world - 0.5, ((1 - Math.log(Math.tan(fi) + 1 / Math.cos(fi)) / Math.PI) / 2) * world - 0.5);
        most = Math.max(most, Math.abs(v - want));
      }
    expect(read).toBeGreaterThan(500);
    // (the bending moves a point by some km: tens of pixels here, a metre or so on this slope)
    expect(most).toBeLessThan(2.5);
  });

  it("mends a tile's false cell", () => {
    const w = 40;
    const h = new Float32Array(w * w);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) h[j * w + i] = 200 + 3 * i + 2 * j;
    h[20 * w + 20] = 4000;
    expect(despike(h, w, w, 0.5)).toBe(1);
    expect(Math.abs(h[20 * w + 20] - (200 + 60 + 40))).toBeLessThan(15);
  });
});
