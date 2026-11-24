// Build the library of the whole Earth the generator picks a map's land from:
// `node scripts/build-earth-library.mjs [--out public/relief/earth.bin] [--globe file.i16]` writes public/relief/earth.bin.
//
// The Earth between 72° N and 61.5° S, in cells of 4 km on the ground (rows of equal height; a
// row has as many cells as its parallel is long, so a cell is square everywhere), from open
// elevation tiles (Terrarium tiles on AWS Open Data: see public/relief/ATTRIBUTION.md). A cell is
// land if most of its ground is; its height then is the mean height of that land, m (1 and up);
// a cell of sea holds the mean depth of its sea (below zero). A cell of ground the generator is
// not to take land from (see UNUSABLE) holds 0.
//
// With this the generator finds, for the plan of a map (where land and sea lie, how high the
// land stands), whole pieces of the real Earth that fit it, and cuts the seams between them (see
// src/terrain/generators/earth/engine/earth.ts and pieces.ts). The land itself, at the map's own cells, is then read
// from the same open tiles at those very places.
//
// The file: a JSON header (its length first, 4 bytes), then the cells row by row, packed as said
// where they are packed, below.
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateRawSync } from 'node:zlib';

const CACHE = 'node_modules/.cache/relief-tiles';
/** The tiles' zoom: a pixel of 2.4 km at the equator, finer toward the poles. */
const Z = 6;
/** The rows of tiles that hold the Earth between 72.4° N and 61.6° S. */
const ROW0 = 13;
const ROW1 = 45;
/** A cell's side on the ground, km; the mean radius of the Earth, km. */
const CELL_KM = 4;
const EARTH_KM = 6371.0088;
const LAT_TOP = 72;
const LAT_BOTTOM = -61.5;
/**
 * The sea's depth is kept as a step count, 8 steps to the square root of a metre: to 2 m by a
 * shore 60 m deep, to 16 m in the deep. And far from any land (FAR cells and more) only to every
 * COARSE-th step: no map shows the deep's floor as it truly lies.
 */
const DEPTH_STEPS = 8;
const FAR = 40;
const COARSE = 64;

/**
 * Ground the generator takes no land from, [south, north, west, east] in degrees, and why:
 *  - land that lies under the sea's level away from the sea (a cell at or below zero is the
 *    sea's here: the shore of such a hollow would be drawn where no water stands);
 *  - the Great Lakes, whose floors the tiles hold and not their water;
 *  - Greenland, whose heights are the top of its ice.
 */
const UNUSABLE = [
  [36, 48.5, 45.5, 56], // the Caspian and the lowland north of it
  [28.4, 30.7, 25.4, 29.6], // the Qattara depression
  [-30, -27, 136, 139.2], // Lake Eyre
  [11, 15.2, 39.4, 42.2], // the Danakil
  [33, 35, 5, 10], // the chotts of the Sahara's north
  [30.4, 33.3, 35.1, 35.9], // the Dead Sea and the Jordan
  [32.4, 37, -117.6, -114.4], // Death Valley and the Salton Sea
  [42, 43.6, 88, 91], // the Turpan depression
  [41, 49.6, -92.6, -75.6], // the Great Lakes
  [59, 90, -74, -27], // Greenland
  [67.6, 90, -27, -10], // Greenland, north of Iceland
];

const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const OUT = opt('--out', 'public/relief/earth.bin');
/** (the tiles already joined into one field of whole metres, rows of 16384: built once, kept by whoever builds often) */
const GLOBE = opt('--globe', '');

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

async function tile(x, y) {
  const path = `${CACHE}/${Z}_${x}_${y}.png`;
  if (!existsSync(path)) {
    for (let tries = 0; ; tries++) {
      try {
        const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`);
        if (!res.ok) throw new Error(`tile ${Z}/${x}/${y}: ${res.status}`);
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

// ---- the tiles joined into one field: whole metres, row by row from the north
const COUNT = 1 << Z;
const WORLD = COUNT * 256;
const ROWS = (ROW1 - ROW0 + 1) * 256;
let globe;
if (GLOBE) {
  const b = readFileSync(GLOBE);
  if (b.length !== WORLD * ROWS * 2) throw new Error('the globe file is not of the tiles asked for');
  globe = new Int16Array(b.buffer, b.byteOffset, WORLD * ROWS);
} else {
  globe = new Int16Array(WORLD * ROWS);
  const need = [];
  for (let y = ROW0; y <= ROW1; y++) for (let x = 0; x < COUNT; x++) need.push([x, y]);
  for (let i = 0; i < need.length; i += 16) {
    await Promise.all(
      need.slice(i, i + 16).map(async ([x, y]) => {
        const t = await tile(x, y);
        for (let r = 0; r < 256; r++) {
          const o = ((y - ROW0) * 256 + r) * WORLD + x * 256;
          for (let c = 0; c < 256; c++) globe[o + c] = Math.max(-32000, Math.min(32000, Math.round(t[r * 256 + c])));
        }
      }),
    );
    if ((i / 16) % 20 === 0) console.log(`tiles: ${Math.min(i + 16, need.length)} of ${need.length}`);
  }
}

// ---- the cells
const dLat = (CELL_KM / EARTH_KM) * (180 / Math.PI);
const rows = Math.floor((LAT_TOP - LAT_BOTTOM) / dLat);
const count = new Int32Array(rows);
const start = new Int32Array(rows + 1);
for (let r = 0; r < rows; r++) {
  const lat = LAT_TOP - (r + 0.5) * dLat;
  count[r] = Math.max(8, Math.round((2 * Math.PI * EARTH_KM * Math.cos((lat * Math.PI) / 180)) / CELL_KM));
  start[r + 1] = start[r] + count[r];
}
const total = start[rows];
const cells = new Int16Array(total);
const mercatorY = (lat) => {
  const f = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(f) + 1 / Math.cos(f)) / Math.PI) / 2) * WORLD - ROW0 * 256 - 0.5;
};
let landCells = 0;
let unusable = 0;
for (let r = 0; r < rows; r++) {
  const lat = LAT_TOP - (r + 0.5) * dLat;
  const n = count[r];
  // (as many samples a side as cover every pixel of the cell's ground)
  const pixels = CELL_KM / ((156.54303 * Math.cos((lat * Math.PI) / 180)) / COUNT);
  const ss = Math.max(2, Math.ceil(1.5 * pixels));
  const ys = new Float64Array(ss);
  for (let b = 0; b < ss; b++) ys[b] = mercatorY(lat + (0.5 - (b + 0.5) / ss) * dLat);
  for (let c = 0; c < n; c++) {
    const lon = ((c + 0.5) / n) * 360 - 180;
    if (UNUSABLE.some(([s, nn, w, e]) => lat >= s && lat <= nn && lon >= w && lon <= e)) {
      unusable++;
      continue;
    }
    let land = 0;
    let sumLand = 0;
    let sumSea = 0;
    for (let b = 0; b < ss; b++) {
      const v = Math.max(0, Math.min(ROWS - 1.001, ys[b]));
      const j = Math.floor(v);
      const fy = v - j;
      for (let a = 0; a < ss; a++) {
        const u = ((c + (a + 0.5) / ss) / n) * WORLD - 0.5;
        const i = Math.floor(u);
        const fx = u - i;
        const ia = ((i % WORLD) + WORLD) % WORLD;
        const ib = (ia + 1) % WORLD;
        const h = (globe[j * WORLD + ia] * (1 - fx) + globe[j * WORLD + ib] * fx) * (1 - fy) + (globe[(j + 1) * WORLD + ia] * (1 - fx) + globe[(j + 1) * WORLD + ib] * fx) * fy;
        if (h > 0) {
          land++;
          sumLand += h;
        } else sumSea += h;
      }
    }
    const all = ss * ss;
    if (2 * land >= all) {
      cells[start[r] + c] = Math.max(1, Math.min(32000, Math.round(sumLand / land)));
      landCells++;
    } else cells[start[r] + c] = Math.min(-1, Math.round(sumSea / (all - land)));
  }
}

// ---- how far each cell of sea lies from land or from unusable ground, in cells (up to FAR)
const far = new Uint8Array(total).fill(255);
{
  let front = [];
  for (let k = 0; k < total; k++)
    if (cells[k] >= 0) {
      far[k] = 0;
      front.push(k);
    }
  const rowOf = new Int32Array(total);
  for (let r = 0; r < rows; r++) rowOf.fill(r, start[r], start[r + 1]);
  for (let d = 1; d <= FAR && front.length; d++) {
    const next = [];
    const reach = (q) => {
      if (far[q] > d) {
        far[q] = d;
        next.push(q);
      }
    };
    for (const k of front) {
      const r = rowOf[k];
      const c = k - start[r];
      const n = count[r];
      reach(start[r] + ((c + 1) % n));
      reach(start[r] + ((c + n - 1) % n));
      for (const rr of [r - 1, r + 1]) {
        if (rr < 0 || rr >= rows) continue;
        reach(start[rr] + Math.min(count[rr] - 1, Math.floor(((c + 0.5) / n) * count[rr])));
      }
    }
    front = next;
  }
}

// ---- packed. A cell of land: its height, m. A cell of sea: minus its depth's step count. Each
// cell as what it differs by from the cell before it in its row (the row's first: from zero),
// folded to a whole number from zero up (0, -1, 1, -2, ...); the low bytes of all cells, then the
// high bytes; deflated.
const low = new Uint8Array(total);
const high = new Uint8Array(total);
for (let r = 0; r < rows; r++) {
  let prev = 0;
  for (let k = start[r]; k < start[r + 1]; k++) {
    let v = cells[k];
    if (v < 0) {
      let steps = Math.max(1, Math.round(DEPTH_STEPS * Math.sqrt(-v)));
      if (far[k] >= FAR) steps = Math.max(COARSE, Math.round(steps / COARSE) * COARSE);
      v = -steps;
    }
    const d = v - prev;
    prev = v;
    const z = d >= 0 ? 2 * d : -2 * d - 1;
    low[k] = z & 255;
    high[k] = z >> 8;
  }
}
const packed = deflateRawSync(Buffer.concat([low, high]), { level: 9 });
const head = Buffer.from(JSON.stringify({ cellKm: CELL_KM, earthKm: EARTH_KM, latTop: LAT_TOP, rows, cells: total, depthSteps: DEPTH_STEPS, packed: packed.length }));
const len = Buffer.alloc(4);
len.writeUInt32LE(head.length);
writeFileSync(OUT, Buffer.concat([len, head, packed]));
console.log(`${OUT}: ${rows} rows, ${total} cells (${landCells} of land, ${unusable} unusable), ${(packed.length / 1e6).toFixed(2)} MB`);
