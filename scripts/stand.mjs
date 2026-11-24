// The generator's stand: every preset at every map size, as pictures and numbers.
//
//   npm run stand                                  → .stand/latest/index.html
//   npm run stand -- --label main                  → .stand/main/
//   npm run stand -- --label new --against main    → each map beside the one from .stand/main/
//
// Options: --seeds 1,2,3   --cells 224 (cells on a map's long side)   --only small,large,planet
//          --preset isle   --root <dir> (another source tree to run)   --strict (exit 1 on a failed check)
//          --close 768 (cells of the maps the close-ups are cut from; 0: no close-ups)
//
// It runs the generator itself (src/terrain/generators/earth/engine/generator.ts) through Vite, with no browser. The presets
// below repeat those of the Generate dialog (src/ui/dialogs/GenerateDialog.tsx): keep them alike.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createServer } from 'vite';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i < 0 ? fallback : (args[i + 1] ?? fallback);
};
const root = path.resolve(opt('root', repo));
const label = opt('label', 'latest');
const against = opt('against', null);
const seeds = String(opt('seeds', '1')).split(',').map(Number);
const CELLS = Number(opt('cells', 224));
const only = opt('only', null)?.split(',');
const onlyPreset = opt('preset', null)?.split(',');
const strict = args.includes('--strict');
const CLOSE = Number(opt('close', 768));
const outDir = path.join(repo, '.stand', label);

/** How far a map's land share may lie from what its preset asks. */
const LAND_TOLERANCE = 0.06;
/** A preset whose land must lie whole inside the map: the most of the map's edge that may be land. */
const EDGE_TOLERANCE = 0.03;

// [id, type, template, land share (null: not checked), its land lies whole inside the map]
const SMALL = [
  ['part', 'continents', 'part', 0.68],
  ['coast', 'continents', 'coast', 0.5],
  ['peninsula', 'continents', 'peninsula', 0.3],
  ['inland', 'continents', 'inland', 1],
  ['isle', 'continents', 'isle', 0.3, true],
  ['smallMainland', 'continents', 'mainland', 0.35, true],
  ['smallArch', 'archipelago', 'none', 0.16],
  ['smallSea', 'continents', 'innerSea', 0.6],
  // (a crater is flooded by the sea: how much of the map it takes depends on the map)
  ['crater', 'continents', 'crater', null],
];
const LARGE = [
  ['continents', 'continents', 'none', 0.3],
  ['pangaea', 'pangaea', 'none', 0.3],
  ['innerSea', 'continents', 'innerSea', 0.3],
  ['shattered', 'continents', 'shattered', 0.3],
  ['mainland', 'continents', 'mainland', 0.3, true],
  ['archWorld', 'archipelago', 'none', 0.08],
];
const PLANET = [...LARGE.map((p) => [p[0], p[1], p[2], p[0] === 'archWorld' ? 0.08 : 0.29]), ['twoWorlds', 'continents', 'twoWorlds', 0.29], ['polar', 'continents', 'polar', 0.29]];
// sizes in km, width × height (null: a whole planet)
const SETS = {
  small: { presets: SMALL, mountains: 0.4, sizes: [[100, 100], [300, 300], [500, 500], [1000, 1000], [2500, 2500], [2000, 800], [800, 2000]] },
  large: { presets: LARGE, mountains: 0.75, sizes: [[3000, 3000], [5000, 5000], [10000, 10000], [9000, 3000], [3000, 9000], [20000, 10000]] },
  planet: { presets: PLANET, mountains: 0.75, sizes: [null] },
};
// Mountains close up: a map made much finer than the others, and the part of it with the most
// mountains shown cell for cell. A whole map as small as the others shows where the ranges stand;
// only this shows how they are carved. [set, preset, width km, height km]
const CLOSEUPS = [
  ['small', 'part', 1000, 1000],
  ['small', 'inland', 500, 500],
  ['small', 'isle', 500, 500],
  ['large', 'continents', 5000, 5000],
];
/** The side of a close-up, cells. */
const CROP = 384;
const R_KM = 6371;
// (the dialog's own values at first: hills in the middle, as on Earth)
const BASE = { realism: 'medium', ranges: 0.5, roughness: 0.35, warmth: 0, wetness: 0, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800, region: null, biomes: false, radiusKm: R_KM, rivers: 0 };

/** The grid of a flat map of this size, and how the generator is told of it (as the editor does for a preview). */
// (a flat map as the app makes it: at its true size, with the prevailing wind the dialog gives at 45°)
function flatGrid(wKm, hKm, cells = CELLS) {
  const cellKm = Math.max(wKm, hKm) / cells;
  const even = (v) => Math.max(64, Math.round(v / 2) * 2);
  return { W: even(wKm / cellKm), H: even(hKm / cellKm), flat: { spanLonDeg: wKm / ((Math.PI * R_KM) / 180), climateLatDeg: 45, climateSpanDeg: Math.min(60, Math.max(2, hKm / 111.2)), cellKm }, wind: { fromDeg: 270, strength: 0.5, humidity: 0, temp: 0 } };
}

// ---- pictures

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}
function png(rgb, w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let j = 0; j < h; j++) Buffer.from(rgb.buffer, j * w * 3, w * 3).copy(raw, j * (w * 3 + 1) + 1);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// heights above the sea, metres → colour
const RAMP = [[0, [118, 160, 110]], [300, [170, 190, 125]], [900, [214, 200, 140]], [1800, [190, 150, 105]], [3200, [150, 120, 100]], [4800, [235, 235, 238]], [9000, [255, 255, 255]]];
function tint(v) {
  for (let i = 1; i < RAMP.length; i++)
    if (v <= RAMP[i][0]) {
      const t = Math.max(0, (v - RAMP[i - 1][0]) / (RAMP[i][0] - RAMP[i - 1][0]));
      return RAMP[i - 1][1].map((a, c) => a + (RAMP[i][1][c] - a) * t);
    }
  return [255, 255, 255];
}
/**
 * A map as a shaded picture: the land by height, lit from the north-west; the sea by depth.
 * `crop`: only this part of it (x, y, side); `steep`: how much the slopes are exaggerated.
 */
function picture(h, W, H, cellKm, wrap, crop = null, steep = 6) {
  const pw = crop ? crop.side : W;
  const ph = crop ? crop.side : H;
  const rgb = new Uint8Array(pw * ph * 3);
  const z = steep / (cellKm * 1000);
  const col = (i) => (wrap ? (i + W) % W : Math.min(W - 1, Math.max(0, i)));
  for (let y = 0; y < ph; y++)
    for (let x = 0; x < pw; x++) {
      const i = crop ? crop.x + x : x;
      const j = crop ? crop.y + y : y;
      const v = h[j * W + i];
      let c;
      if (v <= 0) {
        const t = Math.min(1, -v / 6000);
        c = [150 - 110 * t, 190 - 110 * t, 215 - 85 * t];
      } else {
        const gx = ((h[j * W + col(i + 1)] - h[j * W + col(i - 1)]) / 2) * z;
        const gy = ((h[Math.min(H - 1, j + 1) * W + i] - h[Math.max(0, j - 1) * W + i]) / 2) * z;
        const shade = Math.max(0.25, Math.min(1.35, 0.55 + (0.9 * (gx * 0.6 + gy * 0.6 + 0.53)) / Math.hypot(gx, gy, 1)));
        c = tint(v).map((x) => x * shade);
      }
      const k = (y * pw + x) * 3;
      rgb[k] = Math.min(255, c[0]);
      rgb[k + 1] = Math.min(255, c[1]);
      rgb[k + 2] = Math.min(255, c[2]);
    }
  return png(rgb, pw, ph);
}

/** The square of a map with the most mountains in it (their relief where the generator gives it apart, else the high ground). */
function mountainCrop(r) {
  const { w, h } = r.region;
  const side = Math.min(CROP, w, h);
  let best = -1;
  let at = { x: 0, y: 0, side };
  for (let y = 0; y + side <= h; y += 32)
    for (let x = 0; x + side <= w; x += 32) {
      let sum = 0;
      for (let j = y; j < y + side; j += 6) for (let i = x; i < x + side; i += 6) sum += r.relief ? r.relief[j * w + i] : Math.max(0, r.height[j * w + i]);
      if (sum > best) {
        best = sum;
        at = { x, y, side };
      }
    }
  return at;
}

// ---- numbers

/** What is measured of a map. `wrap`: a planet (its cells' areas shrink towards the poles). */
function measure(h, W, H, wrap) {
  let land = 0;
  let all = 0;
  let top = -Infinity;
  let bad = 0;
  const isLand = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) {
    const area = wrap ? Math.cos(((j + 0.5) / H - 0.5) * Math.PI) : 1;
    for (let i = 0; i < W; i++) {
      const v = h[j * W + i];
      if (!Number.isFinite(v)) bad++;
      if (v > top) top = v;
      all += area;
      if (v > 0) {
        land += area;
        isLand[j * W + i] = 1;
      }
    }
  }
  // how much of the map's edge is land (a flat map's)
  let edge = 0;
  let edgeAll = 0;
  if (!wrap)
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++)
        if (i === 0 || j === 0 || i === W - 1 || j === H - 1) {
          edgeAll++;
          edge += isLand[j * W + i];
        }
  // lands apart from each other (of three cells and more), and the largest one's share of the land
  const seen = new Uint8Array(W * H);
  const stack = new Int32Array(W * H);
  let lands = 0;
  let largest = 0;
  let cells = 0;
  for (let s = 0; s < W * H; s++) {
    if (!isLand[s] || seen[s]) continue;
    let n = 0;
    let sp = 0;
    stack[sp++] = s;
    seen[s] = 1;
    while (sp) {
      const k = stack[--sp];
      n++;
      const i = k % W;
      const j = (k - i) / W;
      const near = [j > 0 ? k - W : -1, j < H - 1 ? k + W : -1, i > 0 ? k - 1 : wrap ? k + W - 1 : -1, i < W - 1 ? k + 1 : wrap ? k - W + 1 : -1];
      for (const m of near)
        if (m >= 0 && isLand[m] && !seen[m]) {
          seen[m] = 1;
          stack[sp++] = m;
        }
    }
    cells += n;
    if (n >= 3) lands++;
    if (n > largest) largest = n;
  }
  return { land: land / all, top: Math.round(top), bad, edge: edgeAll ? edge / edgeAll : null, lands, largest: cells ? largest / cells : 0 };
}

/** The checks a map fails, in words. */
function failures(m, wantLand, whole) {
  const out = [];
  if (m.error) return [m.error];
  if (m.bad) out.push(`${m.bad} cells are not numbers`);
  if (wantLand !== null && Math.abs(m.land - wantLand) > LAND_TOLERANCE) out.push(`land ${pc(m.land)}, asked ${pc(wantLand)}`);
  if (whole && m.edge !== null && m.edge > EDGE_TOLERANCE) out.push(`the land is cut by the map's edge (${pc(m.edge)} of it)`);
  return out;
}
const pc = (v) => Math.round(v * 100) + ' %';

// ---- the run

/** A map's heights with its lakes as shallow water (the generator gives a lake's bed and, apart, its level). */
const wet = (r) => (r.lake ? Float32Array.from(r.height, (v, k) => (r.lake[k] > -20000 ? Math.min(-1, v - r.lake[k]) : v)) : r.height);

function git(cmd) {
  try {
    return execSync('git ' + cmd, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}
const source = git('rev-parse --show-toplevel') ? `${git('rev-parse --abbrev-ref HEAD')} ${git('rev-parse --short HEAD')}${git('status --porcelain') ? ' + uncommitted changes' : ''}` : root;

const server = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { generate } = await server.ssrLoadModule('/src/terrain/generators/earth/engine/generator.ts');
const { GENERATOR_VERSION } = await server.ssrLoadModule('/src/terrain/generators/earth/engine/params.ts');
// (the library of real land, as the app's worker loads it, for a tree whose generator uses it)
if (!args.includes('--no-library')) {
  const file = path.join(root, 'public', 'relief', 'land.bin');
  if (fs.existsSync(path.join(root, 'src', 'terrain', 'gen', 'realLand.ts')) && fs.existsSync(file)) {
    const land = await server.ssrLoadModule('/src/terrain/generators/earth/engine/realLand.ts');
    const b = fs.readFileSync(file);
    land.setLandLibrary(await land.parseLandLibrary(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const results = [];
const started = Date.now();
for (const [setName, set] of Object.entries(SETS)) {
  if (only && !only.includes(setName)) continue;
  for (const [id, type, template, wantLand, whole] of set.presets) {
    if (onlyPreset && !onlyPreset.includes(id)) continue;
    // (a seed's maps one after another: they share its planet, which the generator keeps)
    for (const seed of seeds)
      for (const size of set.sizes) {
        const grid = size ? flatGrid(size[0], size[1]) : { W: CELLS * 2, H: CELLS };
        const sizeName = size ? `${size[0]}x${size[1]}` : 'planet';
        const file = `${setName}-${id}-${sizeName}-s${seed}.png`;
        const t0 = Date.now();
        let m;
        try {
          const r = generate({ ...BASE, ...grid, type, template, landFraction: wantLand ?? 1, mountains: set.mountains, seed: 1000 + seed * 7919 });
          const cellKm = grid.flat?.cellKm ?? (2 * Math.PI * R_KM) / grid.W;
          // (a lake is water: drawn as water and counted with the sea, not the land)
          const seen = wet(r);
          fs.writeFileSync(path.join(outDir, file), picture(seen, r.region.w, r.region.h, cellKm, !size));
          m = measure(seen, r.region.w, r.region.h, !size);
        } catch (e) {
          m = { error: 'failed: ' + String(e?.message ?? e).slice(0, 120) };
        }
        m.seconds = (Date.now() - t0) / 1000;
        const fails = failures(m, wantLand, whole);
        results.push({ set: setName, preset: id, size: sizeName, seed, file: m.error ? null : file, wantLand, ...m, fails });
        process.stdout.write(fails.length ? 'x' : '.');
      }
  }
}
// ---- mountains close up
const closeups = [];
if (CLOSE > 0)
  for (const [setName, id, wKm, hKm] of CLOSEUPS) {
    if ((only && !only.includes(setName)) || (onlyPreset && !onlyPreset.includes(id))) continue;
    const set = SETS[setName];
    const [, type, template, wantLand] = set.presets.find((p) => p[0] === id);
    for (const seed of seeds) {
      const grid = flatGrid(wKm, hKm, CLOSE);
      const file = `close-${id}-${wKm}x${hKm}-s${seed}.png`;
      const t0 = Date.now();
      const c = { preset: id, size: `${wKm}x${hKm}`, seed, file: null, cellKm: grid.flat.cellKm };
      try {
        const r = generate({ ...BASE, ...grid, type, template, landFraction: wantLand ?? 1, mountains: set.mountains, seed: 1000 + seed * 7919 });
        const crop = mountainCrop(r);
        fs.writeFileSync(path.join(outDir, file), picture(wet(r), r.region.w, r.region.h, grid.flat.cellKm, false, crop, 2.2));
        let top = 0;
        for (let j = crop.y; j < crop.y + crop.side; j++) for (let i = crop.x; i < crop.x + crop.side; i++) top = Math.max(top, r.height[j * r.region.w + i]);
        Object.assign(c, { file, top: Math.round(top), sideKm: Math.round(crop.side * grid.flat.cellKm), ranges: r.ranges?.length ?? 0 });
      } catch (e) {
        c.error = 'failed: ' + String(e?.message ?? e).slice(0, 120);
      }
      c.seconds = (Date.now() - t0) / 1000;
      closeups.push(c);
      process.stdout.write('^');
    }
  }
await server.close();
const failed = results.filter((r) => r.fails.length);
const seconds = Math.round((Date.now() - started) / 1000);
const summary = { label, source, generator: GENERATOR_VERSION, cells: CELLS, seeds, maps: results.length, failed: failed.length, seconds, results, closeups };
fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(summary, null, 1));

// ---- the report

let before = null;
if (against) {
  const file = path.join(repo, '.stand', against, 'metrics.json');
  if (fs.existsSync(file)) before = JSON.parse(fs.readFileSync(file, 'utf8'));
  else console.log(`\n(no run named "${against}" to compare with: ${file})`);
}
const keyOf = (r) => `${r.set}/${r.preset}/${r.size}/${r.seed}`;
const beforeBy = new Map((before?.results ?? []).map((r) => [keyOf(r), r]));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const numbers = (r) => (r.error ? esc(r.error) : `land ${pc(r.land)}${r.wantLand === null ? '' : ' of ' + pc(r.wantLand)} · top ${r.top} m · ${r.lands} land${r.lands === 1 ? '' : 's'}${r.edge === null ? '' : ' · edge ' + pc(r.edge)} · ${r.seconds.toFixed(1)} s`);
const shot = (r, dir, name) => `<figure>${r.file ? `<img loading="lazy" src="${dir}${esc(r.file)}" alt="">` : '<div class="none">no map</div>'}<figcaption>${name ? `<b>${esc(name)}</b> ` : ''}${numbers(r)}</figcaption>${r.fails.map((f) => `<p class="fail">${esc(f)}</p>`).join('')}</figure>`;
let body = '';
for (const [setName, set] of Object.entries(SETS)) {
  const rows = results.filter((r) => r.set === setName);
  if (!rows.length) continue;
  const sizes = [...new Set(rows.map((r) => r.size))];
  body += `<h2>${setName === 'small' ? 'Regions (small flat maps)' : setName === 'large' ? 'Great flat maps' : 'Planets'}</h2><table><thead><tr><th></th>${sizes.map((s) => `<th>${s === 'planet' ? 'planet' : esc(s.replace('x', ' × ')) + ' km'}</th>`).join('')}</tr></thead><tbody>`;
  for (const [id] of set.presets) {
    const mine = rows.filter((r) => r.preset === id);
    if (!mine.length) continue;
    body += `<tr><th>${esc(id)}</th>`;
    for (const s of sizes) {
      body += '<td>';
      for (const r of mine.filter((x) => x.size === s)) {
        const old = beforeBy.get(keyOf(r));
        body += `<div class="pair${r.fails.length ? ' bad' : ''}">${old ? shot(old, `../${encodeURIComponent(against)}/`, against) : ''}${shot(r, '', old ? label : seeds.length > 1 ? 'seed ' + r.seed : '')}</div>`;
      }
      body += '</td>';
    }
    body += '</tr>';
  }
  body += '</tbody></table>';
}
if (closeups.length) {
  const closeKey = (c) => `${c.preset}/${c.size}/${c.seed}`;
  const closeBefore = new Map((before?.closeups ?? []).map((c) => [closeKey(c), c]));
  const closeShot = (c, dir, name) =>
    `<figure class="close">${c.file ? `<img loading="lazy" src="${dir}${esc(c.file)}" alt="">` : '<div class="none">no map</div>'}<figcaption>${name ? `<b>${esc(name)}</b> ` : ''}${c.error ? esc(c.error) : `${c.sideKm} km across · a cell ${c.cellKm < 1 ? Math.round(c.cellKm * 1000) + ' m' : c.cellKm.toFixed(1) + ' km'} · top ${c.top} m · ${c.ranges} range${c.ranges === 1 ? '' : 's'} on the map · ${c.seconds.toFixed(1)} s`}</figcaption></figure>`;
  body += `<h2>Mountains close up</h2><p class="meta">The part of a map with the most mountains, cell for cell, from a map of ${CLOSE} cells.</p><table><tbody>`;
  for (const c of closeups) {
    const old = closeBefore.get(closeKey(c));
    body += `<tr><th>${esc(c.preset)}<br>${esc(c.size.replace('x', ' × '))} km${seeds.length > 1 ? '<br>seed ' + c.seed : ''}</th><td><div class="pair">${old ? closeShot(old, `../${encodeURIComponent(against)}/`, against) : ''}${closeShot(c, '', old ? label : '')}</div></td></tr>`;
  }
  body += '</tbody></table>';
}
const html = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Generator stand: ${esc(label)}</title>
<style>
  :root { color-scheme: light dark; --ink: #1d1d1f; --soft: #6b6b70; --paper: #fafaf7; --line: #d8d8d2; --bad: #c0281c; --badbg: #fde9e6; }
  @media (prefers-color-scheme: dark) { :root { --ink: #ececec; --soft: #a0a0a6; --paper: #17181a; --line: #34363a; --bad: #ff8a7a; --badbg: #3a1d1a; } }
  body { margin: 0; padding: 24px; background: var(--paper); color: var(--ink); font: 13px/1.4 system-ui, sans-serif; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 16px; margin: 32px 0 8px; }
  .meta { color: var(--soft); margin: 0 0 4px; }
  .verdict { font-weight: 600; }
  .verdict.bad { color: var(--bad); }
  table { border-collapse: collapse; }
  th, td { border: 1px solid var(--line); padding: 6px; vertical-align: top; text-align: left; }
  thead th { position: sticky; top: 0; background: var(--paper); }
  tbody th { white-space: nowrap; }
  .pair { display: flex; gap: 6px; padding: 3px; border-radius: 4px; }
  .pair + .pair { margin-top: 6px; }
  .pair.bad { background: var(--badbg); }
  figure { margin: 0; width: ${CELLS}px; }
  img { display: block; max-width: ${CELLS}px; max-height: ${CELLS}px; margin: 0 auto; image-rendering: pixelated; }
  figure.close { width: ${CROP}px; }
  figure.close img { max-width: ${CROP}px; max-height: ${CROP}px; }
  .none { height: 60px; display: grid; place-items: center; color: var(--soft); }
  figcaption { color: var(--soft); font-size: 11px; margin-top: 3px; }
  .fail { color: var(--bad); font-size: 11px; font-weight: 600; margin: 2px 0 0; }
</style>
<h1>Generator stand: ${esc(label)}${before ? ' against ' + esc(against) : ''}</h1>
<p class="meta">Source: ${esc(source)} · generator version ${GENERATOR_VERSION} · ${results.length} maps of ${CELLS} cells, seed${seeds.length > 1 ? 's' : ''} ${seeds.join(', ')} · ${seconds} s · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC</p>
${before ? `<p class="meta">Left in each pair: ${esc(against)} (${esc(before.source)}), ${before.failed} of ${before.maps} failed. Right: ${esc(label)}.</p>` : ''}
<p class="verdict${failed.length ? ' bad' : ''}">${failed.length ? `${failed.length} of ${results.length} maps fail a check` : `All ${results.length} maps pass the checks`}</p>
<p class="meta">Checks: the land share within ${pc(LAND_TOLERANCE)} of what the preset asks; an island's land not cut by the map's edge (at most ${pc(EDGE_TOLERANCE)} of the edge is land); every height a number.</p>
${body}
</html>
`;
fs.writeFileSync(path.join(outDir, 'index.html'), html);

console.log(`\n${results.length} maps in ${seconds} s, ${failed.length} failed a check${before ? ` (${against}: ${before.failed} of ${before.maps})` : ''}`);
for (const r of failed) console.log(`  ${r.set} / ${r.preset} / ${r.size} / seed ${r.seed}: ${r.fails.join('; ')}`);
console.log(`Report: ${path.join(outDir, 'index.html')}`);
if (strict && failed.length) process.exit(1);
