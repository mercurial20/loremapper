// Build the maps of the real world's regions the app offers (New map → Real world):
// `node scripts/build-real-world.mjs <region>` writes public/real-world/<region>.bin.
//
// A map is a rectangle of the Earth laid flat (Lambert's equal-area projection about its middle),
// with the land as it is: heights, seas, lakes, rivers, climate, and its summits by name. From
// open data:
//
//   heights   Terrain Tiles on AWS Open Data (Terrarium; see public/relief/ATTRIBUTION.md)
//   waters    Natural Earth, 1:10m (public domain): which waters there are, and their names
//   summits   Wikidata (CC0): places, heights and names (of those over 700 m with articles in six Wikipedias)
//   climate   NASA POWER (monthly temperature, free of restrictions); TerraClimate (monthly rain, CC BY 4.0)
//
// What it needs is read from node_modules/.cache (the tiles it lacks are fetched; see `need` below
// for where each other file comes from). Which regions there are: real-world-regions.mjs.
//
// SUMMITS ARE HELD TO BE RIGHT. The tiles, like any grid, hold a mean over ground, and cut a summit
// down (Mont Blanc by 900 m in cells of 3 km). So each named summit is looked for on fine tiles beside
// its stated place, and given its true height; one that they do not show where it is said to be
// (more than 1.2 km off, or of quite another height) is left out, and one the region says it must have
// (`must`) stops the build.
//
// The file: the header's length (4 bytes), the header (JSON), the packed planes (deflate): the
// heights' low bytes, their high bytes, the waters'. See src/terrain/realWorld.ts, which reads it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync, inflateSync, zstdDecompressSync } from 'node:zlib';
import { COURSES, DIVIDES, EXTRA, ESTUARIES, GREEN, LEAVE, NAMES, PASSES, REGIONS, RIVER_NAMES } from './real-world-regions.mjs';

const EARTH_KM = 6371.0088;
const TILES = 'node_modules/.cache/relief-tiles';
const DATA = 'node_modules/.cache/real-world';
const RAD = Math.PI / 180;

const id = process.argv[2];
const R = REGIONS[id];
if (!R) throw new Error(`which region? ${Object.keys(REGIONS).join(', ')}`);
const { W, H } = R;
const CELL = R.widthKm / W;
const N = W * H;

// ---------------------------------------------------------------- the projection

const S0 = Math.sin(R.lat * RAD);
const C0 = Math.cos(R.lat * RAD);
/** Longitude and latitude → map cells (continuous). */
function toMap(lon, lat) {
  const dl = (lon - R.lon) * RAD;
  const s = Math.sin(lat * RAD);
  const c = Math.cos(lat * RAD);
  const k = Math.sqrt(2 / (1 + S0 * s + C0 * c * Math.cos(dl)));
  return [W / 2 + (k * c * Math.sin(dl) * EARTH_KM) / CELL, H / 2 - (k * (C0 * s - S0 * c * Math.cos(dl)) * EARTH_KM) / CELL];
}
/** Map cells → longitude and latitude. */
function toEarth(x, y) {
  const px = ((x - W / 2) * CELL) / EARTH_KM;
  const py = ((H / 2 - y) * CELL) / EARTH_KM;
  const rho = Math.hypot(px, py) || 1e-12;
  const c = 2 * Math.asin(rho / 2);
  const sc = Math.sin(c);
  const cc = Math.cos(c);
  return [R.lon + Math.atan2(px * sc, rho * C0 * cc - py * S0 * sc) / RAD, Math.asin(cc * S0 + (py * sc * C0) / rho) / RAD];
}

// ---------------------------------------------------------------- reading

function need(name, from) {
  const path = `${DATA}/${name}`;
  if (!existsSync(path)) throw new Error(`missing ${path}: ${from}`);
  return readFileSync(path);
}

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
      if (f === 1) line[x] += a;
      else if (f === 2) line[x] += b;
      else if (f === 3) line[x] += (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        line[x] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
    }
    for (let x = 0; x < w; x++) out[y * w + x] = line[x * 3] * 256 + line[x * 3 + 1] + line[x * 3 + 2] / 256 - 32768;
    prev = line;
  }
  return out;
}

const tileFile = (z, x, y) => `${TILES}/${z}_${x}_${y}.png`;

/** Where a place lies among a zoom's pixels. */
function pixel(z, lon, lat) {
  const size = 256 * 2 ** z;
  // (the tiles end at 85 degrees; past them is the Arctic Ocean's bed alone)
  const r = Math.max(-84.9, Math.min(84.9, lat)) * RAD;
  return [((lon + 180) / 360) * size - 0.5, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * size - 0.5];
}

/** Fetch the tiles of a zoom that hold some places, those not held already. */
async function fetchTiles(z, places) {
  const want = new Set();
  const n = 2 ** z;
  for (const [lon, lat] of places) {
    const [fx, fy] = pixel(z, lon, lat);
    for (const dx of [-24, 24]) for (const dy of [-24, 24]) want.add(`${((Math.floor((fx + dx) / 256) % n) + n) % n} ${Math.floor((fy + dy) / 256)}`);
  }
  const missing = [...want].map((v) => v.split(' ').map(Number)).filter(([x, y]) => y >= 0 && y < n && !existsSync(tileFile(z, x, y)));
  if (!missing.length) return;
  let bytes = 0;
  const work = async () => {
    for (let t = missing.pop(); t; t = missing.pop()) {
      const [x, y] = t;
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      for (let tries = 0; ; tries++) {
        const buf = await fetch(url, { signal: AbortSignal.timeout(60000) }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url}: ${r.status}`)))).catch((e) => (tries < 4 ? null : Promise.reject(e)));
        if (!buf) continue;
        bytes += buf.byteLength;
        writeFileSync(tileFile(z, x, y), Buffer.from(buf));
        break;
      }
    }
  };
  const count = missing.length;
  mkdirSync(TILES, { recursive: true });
  await Promise.all(Array.from({ length: 8 }, work));
  if (count > 4) console.log(`  fetched ${count} tiles of zoom ${z}, ${(bytes / 1e6).toFixed(1)} MB`);
}

/** The elevation tiles of a zoom as one field: the height at a longitude and latitude, between pixels. */
function tiles(z) {
  const n = 2 ** z;
  const held = new Map();
  const at = (X, Y) => {
    const x = (((X >> 8) % n) + n) % n;
    const k = (Y >> 8) * n + x;
    let t = held.get(k);
    if (!t) held.set(k, (t = decodePng(readFileSync(tileFile(z, x, Y >> 8)))));
    return t[(Y & 255) * 256 + (X & 255)];
  };
  return (lon, lat) => {
    const [fx, fy] = pixel(z, lon, lat);
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const u = fx - ix;
    const v = fy - iy;
    return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v;
  };
}

/** A Natural Earth layer: its records, each with the parts of its shape. */
function shapes(name) {
  const from = `https://naciscdn.org/naturalearth/10m/physical/${name}.zip, unpacked`;
  const b = need(`${name}/${name}.dbf`, from);
  const count = b.readUInt32LE(4);
  const head = b.readUInt16LE(8);
  const size = b.readUInt16LE(10);
  const fields = [];
  for (let o = 32; b[o] !== 13; o += 32) fields.push([b.toString('latin1', o, o + 11).split('\0')[0].toLowerCase(), b[o + 16]]);
  const s = need(`${name}/${name}.shp`, from);
  const out = [];
  let o = 100;
  for (let i = 0; i < count; i++) {
    let p = head + i * size + 1;
    const rec = {};
    for (const [f, n] of fields) {
      rec[f] = b.toString('utf8', p, p + n).replace(/\0/g, '').trim();
      p += n;
    }
    const len = s.readInt32BE(o + 4) * 2;
    const at = o + 8;
    if (s.readInt32LE(at) !== 0) {
      const nParts = s.readInt32LE(at + 36);
      const nPts = s.readInt32LE(at + 40);
      const starts = Array.from({ length: nParts }, (_, k) => s.readInt32LE(at + 44 + 4 * k)).concat(nPts);
      const q = at + 44 + 4 * nParts;
      rec.box = [0, 1, 2, 3].map((k) => s.readDoubleLE(at + 4 + 8 * k));
      rec.parts = starts.slice(0, -1).map((a, k) => Array.from({ length: starts[k + 1] - a }, (_, m) => [s.readDoubleLE(q + 16 * (a + m)), s.readDoubleLE(q + 16 * (a + m) + 8)]));
      out.push(rec);
    }
    o += 8 + len;
  }
  return out;
}

const [LON0, LON1, LAT0, LAT1] = (() => {
  const pts = [];
  for (let k = 0; k <= 16; k++) pts.push(toEarth((W * k) / 16, 0), toEarth((W * k) / 16, H), toEarth(0, (H * k) / 16), toEarth(W, (H * k) / 16));
  const lon = pts.map((p) => p[0]);
  const lat = pts.map((p) => p[1]);
  return [Math.min(...lon), Math.max(...lon), Math.min(...lat), Math.max(...lat)];
})();
console.log(`${id}: ${LON0.toFixed(2)}..${LON1.toFixed(2)} E, ${LAT0.toFixed(2)}..${LAT1.toFixed(2)} N, a cell of ${(CELL * 1000).toFixed(0)} m`);
// (the map may reach over the line where longitudes turn)
const onMap = (box) => [-360, 0, 360].some((t) => box[0] + t < LON1 && box[2] + t > LON0) && box[1] < LAT1 && box[3] > LAT0;
const boxOf = (ring) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [1e9, 1e9, -1e9, -1e9]);

/** All of the map's cells; a window of them is a smaller one of these. Masks are over a window's own cells. */
const ALL = { x0: 0, y0: 0, w: W, h: H };

/** The cells inside rings of longitude and latitude (even-odd), as a mask. */
function inside(rings, { x0: ox, y0: oy, w, h } = ALL) {
  const mask = new Uint8Array(w * h);
  const cross = Array.from({ length: h }, () => []);
  for (const ring of rings) {
    const pts = ring.map(([a, b]) => toMap(a, b)).map(([x, y]) => [x - ox, y - oy]);
    for (let i = 1; i < pts.length; i++) {
      let [x0, y0] = pts[i - 1];
      let [x1, y1] = pts[i];
      if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
      for (let j = Math.max(0, Math.ceil(y0 - 0.5)); j <= Math.min(h - 1, Math.ceil(y1 - 0.5) - 1); j++) cross[j].push(x0 + ((x1 - x0) * (j + 0.5 - y0)) / (y1 - y0));
    }
  }
  for (let j = 0; j < h; j++) {
    const c = cross[j].sort((a, b) => a - b);
    for (let k = 0; k + 1 < c.length; k += 2) for (let i = Math.max(0, Math.ceil(c[k] - 0.5)); i <= Math.min(w - 1, Math.ceil(c[k + 1] - 0.5) - 1); i++) mask[j * w + i] = 1;
  }
  return mask;
}

/** How far each cell is from the mask's cells of a value, cells (chamfer). */
function distance(mask, value = 1, { w, h } = ALL) {
  const n = w * h;
  const d = new Float32Array(n).fill(1e9);
  for (let k = 0; k < n; k++) if (mask[k] === value) d[k] = 0;
  const S = Math.SQRT2;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      let v = d[k];
      if (i) v = Math.min(v, d[k - 1] + 1);
      if (j) {
        v = Math.min(v, d[k - w] + 1);
        if (i) v = Math.min(v, d[k - w - 1] + S);
        if (i < w - 1) v = Math.min(v, d[k - w + 1] + S);
      }
      d[k] = v;
    }
  for (let j = h - 1; j >= 0; j--)
    for (let i = w - 1; i >= 0; i--) {
      const k = j * w + i;
      let v = d[k];
      if (i < w - 1) v = Math.min(v, d[k + 1] + 1);
      if (j < h - 1) {
        v = Math.min(v, d[k + w] + 1);
        if (i < w - 1) v = Math.min(v, d[k + w + 1] + S);
        if (i) v = Math.min(v, d[k + w - 1] + S);
      }
      d[k] = v;
    }
  return d;
}

/** The cells joined to some cells through cells that pass. */
function flood(starts, passes, { w, h } = ALL) {
  const n = w * h;
  const seen = new Uint8Array(n);
  const queue = [];
  const take = (k) => {
    if (k < 0 || k >= n || seen[k] || !passes(k)) return;
    seen[k] = 1;
    queue.push(k);
  };
  for (const k of starts) take(k);
  while (queue.length) {
    const k = queue.pop();
    const x = k % w;
    if (x) take(k - 1);
    if (x < w - 1) take(k + 1);
    take(k - w);
    take(k + w);
  }
  return seen;
}
const cellAt = (lon, lat) => {
  const [x, y] = toMap(lon, lat);
  return x >= 0 && y >= 0 && x < W && y < H ? Math.floor(y) * W + Math.floor(x) : -1;
};

// ---------------------------------------------------------------- the land and the waters

const h = new Float32Array(N);
{
  const places = [];
  for (let y = 0; y <= H; y += 16) for (let x = 0; x <= W; x += 16) places.push(toEarth(x, y));
  await fetchTiles(R.z, places);
  await fetchTiles(6, places);
  const at = tiles(R.z);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) h[j * W + i] = at(...toEarth(i + 0.5, j + 0.5));
}
/** The waters: 0 land, 1 the open sea, 2 and up a lake (see `lakes`), 255 land under the sea's level that stands dry. */
const water = new Uint8Array(N);
const lakes = [];

const land10 = shapes('ne_10m_land').flatMap((r) => r.parts);

/** Seas with a level of their own: a place in one, its level, and how far past Natural Earth's shore it may reach, km. */
const INLAND = [{ name: 'Caspian Sea', at: [50.6, 42], level: -28, reach: 8 }]
  .map((s) => ({
    ...s,
    // (in Natural Earth such a sea is a hole in the land)
    ring: land10.find((p) => {
      const b = boxOf(p);
      return b[2] - b[0] < 20 && b[0] < s.at[0] && b[2] > s.at[0] && b[1] < s.at[1] && b[3] > s.at[1];
    }),
  }))
  .map((s) => ({ ...s, mask: onMap(boxOf(s.ring)) ? inside([s.ring]) : null }))
  .filter((s) => s.mask?.some((v) => v));

// the open sea: Natural Earth's, as far as the land about it lies under the sea's level (a little
// way past its shore only: what lies lower further in is dry, the Netherlands' polders among it)
{
  const ocean = inside(land10.filter((p) => onMap(boxOf(p))));
  for (let k = 0; k < N; k++) ocean[k] = ocean[k] || INLAND.some((s) => s.mask[k]) ? 0 : 1;
  const off = distance(ocean);
  const reach = Math.max(4 / CELL, 3);
  const starts = [];
  for (let k = 0; k < N; k++) if (ocean[k] && h[k] < 0) starts.push(k);
  // (in a great river's mouth the tiles hold the river's own level, some metres over the sea's)
  const mouth = new Uint8Array(N);
  for (const e of ESTUARIES) {
    const [ex, ey] = toMap(...e.at);
    const r = e.km / CELL;
    for (let y = Math.max(0, Math.ceil(ey - r)); y <= Math.min(H - 1, ey + r); y++) for (let x = Math.max(0, Math.ceil(ex - r)); x <= Math.min(W - 1, ex + r); x++) if (Math.hypot(x - ex, y - ey) < r) mouth[y * W + x] = e.under;
  }
  const sea = flood(starts, (k) => (ocean[k] ? h[k] < Math.max(1, mouth[k]) : h[k] < 0 && off[k] < reach));
  for (let k = 0; k < N; k++)
    if (sea[k]) {
      water[k] = 1;
      h[k] = Math.min(-1, h[k]);
    }
}

// its bed where the fine tiles know none of it (they hold the bare level there): the coarse ones'
{
  const coarse = tiles(6);
  const shore = distance(water, 0);
  for (let k = 0; k < N; k++) {
    if (water[k] !== 1 || h[k] < -3) continue;
    const bed = coarse(...toEarth((k % W) + 0.5, Math.floor(k / W) + 0.5));
    if (bed < -8) h[k] = Math.max(bed, -1 - shore[k] * CELL * 25);
  }
}

// The straits. A cell is a kilometre or two wide, and a narrower strait is lost between the land on
// its sides: an island grown fast to the mainland, the Bosphorus shut. So a channel two cells wide is
// laid wherever two lands that are two in Natural Earth come together, along the line as far from one as
// from the other; and along PASSES, which part two sides of one land.
{
  const LEAST = 60;
  const of = new Uint16Array(N);
  let lands = 0;
  const rings = land10.filter((p) => onMap(boxOf(p)) && !INLAND.some((s) => s.ring === p));
  // (Natural Earth cuts a land in two where longitudes turn: Chukotka, Wrangel Island. They are one)
  const turning = (ring) => ring.some(([lon]) => Math.abs(lon) > 179.99);
  let turned = 0;
  for (const ring of rings) {
    const b = boxOf(ring.map((p) => toMap(...p)));
    const x0 = Math.max(0, Math.floor(b[0]) - 1);
    const y0 = Math.max(0, Math.floor(b[1]) - 1);
    const win = { x0, y0, w: Math.min(W, Math.ceil(b[2]) + 1) - x0, h: Math.min(H, Math.ceil(b[3]) + 1) - y0 };
    if (win.w <= 0 || win.h <= 0) continue;
    const mask = inside([ring], win);
    const cells = [];
    for (let k = 0; k < mask.length; k++) if (mask[k]) cells.push((win.y0 + Math.floor(k / win.w)) * W + win.x0 + (k % win.w));
    // (the islands of a sea with a level of its own are that sea's matter)
    if (cells.length < LEAST || INLAND.some((s) => s.mask[cells[cells.length >> 1]])) continue;
    const me = turning(ring) ? (turned ||= ++lands) : ++lands;
    for (const k of cells) of[k] = me;
  }
  // whose land is nearest, out to three cells from it
  const steps = new Uint8Array(N);
  let edge = [];
  for (let k = 0; k < N; k++) if (of[k]) edge.push(k);
  for (let d = 1; d <= 3; d++) {
    const next = [];
    for (const k of edge) {
      const x = k % W;
      for (const n of [x ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W])
        if (n >= 0 && n < N && !of[n]) {
          of[n] = of[k];
          steps[n] = d;
          next.push(n);
        }
    }
    edge = next;
  }
  const channel = new Set();
  for (let k = 0; k < N; k++) {
    if (!of[k]) continue;
    for (const n of [k % W < W - 1 ? k + 1 : -1, k + W < N ? k + W : -1]) if (n >= 0 && of[n] && of[n] !== of[k]) channel.add(k).add(n);
  }
  for (const pass of PASSES) {
    const pts = pass.way.map((p) => toMap(...p));
    const r = Math.max(1.3, 0.5 / CELL);
    for (let i = 1; i < pts.length; i++) {
      const n = Math.ceil(2 * Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])) || 1;
      for (let s = 0; s <= n; s++) {
        const px = pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * s) / n;
        const py = pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * s) / n;
        for (let y = Math.max(0, Math.ceil(py - r - 0.5)); y <= Math.min(H - 1, py + r - 0.5); y++)
          for (let x = Math.max(0, Math.ceil(px - r - 0.5)); x <= Math.min(W - 1, px + r - 0.5); x++) if (Math.hypot(x + 0.5 - px, y + 0.5 - py) <= r) channel.add(y * W + x);
      }
    }
  }
  // (only those the sea comes into: an island in a river is the river's)
  const joined = flood([...Array(N).keys()].filter((k) => water[k] === 1), (k) => water[k] === 1 || channel.has(k));
  for (const k of channel) if (!joined[k]) channel.delete(k);
  // (deep enough that the map, which draws a smooth surface through the cells, shows water between its banks)
  const bed = new Map();
  let opened = 0;
  for (const k of channel) {
    const x = k % W;
    let bank = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < W && k + dy * W >= 0 && k + dy * W < N) bank = Math.max(bank, h[k + dy * W + dx]);
    bed.set(k, Math.min(h[k], -5 - 0.6 * bank));
    if (water[k] !== 1) opened++;
  }
  for (const [k, v] of bed) {
    water[k] = 1;
    h[k] = v;
  }
  console.log(`  straits: ${lands} lands, ${channel.size} cells of channels between them, ${opened} of which were land`);
}

// the seas with a level of their own
for (const s of INLAND) {
  const near = distance(s.mask);
  const starts = [];
  for (let k = 0; k < N; k++) if (s.mask[k]) starts.push(k);
  const wet = flood(starts, (k) => !water[k] && h[k] < s.level + 0.4 && near[k] * CELL < s.reach);
  // (specks of ground a hand's breadth over a shallow sea are the tiles' own unevenness, not islands)
  const speck = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    if (wet[k] || speck[k] || water[k] || near[k] > 0 || h[k] > s.level + 6) continue;
    const island = [k];
    speck[k] = 1;
    for (let i = 0; i < island.length && island.length <= 60; i++)
      for (const n of [island[i] - 1, island[i] + 1, island[i] - W, island[i] + W])
        if (n >= 0 && n < N && !wet[n] && !speck[n]) {
          speck[n] = 1;
          island.push(n);
        }
    if (island.length <= 60) for (const n of island) wet[n] = 1;
  }
  const n = lakes.push({ name: s.name, level: s.level, end: true }) + 1;
  // its bed: the tiles hold it in places only (elsewhere its surface), the coarse ones throughout
  const coarse = tiles(6);
  const shore = distance(wet, 0);
  for (let k = 0; k < N; k++) {
    if (!wet[k]) continue;
    water[k] = n;
    const bed = coarse(...toEarth((k % W) + 0.5, Math.floor(k / W) + 0.5));
    // (from the shore down to the bed's own depth, no steeper than 25 m a km: the two fields' shores differ)
    h[k] = Math.max(s.level - 2 - shore[k] * CELL * 25, Math.min(s.level - 2, bed));
  }
  // what lies still lower about it and is dry stands just over it
  for (let k = 0; k < N; k++) if (!water[k] && h[k] < s.level + 1 && near[k] * CELL < 40) h[k] = s.level + 1;
}

// the lakes: each the level ground the tiles hold where Natural Earth has a lake. Where they hold no
// level ground there (a lake's bed, a great lake's), it is Natural Earth's own shape, at the height of its shore.
{
  const LEVELS = { 'Lake Superior': 183, 'Lake Michigan': 176, 'Lake Huron': 176, 'Lake Erie': 174, 'Lake Ontario': 75, 'Lake Victoria': 1134, 'Lake Tanganyika': 773, 'Lake Malawi': 474, 'Lake Baikal': 456, 'Lake Ladoga': 5, 'Lake Onega': 33 };
  const SHEETS = ['ne_10m_lakes', 'ne_10m_lakes_europe', 'ne_10m_lakes_north_america', 'ne_10m_lakes_australia'];
  const found = SHEETS.flatMap((n) => shapes(n))
    .filter((r) => onMap(r.box) && !/playa/i.test(r.featurecla ?? '') && !/swamp/i.test(r.name))
    .map((r) => {
      const pts = r.parts[0].map((p) => toMap(...p));
      const b = boxOf(pts);
      const x0 = Math.max(0, Math.floor(b[0]) - 10);
      const y0 = Math.max(0, Math.floor(b[1]) - 10);
      return { r, win: { x0, y0, w: Math.min(W, Math.ceil(b[2]) + 10) - x0, h: Math.min(H, Math.ceil(b[3]) + 10) - y0 } };
    })
    .filter(({ win }) => win.w > 0 && win.h > 0 && win.w * win.h > 400)
    .map((l) => ({ ...l, mask: inside(l.r.parts, l.win) }))
    .map((l) => ({ ...l, cells: l.mask.reduce((a, v) => a + v, 0) }))
    .sort((a, b) => b.cells - a.cells);
  for (const { r, win, mask } of found) {
    if (lakes.length >= 245) break;
    const n = win.w * win.h;
    const G = (k) => (win.y0 + Math.floor(k / win.w)) * W + win.x0 + (k % win.w);
    const hs = [];
    for (let k = 0; k < n; k++) if (mask[k] && !water[G(k)]) hs.push(h[G(k)]);
    const LEAST = 70;
    if (hs.length < LEAST) continue;
    const name = r.name_en || r.name || '';
    // its level: the height most of its ground has
    const counts = new Map();
    for (const v of hs) counts.set(Math.round(v * 2), (counts.get(Math.round(v * 2)) ?? 0) + 1);
    const [mode, share] = [...counts].sort((a, b) => b[1] - a[1])[0];
    let level = mode / 2;
    const near = distance(mask, 1, win);
    const starts = [];
    for (let k = 0; k < n; k++) if (mask[k] && Math.abs(h[G(k)] - level) < 0.6) starts.push(k);
    let wet = flood(starts, (k) => !water[G(k)] && Math.abs(h[G(k)] - level) < 1.2 && near[k] < 5, win);
    let size = wet.reduce((a, b) => a + b, 0);
    const flat = size >= 0.5 * hs.length && share / hs.length >= 0.2;
    if (!flat) {
      const rim = [];
      for (let k = 0; k < n; k++) if (near[k] > 0 && near[k] < 2 && !water[G(k)]) rim.push(h[G(k)]);
      if (!rim.length) continue;
      level = LEVELS[name] ?? Math.round(rim.sort((a, b) => a - b)[Math.floor(rim.length * 0.1)] - 1);
      wet = mask.map((v, k) => (v && !water[G(k)] ? 1 : 0));
      size = hs.length;
    }
    if (size < LEAST) continue;
    const me = lakes.push({ name, level, end: /alkaline|salt/i.test(r.featurecla ?? '') }) + 1;
    const shore = distance(wet, 0, win);
    const rim = distance(wet, 1, win);
    for (let k = 0; k < n; k++) {
      const g = G(k);
      if (wet[k]) {
        water[g] = me;
        const bed = level - 4 - Math.min(60, shore[k] * CELL * 25);
        h[g] = flat ? bed : Math.min(level - 4, Math.max(h[g], level - 1500) < level - 8 ? h[g] : bed);
      } else if (!water[g] && rim[k] < 4) h[g] = Math.max(h[g], level + 3);
    }
    if (size * CELL * CELL > 1500 || !flat) console.log(`  lake ${name || '(no name)'}: ${level} m${flat ? '' : ' (by its shore)'}, ${(size * CELL * CELL).toFixed(0)} km²${lakes.at(-1).end ? ', closed' : ''}`);
  }
  console.log(`  lakes ${lakes.length}`);
}

// a lagoon, at the sea's own level and open to it, is the sea's
{
  const open = new Set();
  for (let k = W; k < N - W; k++) if (water[k] === 1) for (const q of [k - 1, k + 1, k - W, k + W]) if (water[q] >= 2 && water[q] < 255 && Math.abs(lakes[water[q] - 2].level) <= 3) open.add(water[q]);
  for (let k = 0; k < N; k++)
    if (open.has(water[k])) {
      water[k] = 1;
      h[k] = Math.min(-1, h[k]);
    }
}

// land: never at the sea's level; under it, dry, and marked so
for (let k = 0; k < N; k++) {
  if (water[k]) continue;
  if (h[k] >= -1 && h[k] < 1) h[k] = 1;
  else if (h[k] < 0) water[k] = 255;
}
// (dry land under the sea's level beside the open sea would stand as a wall of water: it is the sea's)
{
  let more = true;
  while (more) {
    more = false;
    for (let k = W; k < N - W; k++)
      if (water[k] === 255 && (water[k - 1] === 1 || water[k + 1] === 1 || water[k - W] === 1 || water[k + W] === 1)) (water[k] = 0), (h[k] = 1), (more = true);
  }
}
// a strip of land parts a lake from the sea, and from a lake lower than it; and no land beside a lake lies under its level
for (let more = true; more; ) {
  more = false;
  const level = (q) => (water[q] >= 2 && water[q] < 255 ? lakes[water[q] - 2].level : -1e9);
  const raise = (k, to) => {
    // (heights under -60 m are kept in steps of ten)
    h[k] = Math.max(to + (to < -50 ? 10 : 3), to > -1 ? 1 : -1e9);
    water[k] = h[k] < 0 ? 255 : 0;
    more = true;
  };
  for (let k = 0; k < N; k++) {
    const x = k % W;
    const about = [x ? k - 1 : k, x < W - 1 ? k + 1 : k, k >= W ? k - W : k, k < N - W ? k + W : k];
    const mine = level(k);
    if (mine > -1e9) {
      h[k] = Math.min(h[k], mine - (mine < -50 ? 14 : 4));
      if (about.some((q) => (water[q] === 1 && mine > -1) || (level(q) > -1e9 && level(q) < mine))) raise(k, mine);
    } else if (water[k] !== 1) {
      const over = Math.max(...about.map(level));
      if (over > -1e9 && h[k] < over + (over < -50 ? 8 : 2)) raise(k, over);
    }
  }
}
console.log(`  land ${((100 * water.reduce((a, v) => a + (v === 0 || v === 255), 0)) / N).toFixed(1)} %, dry under the sea's level ${((100 * water.reduce((a, v) => a + (v === 255), 0)) / N).toFixed(1)} %`);

// ---------------------------------------------------------------- the climate

/** A chunk of NASA POWER's climatology (Zarr; Blosc about Zstandard): the whole Earth, 361 rows of 576. */
function chunk(b) {
  const type = b[3];
  const size = b.readUInt32LE(4);
  const block = b.readUInt32LE(8);
  const out = Buffer.alloc(size);
  for (let i = 0; i * block < size; i++) {
    const len = Math.min(block, size - i * block);
    const at = b.readUInt32LE(16 + 4 * i);
    const part = zstdDecompressSync(b.subarray(at + 4, at + 4 + b.readUInt32LE(at)));
    const m = len / type;
    for (let t = 0; t < type; t++) for (let k = 0; k < m; k++) out[i * block + k * type + t] = part[t * m + k];
  }
  return Float32Array.from({ length: size / 4 }, (_, k) => out.readFloatLE(4 * k) / 100 + 1000);
}

const climate = (() => {
  // each thirteen fields: the months, and the year
  const read = (name) => Array.from({ length: 13 }, (_, i) => chunk(need(`power/${name}.${i}`, `https://nasa-power.s3.us-west-2.amazonaws.com/merra2/spatial/power_merra2_climatology_spatial_lst.zarr/${name}/${i}.0.0`)));
  const T = read('T2M');
  const P = read('PRECTOTCORR');
  // the rain, tenths of a mm a month: TerraClimate, the mean of ten years (1991 to 2009, every other), every tenth of its cells (some 37 km), over land alone
  const RW = 1080;
  const RH = 415;
  const fell = Array.from({ length: 12 }, () => new Float32Array(RW * RH));
  for (let year = 1991; year <= 2009; year += 2) {
    const b = need(`terraclimate/ppt.${year}.dods`, `https://thredds.northwestknowledge.net/thredds/dodsC/TERRACLIMATE_ALL/data/TerraClimate_ppt_${year}.nc.dods?ppt.ppt[0:1:11][0:10:4142][0:10:10799]`);
    const at = b.indexOf('Data:\n') + 6 + 8;
    for (let m = 0; m < 12; m++) for (let k = 0; k < RW * RH; k++) fell[m][k] += b.readInt32BE(at + 4 * (m * RW * RH + k)) / 10;
  }
  /** The rain of each month about a place, mm (null where there is no land near). */
  const rainAt = (lon, lat, reach) => {
    const gx = (lon + 179.98347) * 3;
    const gy = (81.51653 - lat) * 3;
    const ry = reach * 3;
    for (const r of [ry, Math.max(5, 2 * ry)]) {
      const rx = r / Math.max(0.15, Math.cos(lat * RAD));
      const sum = new Float64Array(12);
      let w = 0;
      for (let y = Math.max(0, Math.ceil(gy - r)); y <= Math.min(RH - 1, gy + r); y++)
        for (let x = Math.ceil(gx - rx); x <= gx + rx; x++) {
          const k = y * RW + (((x % RW) + RW) % RW);
          if (fell[0][k] < 0) continue; // (the sea)
          const d = Math.hypot((x - gx) / rx, (y - gy) / r);
          if (d >= 1) continue;
          const u = 1 - d;
          w += u;
          for (let m = 0; m < 12; m++) sum[m] += (u * fell[m][k]) / 10;
        }
      if (w > 0) return sum.map((v) => v / w);
    }
    return null;
  };
  const ground = tiles(6);
  const known = new Map();
  const value = (i, j) => {
    const x = ((i % 576) + 576) % 576;
    const key = j * 576 + x;
    if (known.has(key)) return known.get(key);
    const months = Array.from({ length: 12 }, (_, m) => m);
    // how high the ground is there (the mean of it)
    let elev = 0;
    for (let v = -2; v <= 2; v++)
      for (let u = -2; u <= 2; u++) {
        const lon = -180 + 0.625 * i + 0.125 * u;
        const lat = -90 + 0.5 * j + 0.1 * v;
        try {
          elev += Math.max(0, ground(lon, lat)) / 25;
        } catch {
          // (off the map, past the tiles that were fetched for it)
        }
      }
    // temperatures as they would be at the sea's level (6.5 °C a km), so that the map's own heights can cool them
    const out = [...months.map((m) => T[m][key] + (6.5 * elev) / 1000), ...months.map((m) => P[m][key] * 30.44), elev];
    known.set(key, out);
    return out;
  };
  const GW = R.widthKm > 2000 ? 129 : 49;
  const spacing = R.widthKm / (GW - 1) / 111.2;
  const GH = Math.round(((GW - 1) * H) / W) + 1;
  const out = [[], [], [], []];
  for (let j = 0; j < GH; j++)
    for (let i = 0; i < GW; i++) {
      const [lon, lat] = toEarth((W * i) / (GW - 1), (H * j) / (GH - 1));
      const gx = (lon + 180) / 0.625;
      const gy = (lat + 90) / 0.5;
      const a = Math.floor(gx);
      const b = Math.floor(gy);
      const u = gx - a;
      const v = gy - b;
      const c = [value(a, b), value(a + 1, b), value(a, b + 1), value(a + 1, b + 1)];
      const here = c[0].map((_, q) => (c[0][q] * (1 - u) + c[1][q] * u) * (1 - v) + (c[2][q] * (1 - u) + c[3][q] * u) * v);
      const t = here.slice(0, 12);
      const p = rainAt(lon, lat, Math.max(0.35, spacing)) ?? here.slice(12, 24);
      // (TerraClimate is near the truth on plains, but in mountains counts half as much again and twice: there no
      // more than NASA POWER has, and a tenth. Not in Burma, whose monsoon POWER hardly knows of)
      const most = 1.1 * here.slice(12, 24).reduce((s, x) => s + x, 0);
      const all = p.reduce((s, x) => s + x, 0);
      const high = lon > 91 && lon < 106 && lat > 8 && lat < 27 ? 0 : Math.min(1, Math.max(0, (here[24] - 200) / 400));
      const held = all > most ? 1 - high * (1 - most / all) : 1;
      for (let m = 0; m < 12; m++) p[m] *= held;
      const mean = t.reduce((s, x) => s + x, 0) / 12;
      const rain = p.reduce((s, x) => s + x, 0);
      // how dry the summer is, 0..1: its three warmest months' share of the year's rain (a quarter of it and more is no drought)
      const warm = t.map((x, m) => [x, p[m]]).sort((x, y) => y[0] - x[0]).slice(0, 3);
      const share = warm.reduce((s, x) => s + x[1], 0) / 3 / Math.max(0.3, rain / 12);
      [mean, Math.max(...t) - mean, rain, Math.min(1, Math.max(0, 1.15 - share))].forEach((x, q) => out[q].push(Math.round(100 * x) / 100));
    }
  return { w: GW, h: GH, mean: out[0].map((v) => Math.round(v * 10) / 10), swing: out[1].map((v) => Math.round(v * 10) / 10), rain: out[2].map(Math.round), dry: out[3] };
})();
const climateAt = (f, x, y) => {
  const gx = Math.min(climate.w - 1.001, (x / W) * (climate.w - 1));
  const gy = Math.min(climate.h - 1.001, (y / H) * (climate.h - 1));
  const i = Math.floor(gx);
  const j = Math.floor(gy);
  const u = gx - i;
  const v = gy - j;
  const k = j * climate.w + i;
  return (f[k] * (1 - u) + f[k + 1] * u) * (1 - v) + (f[k + climate.w] * (1 - u) + f[k + climate.w + 1] * u) * v;
};

// ---------------------------------------------------------------- the rivers

// Natural Earth says which rivers there are, the land where they run: its lines lie a km or two off
// a valley's floor. So the land's own drainage is worked out, and takes Natural Earth's names.
const rivers = (() => {
  const named = ['ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_europe', 'ne_10m_rivers_north_america', 'ne_10m_rivers_australia'].flatMap((n) => shapes(n)).filter((r) => onMap(r.box) && !/canal/i.test(`${r.featurecla} ${r.name} ${r.name_en}`));
  // (and those told by hand, where Natural Earth's line has gaps: its way is laid whatever the land says)
  const within = ([lon, lat], [x0, y0, x1, y1]) => lon >= x0 && lon <= x1 && lat >= y0 && lat <= y1;
  const courses = [...COURSES, ...(R.courses ?? [])].flatMap((c) => (c.way ? [c] : named.filter((r) => (r.name_en || r.name).replace(/ River$/, '') === c.line).flatMap((r) => r.parts.map((p) => ({ ...c, way: p.filter((v) => within(v, c.box)) })).filter((v) => v.way.length > 1)))).filter((c) => onMap(boxOf(c.way)));
  for (const c of courses) named.push({ name: c.en ?? '', name_en: c.en ?? '', name_ru: c.ru ?? '', parts: [c.way], featurecla: 'River' });
  const g = Float32Array.from(h);
  // how much the land rises and falls about a place (on level ground its drainage is led along the known rivers)
  const B = 12;
  const bw = Math.ceil(W / B);
  const lo = new Float32Array(bw * Math.ceil(H / B)).fill(1e9);
  const hi = new Float32Array(lo.length).fill(-1e9);
  for (let k = 0; k < N; k++) {
    const b = Math.floor(Math.floor(k / W) / B) * bw + Math.floor((k % W) / B);
    lo[b] = Math.min(lo[b], h[k]);
    hi[b] = Math.max(hi[b], h[k]);
  }
  const line = (pts, fn) => {
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const n = Math.max(1, Math.ceil(2 * Math.hypot(x1 - x0, y1 - y0)));
      for (let s = 0; s <= n; s++) {
        const x = Math.floor(x0 + ((x1 - x0) * s) / n);
        const y = Math.floor(y0 + ((y1 - y0) * s) / n);
        if (x >= 0 && y >= 0 && x < W && y < H) fn(x, y);
      }
    }
  };
  const burnt = new Uint8Array(N);
  for (const r of named)
    for (const part of r.parts)
      line(part.map((p) => toMap(...p)), (x, y) => {
        const b = Math.floor(y / B) * bw + Math.floor(x / B);
        const k = y * W + x;
        if (burnt[k]) return;
        burnt[k] = 1;
        // (where a cell is wider than a gorge, the land itself does not show the river's way through)
        if (CELL > 0.6) {
          let floor = h[k];
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) floor = Math.min(floor, h[k + dy * W + dx]);
          // (the deeper the more broken the land: a line a little off a gorge's floor lies far over it)
          g[k] = floor - 200 - (R.shallow ? 0 : 2.5 * (hi[b] - lo[b]));
        } else if (hi[b] - lo[b] < 40) g[k] -= 20;
      });
  const laid = new Uint8Array(N);
  for (const [i, c] of courses.entries()) {
    let floor = 1e9;
    line(c.way.map((p) => toMap(...p)), (x, y) => {
      const k = y * W + x;
      if (water[k] && water[k] < 255) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H && !water[k + dy * W + dx]) floor = Math.min(floor, h[k + dy * W + dx]);
      g[k] = Math.min(g[k], (c.line ? h[k] : floor) - 1500);
      burnt[k] = 1;
      laid[k] = i + 1;
    });
  }
  // (where the heads of two rivers touch, and the one would run over into the other: the divide, as it stands)
  for (const d of DIVIDES) {
    const [x0, y0] = toMap(...d.at);
    const r = Math.max(3, d.km / CELL);
    for (let y = Math.max(0, Math.ceil(y0 - r)); y <= Math.min(H - 1, y0 + r); y++)
      for (let x = Math.max(0, Math.ceil(x0 - r)); x <= Math.min(W - 1, x0 + r); x++) if (Math.hypot(x - x0, y - y0) < r) (g[y * W + x] = h[y * W + x] + 100), (burnt[y * W + x] = 0);
  }
  // where the rivers from beyond the map come in
  const inflow = [];
  for (const { name, at, q } of R.inflow ?? []) {
    const [x, y] = toMap(...at);
    let best = -1;
    let far = 60;
    for (let dy = -60; dy <= 60; dy++)
      for (let dx = -60; dx <= 60; dx++) {
        const cx = Math.round(x) + dx;
        const cy = Math.round(y) + dy;
        if (cx < 5 || cy < 5 || cx >= W - 5 || cy >= H - 5 || !burnt[cy * W + cx]) continue;
        if (Math.hypot(dx, dy) < far) {
          far = Math.hypot(dx, dy);
          best = cy * W + cx;
        }
      }
    // (from the very edge, where that is near)
    if (best >= 0) {
      const [bx, by] = [best % W, Math.floor(best / W)];
      let near = 150;
      for (let cy = Math.max(1, by - 150); cy <= Math.min(H - 2, by + 150); cy++)
        for (let cx = Math.max(1, bx - 150); cx <= Math.min(W - 2, bx + 150); cx++) {
          if (Math.min(cx, cy, W - 1 - cx, H - 1 - cy) > 2 || !burnt[cy * W + cx]) continue;
          const d = Math.hypot(cx - bx, cy - by);
          if (d < near) {
            near = d;
            best = cy * W + cx;
          }
        }
    }
    if (best >= 0) inflow.push({ k: best, q });
    console.log(`  ${name} comes in: ${best < 0 ? 'NOT FOUND' : `${(far * CELL).toFixed(0)} km off`}`);
  }
  const comesIn = (x, y) => inflow.some(({ k }) => Math.hypot((k % W) - x, Math.floor(k / W) - y) < 120);
  // the water's way: from the seas and the map's edges up over the land, lowest first
  const heap = new Int32Array(N);
  let size = 0;
  const f = new Float32Array(N);
  const push = (k) => {
    let i = size++;
    while (i) {
      const p = (i - 1) >> 1;
      if (f[heap[p]] <= f[k]) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = k;
  };
  const pop = () => {
    const top = heap[0];
    const last = heap[--size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && f[heap[c + 1]] < f[heap[c]]) c++;
      if (f[heap[c]] >= f[last]) break;
      heap[i] = heap[c];
      i = c;
    }
    heap[i] = last;
    return top;
  };
  const down = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  // rivers end in the sea, and where the region has lakes and pans no water leaves
  const pan = new Uint8Array(N);
  for (const p of R.sinks ?? []) {
    const c = cellAt(...p);
    if (c < 0) continue;
    if (water[c] >= 2 && water[c] < 255) lakes[water[c] - 2].end = true;
    else for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pan[Math.min(N - 1, Math.max(0, c + dy * W + dx))] = 1;
  }
  const isSea = (k) => water[k] === 1 || pan[k] === 1 || (water[k] >= 2 && water[k] < 255 && lakes[water[k] - 2].end);
  for (let k = 0; k < N; k++) {
    const x = k % W;
    if (isSea(k) || ((x === 0 || x === W - 1 || k < W || k >= N - W) && !comesIn(x, Math.floor(k / W)))) (done[k] = 1), (f[k] = water[k] === 1 ? -1000 : isSea(k) ? g[k] : h[k]), push(k);
  }
  const order = new Int32Array(N);
  let n = 0;
  while (size) {
    const k = pop();
    order[n++] = k;
    const x = k % W;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || x + dx < 0 || x + dx >= W) continue;
        const q = k + dy * W + dx;
        if (q < 0 || q >= N || done[q]) continue;
        done[q] = 1;
        f[q] = Math.max(g[q], f[k] + 1e-4);
        down[q] = k;
        push(q);
      }
  }
  // (on a slope the steepest way down, not the way the water's rise came)
  for (let k = 0; k < N; k++) {
    if (down[k] < 0) continue;
    const x = k % W;
    let best = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || x + dx < 0 || x + dx >= W) continue;
        const q = k + dy * W + dx;
        if (q < 0 || q >= N) continue;
        const s = (f[k] - f[q]) / Math.hypot(dx, dy);
        if (s > best) {
          best = s;
          down[k] = q;
        }
      }
  }
  // the discharge, m³/s: what of the rain runs off
  const flow = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    if (isSea(k)) continue;
    const x = k % W;
    const y = Math.floor(k / W);
    const rain = climateAt(climate.rain, x, y);
    const t = climateAt(climate.mean, x, y) - (6.5 * Math.max(0, h[k])) / 1000;
    // what the year's warmth takes up of it (Turc and Pike's rule, by Holdridge's 59 mm a degree)
    const warmth = Math.max(1, t > 0 ? t + 0.15 * climateAt(climate.swing, x, y) : 0.35 * (t + climateAt(climate.swing, x, y)));
    const lost = rain / Math.sqrt(1 + (rain / (59 * warmth)) ** 2);
    flow[k] = ((rain - lost) * 0.85 * CELL * CELL * 1e3) / 31.557e6;
  }
  for (const { k, q } of inflow) flow[k] += q;
  const byHeight = order.slice().sort((a, b) => f[b] - f[a]);
  for (const k of byHeight) if (down[k] >= 0) flow[down[k]] += flow[k];
  // the rivers, greatest first: from its mouth each is followed up its greater branch
  const up = (k) => {
    const x = k % W;
    const inflows = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || x + dx < 0 || x + dx >= W) continue;
        const q = k + dy * W + dx;
        if (q >= 0 && q < N && down[q] === k && !isSea(q)) inflows.push(q);
      }
    return inflows.sort((a, b) => flow[b] - flow[a]);
  };
  const trace = (LEAST) => {
    const taken = new Int32Array(N).fill(-1);
    const out = [];
    const mouths = [];
    for (let k = 0; k < N; k++) if (!isSea(k) && flow[k] >= LEAST && (down[k] < 0 || isSea(down[k]))) mouths.push({ k, into: null });
    const queue = mouths.sort((a, b) => flow[b.k] - flow[a.k]);
    while (queue.length) {
      const { k: mouth, into } = queue.shift();
      if (taken[mouth] >= 0) continue;
      const me = out.length;
      const cells = [];
      for (let k = mouth; k !== undefined && flow[k] >= 0.18 * LEAST; ) {
        cells.push(k);
        taken[k] = me;
        k = up(k)[0];
      }
      if (cells.length < 85) continue;
      out.push({ cells: cells.reverse(), into, q: flow[mouth] });
      for (const c of cells) for (const b of up(c)) if (taken[b] < 0 && flow[b] >= LEAST) queue.push({ k: b, into: { river: me, cell: c } });
      queue.sort((a, b) => flow[b.k] - flow[a.k]);
    }
    return out;
  };
  // (from 9 m³/s on a small map; on a great one only its greater rivers)
  let least = 9;
  let out = trace(least);
  while (out.length > 210) out = trace((least *= 1.3));
  while (out.length < 90 && least > 2) out = trace((least /= 1.3));
  console.log(`  rivers from ${least.toFixed(0)} m³/s`);
  // their names: a name goes to the river that lies along the most of it
  const along = new Map();
  for (const r of named) {
    const name = (r.name_en || r.name).replace(/ River$| \(.*\)$/, '').replace(/^Syr Dar$/, 'Syr Darya');
    if (!name) continue;
    const near = new Uint8Array(N);
    const reach = Math.max(2, Math.round(4 / CELL));
    for (const part of r.parts)
      line(part.map((p) => toMap(...p)), (x, y) => {
        for (let dy = -reach; dy <= reach; dy += 2) for (let dx = -reach; dx <= reach; dx++) if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H) near[(y + dy) * W + x + dx] = 1;
      });
    const proper = RIVER_NAMES[name] ?? { en: name, ru: (r.name_ru || '').normalize('NFD').replace(/\u0301/g, '').normalize('NFC').replace(/^(река|озеро) | (река|озеро)$/gi, '') };
    const key = `${proper.en}|${proper.ru}`;
    const e = along.get(key) ?? { ...proper, hits: new Map(), spots: new Map() };
    out.forEach((v, i) => {
      // (by the water there: a river goes by the name of its lower course)
      let c = 0;
      let much = 0;
      const spots = e.spots.get(i) ?? [];
      for (const [at, k] of v.cells.entries())
        if (near[k] || near[Math.max(0, k - W)]) {
          c++;
          much += flow[k];
          spots.push(at);
        }
      if (c > 50) {
        e.hits.set(i, (e.hits.get(i) ?? 0) + much);
        e.spots.set(i, spots);
      }
    });
    along.set(key, e);
  }
  const claims = [...along.values()].flatMap((e) => [...e.hits].map(([i, c]) => ({ e, i, c, part: c / out[i].cells.reduce((a, k) => a + flow[k], 0) })));
  const used = new Set();
  for (const c of claims.sort((a, b) => b.c - a.c)) {
    const r = out[c.i];
    if (r.name || used.has(c.e) || c.part < 0.3) continue;
    r.name = { en: c.e.en, ru: c.e.ru || c.e.en };
    r.by = c.e;
    used.add(c.e);
  }
  // a river that bears the name of its lower course and runs on up a greater branch of another name (the
  // Mississippi up the Missouri) is two: the branch, with its own name, from where the one's own line leaves it
  for (const c of claims) {
    const r = out[c.i];
    if (used.has(c.e) || !r.by || r.by === c.e) continue;
    const own = r.by.spots.get(c.i).slice().sort((a, b) => a - b);
    const head = own[Math.floor(own.length * 0.02)];
    const above = c.e.spots.get(c.i).filter((at) => at < head);
    if (above.length < 120 || above.length < 0.4 * head) continue;
    const me = out.length;
    out.push({ cells: r.cells.slice(0, head), into: { river: c.i, cell: r.cells[head] }, q: flow[r.cells[head - 1]], name: { en: c.e.en, ru: c.e.ru || c.e.en } });
    const moved = new Set(out[me].cells);
    r.cells = r.cells.slice(head);
    r.by = null;
    for (const v of out) if (v.into?.river === c.i && moved.has(v.into.cell) && v !== out[me]) v.into = { river: me, cell: v.into.cell };
    used.add(c.e);
  }
  // as lines, smoothed; a lake on the way parts a river in two
  const lines = [];
  const smooth = (cells) => {
    let p = cells.map((k) => [(k % W) + 0.5, Math.floor(k / W) + 0.5]);
    for (let s = 0; s < 3; s++) p = p.map((q, i) => (i === 0 || i === p.length - 1 ? q : [(p[i - 1][0] + 2 * q[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * q[1] + p[i + 1][1]) / 4]));
    return thin(p, 0.45);
  };
  const thin = (p, eps) => {
    const keep = new Uint8Array(p.length);
    keep[0] = keep[p.length - 1] = 1;
    const stack = [[0, p.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const dx = p[b][0] - p[a][0];
      const dy = p[b][1] - p[a][1];
      const l = Math.hypot(dx, dy) || 1;
      let far = eps;
      let at = -1;
      for (let i = a + 1; i < b; i++) {
        const d = Math.abs((p[i][0] - p[a][0]) * dy - (p[i][1] - p[a][1]) * dx) / l;
        if (d > far) {
          far = d;
          at = i;
        }
      }
      if (at > 0) {
        keep[at] = 1;
        stack.push([a, at], [at, b]);
      }
    }
    return p.filter((_, i) => keep[i]);
  };
  const index = new Map();
  out.forEach((r, i) => {
    const runs = [];
    let run = [];
    for (const k of r.cells) {
      const inLake = water[k] >= 2 && water[k] < 255;
      if (inLake) {
        if (run.length) {
          run.push(k);
          runs.push({ run, end: 'water' });
          run = [];
        }
      } else run.push(k);
    }
    const mouth = r.cells[r.cells.length - 1];
    if (run.length) {
      if (r.into) run.push(r.into.cell);
      else if (down[mouth] >= 0) run.push(down[mouth]);
      runs.push({ run, end: r.into ? r.into.river : down[mouth] >= 0 && water[down[mouth]] ? 'water' : 'edge' });
    }
    const ids = [];
    for (const { run: c, end } of runs) {
      if (c.length < (c.some((k) => laid[k]) ? 6 : 27)) continue;
      ids.push(lines.length);
      lines.push({ cells: new Set(c), points: smooth(c).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), q: Math.round(flow[c[c.length - 2]] * 10) / 10, end, ...(r.name ? { name: r.name } : {}) });
    }
    index.set(i, ids);
  });
  for (const l of lines) {
    if (typeof l.end !== 'number') continue;
    // (which stretch of the river it flows into, where that is parted by a lake)
    const [x, y] = l.points[l.points.length - 1];
    const k = Math.floor(y) * W + Math.floor(x);
    const to = (index.get(l.end) ?? []).find((t) => lines[t].cells.has(k));
    l.end = to === undefined ? 'water' : to;
  }
  // (a river whose way was told by hand has its name whatever Natural Earth's line covers of it)
  for (const [i, c] of courses.entries()) {
    if (!c.en) continue;
    const share = (l) => [...l.cells].filter((k) => laid[k] === i + 1).length;
    const l = lines.reduce((a, b) => (share(b) > share(a) ? b : a));
    if (share(l) > 20) l.name = { en: c.en, ru: c.ru };
  }
  // (a name is written once: on the longest stretch)
  const longest = new Map();
  for (const l of lines) if (l.name && (longest.get(l.name.en)?.cells.size ?? 0) < l.cells.size) longest.set(l.name.en, l);
  for (const l of lines) if (l.name && longest.get(l.name.en) !== l) delete l.name;
  // a delta's other arms: the drainage, which runs together and never parts, has but one
  for (const arm of R.arms ?? []) {
    const from = lines.findIndex((l) => l.name?.en === arm.of);
    const parts = named.filter((r) => (r.name_en || r.name).startsWith(arm.name)).flatMap((r) => r.parts);
    if (from < 0 || !parts.length) throw new Error(`no arm ${arm.name} of ${arm.of}`);
    let p = parts.flat().map((v) => toMap(...v));
    const trunk = lines[from].points;
    const gap = (v) => Math.min(...trunk.map((t) => Math.hypot(t[0] - v[0], t[1] - v[1])));
    if (gap(p[0]) > gap(p[p.length - 1])) p = p.reverse();
    // (the trunk may already run along it; only what parts from it)
    const off = p.filter((v) => gap(v) * CELL > 4).length / p.length;
    if (off < 0.5) {
      console.log(`  ${arm.name}: the ${arm.of} runs along it`);
      continue;
    }
    const start = trunk.reduce((a, t) => (Math.hypot(t[0] - p[0][0], t[1] - p[0][1]) < Math.hypot(a[0] - p[0][0], a[1] - p[0][1]) ? t : a));
    const way = [start];
    for (const v of p) {
      if (v[0] < 1 || v[1] < 1 || v[0] >= W - 1 || v[1] >= H - 1) break;
      const c = Math.floor(v[1]) * W + Math.floor(v[0]);
      way.push(v);
      if (water[c] === 1) break;
    }
    lines.push({ points: thin(way, 0.45).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), q: Math.round(lines[from].q * 0.45), end: 'water', name: { en: arm.en, ru: arm.ru } });
    console.log(`  ${arm.name}: laid, ${way.length} points`);
  }
  return lines.map(({ cells: _cells, ...l }) => l);
})();
console.log(`  rivers ${rivers.length}, ${rivers.reduce((a, r) => a + r.points.length, 0)} points; named: ${rivers.filter((r) => r.name).map((r) => `${r.name.en} ${r.q}`).join(', ')}`);

// ---------------------------------------------------------------- the summits

const peaks = await (async () => {
  const rows = JSON.parse(need('wd_world.json', 'Wikidata: mountains, volcanoes and summits over 700 m with a height, a place, names in English and Russian and six articles or more').toString()).results.bindings;
  const leave = new Set(LEAVE);
  const records = new Map();
  const plain = (name) => name.replace(/ \(.*\)$/, '').replace(/^./, (c) => c.toUpperCase());
  for (const r of rows) {
    const q = r.m.value.split('/').pop();
    // (those with a globe of their own named are on other planets)
    if (leave.has(q) || !r.c.value.startsWith('P')) continue;
    const [lon, lat] = r.c.value.match(/-?[\d.]+/g).map(Number);
    if (!records.has(q)) records.set(q, { q, name: NAMES[q] ?? { en: plain(r.en.value), ru: plain(r.ru.value) }, high: Math.round(Number(r.e.value)), at: [] });
    records.get(q).at.push([lon, lat]);
  }
  for (const e of EXTRA) records.set(e.q ?? e.en, { q: e.q ?? e.en, name: { en: e.en, ru: e.ru }, high: e.m, at: [[e.lon, e.lat]] });
  const onGround = ([lon, lat]) => {
    const [x, y] = toMap(lon, lat);
    return x >= 8 && y >= 8 && x < W - 8 && y < H - 8 && Math.abs((((lon - R.lon + 540) % 360) + 360) % 360 - 180) < 90;
  };
  const here = [...records.values()].map((r) => ({ ...r, at: r.at.filter(onGround) })).filter((r) => r.at.length);
  const must = new Set(
    R.must.map((m) => {
      const r = here.filter((v) => v.name.en === m[0] && Math.abs(v.high - m[1]) <= 12);
      if (r.length !== 1) throw new Error(`summit ${m[0]}, ${m[1]} m: ${JSON.stringify(here.filter((v) => v.name.en.includes(m[0])))}`);
      return r[0].q;
    }),
  );
  // the highest, none too near another: those the fine tiles bear out
  const ordered = here.sort((a, b) => Number(must.has(b.q)) - Number(must.has(a.q)) || b.high - a.high);
  const Z = 9;
  const STEP = 0.25;
  const found = [];
  const bad = [];
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * CELL;
  const fine = [];
  for (const r of ordered) {
    if (found.length >= R.summits) break;
    const gap = R.widthKm / (must.has(r.q) ? 250 : 35);
    if (found.some((o) => far(toMap(...r.at[0]), o.map) < gap)) continue;
    let best = null;
    for (const [lon, lat] of r.at) {
      await fetchTiles(Z, [[lon, lat]]);
      const at = (fine[0] ??= tiles(Z));
      const n = Math.round(1.2 / STEP);
      const spot = (i, j) => [lon + (i * STEP) / (111.2 * Math.cos(lat * RAD)), lat + (j * STEP) / 111.2];
      const height = (i, j) => at(...spot(i, j));
      const near = [];
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (Math.hypot(i, j) <= n) near.push({ i, j, h: height(i, j), d: Math.hypot(i, j) * STEP });
      // the highest ground there; but of two tops much alike (Elbrus has two) the nearer
      const highest = Math.max(...near.map((v) => v.h));
      const isTop = (v) => [-1, 0, 1].every((dj) => [-1, 0, 1].every((di) => height(v.i + di, v.j + dj) <= v.h));
      const top = near.filter((v) => v.h === highest || (v.h > highest - 60 && isTop(v))).sort((a, b) => a.d - b.d)[0];
      const off = top.h - r.high;
      // a summit: no ground about it stands higher. (A needle the tiles cut down further, if it stands at its very place: Ushba)
      const good = isTop(top) && off < 40 && off > -Math.max(top.d < 0.4 ? 400 : 260, 0.04 * r.high);
      const map = toMap(...spot(top.i, top.j));
      const p = { ...r, map, k: Math.floor(map[1]) * W + Math.floor(map[0]), off, km: top.d, good };
      if (!best || Number(p.good) - Number(best.good) > 0 || (p.good === best.good && Math.abs(p.off) < Math.abs(best.off))) best = p;
    }
    if (best.good && water[best.k] === 0 && found.every((o) => far(o.map, best.map) >= gap)) found.push(best);
    else bad.push(best);
  }
  const missing = bad.filter((p) => must.has(p.q));
  for (const q of must) if (!found.some((p) => p.q === q) && !missing.some((p) => p.q === q)) missing.push({ q });
  if (missing.length) throw new Error(`summits not where they should be: ${JSON.stringify(missing)}`);
  const sorted = found.sort((a, b) => b.high - a.high);
  console.log(`  summits ${sorted.length} (${bad.length} records the land does not bear out: ${bad.map((p) => `${p.name.en} ${p.off.toFixed(0)}`).join(', ')})`);
  for (const p of sorted) console.log(`    ${String(p.high).padStart(5)} m  tiles ${p.off > 0 ? '+' : ''}${p.off.toFixed(0)} m, ${p.km.toFixed(2)} km  ${p.name.en} / ${p.name.ru ?? '-'} ${p.q}`);
  // the ground raised to the summit's height, the slope about it with it
  for (const p of sorted) {
    const d = p.high - h[p.k];
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const k = p.k + dy * W + dx;
        if (k !== p.k && water[k] === 0) h[k] = Math.min(p.high - 8 * Math.hypot(dx, dy), h[k] + d * Math.exp(-(dx * dx + dy * dy) / 3));
      }
    h[p.k] = p.high;
  }
  return sorted.map((p) => ({ x: p.k % W, y: Math.floor(p.k / W), m: p.high, en: p.name.en, ru: p.name.ru ?? p.name.en }));
})();

// ---------------------------------------------------------------- the watered lands

// Land that rivers have been led over since the first cities: green, though no rain tells of it.
const green = GREEN.map((g) => g.about.map((p) => toMap(...p).map((v) => Math.round(v * 10) / 10))).filter((ring) => ring.some(([x, y]) => x > 0 && y > 0 && x < W && y < H));

// ---------------------------------------------------------------- the file

// Heights in steps: a metre on low ground and shoals, 3 m up the mountains, 10 m in the deep.
const step = (v) => (v > 300 ? 300 + Math.round((v - 300) / 3) : v < -60 ? -60 + Math.round((v + 60) / 10) : Math.round(v));
const q = Int16Array.from(h, step);
for (let k = 0; k < N; k++) {
  if (water[k] === 1 && q[k] >= 0) q[k] = -1;
  if (water[k] === 0 && q[k] < 1) q[k] = 1;
}
const low = Buffer.alloc(N);
const high = Buffer.alloc(N);
for (let k = 0; k < N; k++) {
  const x = k % W;
  const a = x ? q[k - 1] : k >= W ? q[k - W] : 0;
  const b = k >= W ? q[k - W] : a;
  const c = x && k >= W ? q[k - W - 1] : a;
  const guess = c >= Math.max(a, b) ? Math.min(a, b) : c <= Math.min(a, b) ? Math.max(a, b) : a + b - c;
  const d = q[k] - guess;
  const z = d < 0 ? -2 * d - 1 : 2 * d;
  low[k] = z & 255;
  high[k] = z >> 8;
}
const packed = deflateRawSync(Buffer.concat([low, high, Buffer.from(water)]), { level: 9 });
const head = Buffer.from(JSON.stringify({ version: 1, W, H, cellKm: CELL, lat: R.lat, packed: packed.length, lakes: lakes.map(({ name, level }) => ({ name, level })), climate, rivers, peaks, ...(green.length ? { green } : {}) }));
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length);
mkdirSync('public/real-world', { recursive: true });
writeFileSync(`public/real-world/${id}.bin`, Buffer.concat([size, head, packed]));
console.log(`  public/real-world/${id}.bin: ${((4 + head.length + packed.length) / 1e6).toFixed(2)} MB (header ${(head.length / 1e3).toFixed(0)} KB)`);
