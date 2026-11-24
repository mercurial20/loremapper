// Build the library of real land the generator lays its relief from:
// `node scripts/build-land-library.mjs [--size 512] [--only name,name]` writes public/relief/land.bin.
// (Two levels: pieces of cells of 500 m, for the ranges and valleys of a land; and of 125 m, for
// its spurs and gullies.)
//
// Pieces of the Earth are cut from open elevation tiles (Terrarium tiles on AWS Open Data, made
// from SRTM, GMTED2010, ETOPO1 and other public sources; see public/relief/ATTRIBUTION.md), cleanly
// resampled to square cells of one size on the ground. Of each piece two things are kept:
//  - its broad land: the piece smoothed over SIGMA cells, as means over blocks of POOL cells. By
//    this a place on a generated map finds the piece of real land shaped like it;
//  - its relief: the piece less its broad land, to the cell. This is what is laid on the map.
// and where its water is (sea, and lakes: dead-level pieces of the data), so that no water's
// surface is taken for land.
//
// The file: a JSON header (its length first, 4 bytes), then the pieces' data one after another,
// each relief field packed as said where it is packed, below.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateRawSync } from 'node:zlib';

const CACHE = 'node_modules/.cache/relief-tiles';
/** The broad land is the land smoothed over this many cells (a Gaussian's sigma, as three box blurs). */
const SIGMA = 16;
/** The broad land is kept as means over blocks of this many cells. */
const POOL = 16;
/** The relief is kept in steps of this, m; how fine a step, by blocks of this many cells. */
const UNIT = 0.25;
const FINE = 4;

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const OUT = opt('--out', 'public/relief/land.bin');
/** A piece's side, cells. */
const SIZE = +opt('--size', 512);
const ONLY = opt('--only', '')
  .split(',')
  .filter(Boolean);

/**
 * The pieces: [name, latitude, longitude of the middle, what made the land]. `arid`: how dry a
 * land it is, 0 (wet: valleys cut everywhere, floors filled) to 1 (desert: bare ranges, pans, dune
 * seas). `ice`: how much of its form the ice gave (troughs, cirques, fjords, lake country), 0 to 1.
 * `age`: how long ago its mountains or uplands were raised, 0 (young: high, sharp, every slope
 * at its steepest) to 1 (ancient: worn low and round, broad valleys, the rock's own grain laid
 * bare). A place on a map takes its relief from pieces of a land like it.
 */
const LEVELS = [
  {
    cellM: 500,
    regions: [
      ['alps', 46.5, 10.0, { ice: 0.8, arid: 0, age: 0.05 }],
      ['caucasus', 42.8, 44.0, { ice: 0.6, arid: 0.1, age: 0.05 }],
      ['carpath', 47.5, 24.5, { ice: 0.1, arid: 0, age: 0.3 }],
      ['tienshan', 42.0, 77.5, { ice: 0.5, arid: 0.6, age: 0.15 }],
      ['pamir', 38.5, 72.5, { ice: 0.7, arid: 0.8, age: 0.05 }],
      ['himalaya', 28.2, 86.0, { ice: 0.6, arid: 0.4, age: 0 }],
      ['andesc', -32.5, -70.0, { ice: 0.4, arid: 0.8, age: 0.05 }],
      ['andesn', -13.5, -72.0, { ice: 0.2, arid: 0.4, age: 0.05 }],
      ['nz', -43.6, 170.5, { ice: 0.8, arid: 0, age: 0 }],
      ['pyrenees', 42.6, 0.5, { ice: 0.3, arid: 0.1, age: 0.2 }],
      ['balkans', 42.5, 22.5, { ice: 0.1, arid: 0.1, age: 0.3 }],
      ['atlas', 32.0, -5.5, { ice: 0, arid: 0.6, age: 0.25 }],
      ['urals', 59.5, 59.0, { ice: 0.2, arid: 0, age: 0.9 }],
      ['sierra', 37.5, -119.0, { ice: 0.3, arid: 0.5, age: 0.2 }],
      ['cascades', 46.5, -121.5, { ice: 0.4, arid: 0.1, age: 0.1 }],
      ['rockies', 39.3, -106.5, { ice: 0.3, arid: 0.4, age: 0.3 }],
      ['colorado', 37.0, -110.5, { ice: 0, arid: 0.8, age: 0.5 }],
      ['appalach', 37.5, -80.5, { ice: 0, arid: 0, age: 0.9 }],
      ['nebraska', 40.5, -99.5, { ice: 0, arid: 0.5, age: 0.6 }],
      ['iowa', 41.8, -93.5, { ice: 0.3, arid: 0.1, age: 0.6 }],
      ['russia', 52.5, 37.5, { ice: 0.1, arid: 0.15, age: 0.7 }],
      ['poland', 52.8, 20.0, { ice: 0.7, arid: 0.1, age: 0.6 }],
      ['pampas', -34.5, -61.0, { ice: 0, arid: 0.3, age: 0.5 }],
      ['ganges', 26.5, 81.5, { ice: 0, arid: 0.3, age: 0.3 }],
      ['amazon', -4.0, -62.5, { ice: 0, arid: 0, age: 0.6 }],
      ['texas', 31.0, -98.5, { ice: 0, arid: 0.5, age: 0.6 }],
      ['kazakh', 49.5, 70.0, { ice: 0, arid: 0.6, age: 0.9 }],
      ['wsiberia', 61.0, 72.0, { ice: 0.1, arid: 0, age: 0.5 }],
      ['mongolia', 47.5, 101.0, { ice: 0.1, arid: 0.6, age: 0.5 }],
      ['altai', 49.5, 88.0, { ice: 0.5, arid: 0.4, age: 0.35 }],
      ['yunnan', 26.5, 100.5, { ice: 0, arid: 0.1, age: 0.2 }],
      ['sichuan', 31.0, 103.5, { ice: 0.2, arid: 0.2, age: 0.1 }],
      ['japan', 36.2, 138.0, { ice: 0.1, arid: 0, age: 0.1 }],
      ['zagros', 32.5, 50.0, { ice: 0, arid: 0.7, age: 0.1 }],
      ['anatolia', 39.0, 35.0, { ice: 0, arid: 0.5, age: 0.3 }],
      ['iran', 33.0, 57.0, { ice: 0, arid: 1, age: 0.3 }],
      ['ethiopia', 9.5, 38.5, { ice: 0, arid: 0.3, age: 0.4 }],
      ['drakens', -29.5, 29.0, { ice: 0, arid: 0.3, age: 0.6 }],
      ['brazil', -19.5, -43.5, { ice: 0, arid: 0.1, age: 0.9 }],
      ['deccan', 17.5, 75.5, { ice: 0, arid: 0.4, age: 0.6 }],
      ['hindukush', 35.8, 71.0, { ice: 0.5, arid: 0.7, age: 0.05 }],
      ['qilian', 38.5, 99.5, { ice: 0.3, arid: 0.8, age: 0.1 }],
      ['kunlun', 36.5, 81.0, { ice: 0.3, arid: 1, age: 0.1 }],
      ['bohemia', 49.8, 15.0, { ice: 0, arid: 0, age: 0.9 }],
      ['pannonia', 47.0, 19.5, { ice: 0, arid: 0.1, age: 0.4 }],
      ['france', 46.5, 2.5, { ice: 0, arid: 0, age: 0.8 }],
      ['iberia', 40.0, -4.0, { ice: 0, arid: 0.4, age: 0.7 }],
      ['ukraine', 49.0, 32.0, { ice: 0, arid: 0.2, age: 0.7 }],
      ['hoggar', 23.0, 6.0, { ice: 0, arid: 1, age: 0.9 }],
      ['alaska', 63.0, -150.5, { ice: 1, arid: 0, age: 0.05 }],
      ['verkho', 66.0, 130.0, { ice: 0.3, arid: 0.3, age: 0.5 }],
      ['scand', 61.5, 8.5, { ice: 1, arid: 0, age: 0.85 }],
      ['scotland', 57.0, -4.5, { ice: 0.9, arid: 0, age: 0.9 }],
      ['newguinea', -5.0, 141.5, { ice: 0, arid: 0, age: 0 }],
      ['borneo', 2.0, 114.5, { ice: 0, arid: 0, age: 0.4 }],
      ['macdonnell', -23.7, 133.0, { ice: 0, arid: 1, age: 1 }],
      ['ozark', 36.0, -93.0, { ice: 0, arid: 0, age: 0.95 }],
    ],
  },
  {
    cellM: 125,
    regions: [
      ['alps', 46.6, 10.0, { ice: 0.8, arid: 0, age: 0.05 }],
      ['caucasus', 42.9, 43.5, { ice: 0.6, arid: 0.1, age: 0.05 }],
      ['nz', -43.7, 170.3, { ice: 0.8, arid: 0, age: 0 }],
      ['altai', 49.5, 87.5, { ice: 0.5, arid: 0.4, age: 0.35 }],
      ['pyrenees', 42.6, 0.5, { ice: 0.3, arid: 0.1, age: 0.2 }],
      ['tienshan', 42.0, 78.5, { ice: 0.5, arid: 0.6, age: 0.15 }],
      ['zagros', 32.5, 50.0, { ice: 0, arid: 0.7, age: 0.1 }],
      ['atlas', 31.5, -6.5, { ice: 0, arid: 0.6, age: 0.25 }],
      ['sierra', 37.0, -118.6, { ice: 0.3, arid: 0.5, age: 0.2 }],
      ['rockies', 39.5, -106.3, { ice: 0.3, arid: 0.4, age: 0.3 }],
      ['yunnan', 26.0, 101.5, { ice: 0, arid: 0.1, age: 0.2 }],
      ['colorado', 36.5, -111.5, { ice: 0, arid: 0.8, age: 0.5 }],
      ['appalach', 40.6, -77.6, { ice: 0, arid: 0, age: 0.9 }],
      ['carpath', 47.3, 24.8, { ice: 0.1, arid: 0, age: 0.3 }],
      ['scotland', 57.0, -4.8, { ice: 0.9, arid: 0, age: 0.9 }],
      ['bohemia', 49.8, 14.5, { ice: 0, arid: 0, age: 0.9 }],
      ['ozark', 36.0, -92.8, { ice: 0, arid: 0, age: 0.95 }],
      ['france', 45.3, 3.0, { ice: 0, arid: 0, age: 0.8 }],
      ['ukraine', 49.5, 31.0, { ice: 0, arid: 0.2, age: 0.7 }],
      ['nebraska', 41.0, -99.5, { ice: 0, arid: 0.5, age: 0.6 }],
      ['iowa', 41.8, -93.5, { ice: 0.3, arid: 0.1, age: 0.6 }],
      ['russia', 52.5, 37.5, { ice: 0.1, arid: 0.15, age: 0.7 }],
      ['poland', 52.8, 20.0, { ice: 0.7, arid: 0.1, age: 0.6 }],
      ['deccan', 18.5, 76.5, { ice: 0, arid: 0.4, age: 0.6 }],
    ],
  },
];

mkdirSync(CACHE, { recursive: true });
mkdirSync('public/relief', { recursive: true });

/** Decode an 8-bit RGB PNG (Terrarium) to heights in metres. */
function decodePng(buf) {
  let i = 8;
  let w = 0;
  let h = 0;
  const idat = [];
  while (i < buf.length) {
    const n = buf.readUInt32BE(i);
    const t = buf.toString('ascii', i + 4, i + 8);
    const c = buf.subarray(i + 8, i + 8 + n);
    if (t === 'IHDR') {
      w = c.readUInt32BE(0);
      h = c.readUInt32BE(4);
      if (c[8] !== 8 || c[9] !== 2) throw new Error('unexpected PNG format');
    } else if (t === 'IDAT') idat.push(c);
    i += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 3;
  const out = new Float32Array(w * h);
  let prev = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++];
    const line = new Uint8Array(raw.subarray(p, p + stride));
    p += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? line[x - 3] : 0;
      const b = prev[x];
      const c = x >= 3 ? prev[x - 3] : 0;
      if (f === 1) line[x] = (line[x] + a) & 255;
      else if (f === 2) line[x] = (line[x] + b) & 255;
      else if (f === 3) line[x] = (line[x] + ((a + b) >> 1)) & 255;
      else if (f === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        line[x] = (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    for (let x = 0; x < w; x++) out[y * w + x] = line[x * 3] * 256 + line[x * 3 + 1] + line[x * 3 + 2] / 256 - 32768;
    prev = line;
  }
  return out;
}

async function tile(z, x, y) {
  const path = `${CACHE}/${z}_${x}_${y}.png`;
  if (!existsSync(path)) {
    for (let tries = 0; ; tries++) {
      try {
        const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`);
        if (!res.ok) throw new Error(`tile ${z}/${x}/${y}: ${res.status}`);
        writeFileSync(path, Buffer.from(await res.arrayBuffer()));
        break;
      } catch (e) {
        if (tries > 4) throw e;
        await new Promise((r) => setTimeout(r, 800 * (tries + 1)));
      }
    }
  }
  return decodePng(readFileSync(path));
}

/**
 * A square piece of land about a point, `n` cells of `cellM` metres a side: each cell the mean of
 * the tiles' heights over its ground (tiles of a zoom finer than the cell, read bilinearly).
 */
async function cut(lat0, lon0, cellM, n) {
  const cos = Math.cos((lat0 * Math.PI) / 180);
  const z = Math.max(0, Math.min(12, Math.ceil(Math.log2((156543.03 * cos) / cellM))));
  const res = (156543.03 * cos) / 2 ** z;
  const world = 256 * 2 ** z;
  const count = 1 << z;
  const px0 = ((lon0 + 180) / 360) * world;
  const py0 = ((1 - Math.log(Math.tan((lat0 * Math.PI) / 180) + 1 / cos) / Math.PI) / 2) * world;
  const f = cellM / res;
  const x0 = Math.floor((px0 - (n / 2) * f) / 256) - 1;
  const x1 = Math.floor((px0 + (n / 2) * f) / 256) + 1;
  const y0 = Math.floor((py0 - (n / 2) * f) / 256) - 1;
  const y1 = Math.floor((py0 + (n / 2) * f) / 256) + 1;
  const W = (x1 - x0 + 1) * 256;
  const H = (y1 - y0 + 1) * 256;
  const mosaic = new Float32Array(W * H);
  const need = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) need.push([x, y]);
  for (let i = 0; i < need.length; i += 8)
    await Promise.all(
      need.slice(i, i + 8).map(async ([x, y]) => {
        if (y < 0 || y >= count) return;
        const t = await tile(z, ((x % count) + count) % count, y);
        for (let r = 0; r < 256; r++) mosaic.set(t.subarray(r * 256, r * 256 + 256), ((y - y0) * 256 + r) * W + (x - x0) * 256);
      }),
    );
  const at = (px, py) => {
    const u = px - x0 * 256 - 0.5;
    const v = py - y0 * 256 - 0.5;
    const i = Math.max(0, Math.min(W - 2, Math.floor(u)));
    const j = Math.max(0, Math.min(H - 2, Math.floor(v)));
    const fx = u - i;
    const fy = v - j;
    const k = j * W + i;
    return (mosaic[k] * (1 - fx) + mosaic[k + 1] * fx) * (1 - fy) + (mosaic[k + W] * (1 - fx) + mosaic[k + W + 1] * fx) * fy;
  };
  const h = new Float32Array(n * n);
  const ss = Math.max(2, Math.ceil(f * 1.5));
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let b = 0; b < ss; b++) for (let a = 0; a < ss; a++) s += at(px0 + (i - n / 2 + (a + 0.5) / ss) * f, py0 + (j - n / 2 + (b + 0.5) / ss) * f);
      h[j * n + i] = s / (ss * ss);
    }
  return h;
}

/** A Gaussian blur as three box blurs (edges held), the same as the generator's own (src/terrain/generators/earth/engine/realLand.ts `smooth`). */
function smooth(a, w, h, sigma) {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  const out = Float32Array.from(a);
  const line = new Float32Array(Math.max(w, h));
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < h; j++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += out[j * w + Math.min(w - 1, Math.max(0, i))];
      for (let i = 0; i < w; i++) {
        line[i] = s / (2 * r + 1);
        s += out[j * w + Math.min(w - 1, i + r + 1)] - out[j * w + Math.max(0, i - r)];
      }
      out.set(line.subarray(0, w), j * w);
    }
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += out[Math.min(h - 1, Math.max(0, j)) * w + i];
      for (let j = 0; j < h; j++) {
        line[j] = s / (2 * r + 1);
        s += out[Math.min(h - 1, j + r + 1) * w + i] - out[Math.max(0, j - r) * w + i];
      }
      for (let j = 0; j < h; j++) out[j * w + i] = line[j];
    }
  }
  return out;
}

/**
 * The data has a false cell here and there (a spike of thousands of metres on a shore, a few
 * hundred metres across): a cell that stands 600 m and more off the middle height of the ground
 * within 1.75 km of it, with no more than a fifth of that ground off it, is given that height.
 * (No real land does that.) Returns how many were mended.
 */
function despike(h, n, cellM) {
  let mended = 0;
  const R = Math.max(3, Math.round(1750 / cellM));
  const side = 2 * R + 1;
  const near = new Float32Array(side * side);
  const src = Float32Array.from(h);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const v = src[j * n + i];
      // (a quick look first: nothing to mend where a cell is near the ground a little way off)
      const far = Math.max(1, Math.round(500 / cellM));
      if (Math.abs(v - src[j * n + Math.max(0, i - far)]) < 250 && Math.abs(v - src[j * n + Math.min(n - 1, i + far)]) < 250 && Math.abs(v - src[Math.max(0, j - far) * n + i]) < 250 && Math.abs(v - src[Math.min(n - 1, j + far) * n + i]) < 250) continue;
      for (let b = 0; b < side; b++) for (let a = 0; a < side; a++) near[b * side + a] = src[Math.min(n - 1, Math.max(0, j + b - R)) * n + Math.min(n - 1, Math.max(0, i + a - R))];
      const mid = Float32Array.from(near).sort()[(side * side) >> 1];
      if (Math.abs(v - mid) < 600) continue;
      let off = 0;
      for (let k = 0; k < side * side; k++) if (Math.abs(near[k] - mid) > 300) off++;
      if (off > 0.2 * side * side) continue;
      h[j * n + i] = mid;
      mended++;
    }
  return mended;
}

/** Where water stands: the sea, and lakes (level pieces of the data, 40 cells and more), with the cells beside them. */
function waterOf(h, n) {
  const level = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const v = h[j * n + i];
      if (v <= 0) continue;
      let lo = v;
      let hi = v;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const u = h[Math.min(n - 1, Math.max(0, j + dj)) * n + Math.min(n - 1, Math.max(0, i + di))];
          if (u < lo) lo = u;
          if (u > hi) hi = u;
        }
      if (hi - lo < 0.3) level[j * n + i] = 1;
    }
  const water = new Uint8Array(n * n);
  const seen = new Uint8Array(n * n);
  const stack = [];
  for (let k = 0; k < n * n; k++) {
    if (h[k] <= 0) water[k] = 1;
    if (!level[k] || seen[k]) continue;
    const piece = [];
    stack.push(k);
    seen[k] = 1;
    while (stack.length) {
      const c = stack.pop();
      piece.push(c);
      const cx = c % n;
      const cy = (c / n) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const q = y * n + x;
        if (level[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (piece.length >= 40) for (const c of piece) water[c] = 1;
  }
  // (and the shore: two cells about)
  const out = Uint8Array.from(water);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      if (!water[j * n + i]) continue;
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) out[Math.min(n - 1, Math.max(0, j + dj)) * n + Math.min(n - 1, Math.max(0, i + di))] = 1;
    }
  return out;
}

const header = { version: 4, sigma: SIGMA, pool: POOL, fine: FINE, levels: [] };
const blobs = [];
let offset = 0;
const put = (buf) => {
  const at = offset;
  blobs.push(buf);
  offset += buf.length;
  return [at, buf.length];
};
for (const level of LEVELS) {
  const out = { cellM: level.cellM, regions: [] };
  header.levels.push(out);
  for (const [name, lat, lon, made] of level.regions) {
    if (ONLY.length && !ONLY.includes(name)) continue;
    const n = SIZE;
    const h = await cut(lat, lon, level.cellM, n);
    const mended = despike(h, n, level.cellM);
    if (opt('--dump', '')) writeFileSync(`${opt('--dump', '')}/${name}.f32`, Buffer.from(h.buffer));
    const water = waterOf(h, n);
    const landH = Float32Array.from(h, (v) => Math.max(0, v));
    const broad = smooth(landH, n, n, SIGMA);
    // (the relief in steps fine enough for a plain and wide enough for the highest wall)
    let most = 0;
    for (let k = 0; k < n * n; k++) most = Math.max(most, Math.abs(landH[k] - broad[k]));
    // The relief in steps of a quarter of a metre, kept to within a step that is fine on gentle
    // ground (where a step of the height would show as a terrace) and coarse on rough (where it
    // is lost in the slopes): by blocks of FINE cells, 1, 2, 4, 8 or 16 quarter-metres as the
    // ground within the block is rough. Each cell is kept as what it differs by, in such steps,
    // from the plane through the cells to its left, above it and between them (as they come out
    // again when read: so the error never grows past half a step).
    const want = new Int32Array(n * n);
    for (let k = 0; k < n * n; k++) want[k] = Math.round((landH[k] - broad[k]) / UNIT);
    const fw = n / FINE;
    const steps = new Uint8Array(fw * fw);
    for (let bj = 0; bj < fw; bj++)
      for (let bi = 0; bi < fw; bi++) {
        let s1 = 0;
        let s2 = 0;
        for (let b = 0; b < FINE; b++)
          for (let a = 0; a < FINE; a++) {
            const v = want[(bj * FINE + b) * n + bi * FINE + a];
            s1 += v;
            s2 += v * v;
          }
        const spread = Math.sqrt(Math.max(0, s2 / (FINE * FINE) - (s1 / (FINE * FINE)) ** 2));
        // (a step of a twenty-fourth of the ground's own spread within the block: an eighth or
        // so of what a cell differs by from the next, too little to show in the slope)
        steps[bj * fw + bi] = Math.max(0, Math.min(4, Math.round(Math.log2(Math.max(1e-6, spread / 24)))));
      }
    const kept = new Int32Array(n * n);
    const lowHigh = Buffer.alloc(2 * n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const step = 1 << steps[((j / FINE) | 0) * fw + ((i / FINE) | 0)];
        const guess = i && j ? kept[k - 1] + kept[k - n] - kept[k - n - 1] : i ? kept[k - 1] : j ? kept[k - n] : 0;
        const r = Math.round((want[k] - guess) / step);
        kept[k] = guess + r * step;
        lowHigh[k] = r & 255;
        lowHigh[n * n + k] = (r >> 8) & 255;
      }
    const q = UNIT;
    const m = n / POOL;
    const pooled = new Float32Array(m * m);
    const wet = new Uint8Array(m * m);
    let top = 0;
    for (let j = 0; j < m; j++)
      for (let i = 0; i < m; i++) {
        let s = 0;
        let w = 0;
        for (let b = 0; b < POOL; b++)
          for (let a = 0; a < POOL; a++) {
            const k = (j * POOL + b) * n + i * POOL + a;
            s += broad[k];
            w += water[k];
          }
        pooled[j * m + i] = s / (POOL * POOL);
        wet[j * m + i] = Math.min(255, Math.ceil((255 * w) / (POOL * POOL)));
      }
    for (let k = 0; k < n * n; k++) top = Math.max(top, h[k]);
    const packed = deflateRawSync(lowHigh, { level: 9 });
    out.regions.push({ name, arid: made.arid ?? 0, ice: made.ice ?? 0, age: made.age ?? 0.5, w: n, h: n, q, top: Math.round(top), detail: put(packed), steps: put(deflateRawSync(Buffer.from(steps.buffer), { level: 9 })), broad: put(Buffer.from(pooled.buffer)), water: put(Buffer.from(wet.buffer)) });
    console.log(name.padEnd(12), `top ${Math.round(top)} m`, mended ? `(${mended} false cells mended)` : '', `relief step ${q.toFixed(2)} m`, `${(packed.length / 1e6).toFixed(2)} MB`, `(${((8 * packed.length) / (n * n)).toFixed(1)} bits a cell)`);
  }
}
const head = Buffer.from(JSON.stringify(header));
const len = Buffer.alloc(4);
len.writeUInt32LE(head.length, 0);
writeFileSync(OUT, Buffer.concat([len, head, ...blobs]));
console.log(OUT, `${((4 + head.length + offset) / 1e6).toFixed(1)} MB`);
