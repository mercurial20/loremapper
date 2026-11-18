// The same maps at the detail a user makes them at: 1024, 2048 and 4096 cells on the long side.
//
// A map is the same land whatever its detail: a map of 4096 cells, averaged down, is the map of
// 1024 cells. And the land is the Earth's kind of land: about half of it level, a quarter hills,
// a quarter mountains (Meybeck et al. 2001). This measures both, map by map, and says where they
// fail.
//
//   npm run detail -- --label now --details 1024,2048,4096 --only part500,world5000
//   npm run detail -- --label release --root <a source tree>
//
// Options: --seed 1   --details 1024,2048,4096   --only <ids>   --root <tree>   --strict (exit 1 on a failed check)
// Output: .stand/detail-<label>.json and a table on the console.
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(opt('root', path.join(here, '..')));
const label = opt('label', 'now');
const DETAILS = String(opt('details', '1024,2048,4096')).split(',').map(Number);
const seed = Number(opt('seed', 1));
const only = opt('only', '') ? String(opt('only', '')).split(',') : null;
const strict = args.includes('--strict');
const R_KM = 6371;

// id, km wide, km high (null: a planet), type, template, land asked, mountains
const MAPS = [
  ['coast100', 100, 100, 'continents', 'coast', 0.5, 0.4],
  ['part500', 500, 500, 'continents', 'part', 0.68, 0.4],
  ['inland500', 500, 500, 'continents', 'inland', 1, 0.4],
  ['isle300', 300, 300, 'continents', 'isle', 0.42, 0.4],
  ['part2000', 2000, 2000, 'continents', 'part', 0.68, 0.4],
  ['world5000', 5000, 5000, 'continents', 'none', 0.3, 0.75],
  ['world10000', 10000, 10000, 'continents', 'none', 0.3, 0.75],
  ['planet', null, null, 'continents', 'none', 0.29, 0.75],
];
const BASE = { realism: 'medium', ranges: 0.5, roughness: 0.35, warmth: 0, wetness: 0, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800, region: null, biomes: false, radiusKm: R_KM, rivers: 0 };
const even = (v) => Math.max(64, Math.round(v / 2) * 2);

function params([, wKm, hKm, type, template, land, mountains], cells) {
  const p = { ...BASE, type, template, landFraction: land, mountains, seed: 1000 + seed * 7919 };
  if (wKm === null) return { p: { ...p, W: cells, H: cells / 2 }, cellKm: (2 * Math.PI * R_KM) / cells, planet: true };
  const cellKm = Math.max(wKm, hKm) / cells;
  return { p: { ...p, W: even(wKm / cellKm), H: even(hKm / cellKm), flat: { spanLonDeg: wKm / ((Math.PI * R_KM) / 180), climateLatDeg: 45, climateSpanDeg: Math.min(60, Math.max(2, hKm / 111.2)), cellKm } }, cellKm, planet: false };
}

/** A map's land (lakes are water) averaged over blocks of `f` cells: the map at a coarser detail. */
function coarser(h, lake, W, H, f) {
  const w = Math.floor(W / f);
  const hh = Math.floor(H / f);
  const out = new Float32Array(w * hh);
  const land = new Float32Array(w * hh);
  for (let j = 0; j < hh; j++)
    for (let i = 0; i < w; i++) {
      let sum = 0;
      let n = 0;
      for (let b = 0; b < f; b++)
        for (let a = 0; a < f; a++) {
          const k = (j * f + b) * W + i * f + a;
          if (h[k] > 0 && !(lake && lake[k] > -20000)) {
            sum += h[k];
            n++;
          }
        }
      out[j * w + i] = n ? sum / n : 0;
      land[j * w + i] = n / (f * f);
    }
  return { h: out, land, w, hh };
}

/**
 * What a map's land is like. Slopes are measured over the same ground at every detail (`baseKm`:
 * two cells of the coarsest detail, 2 km at least), on the map averaged to cells of half that, so
 * the numbers of different details can be set side by side; `seen` is the slope between
 * neighbouring cells of the map itself (what its shading shows).
 */
function measure(r, cellKm, planet, baseKm) {
  const W = r.region.w;
  const H = r.region.h;
  const h = r.height;
  const lake = r.lake ?? null;
  const wet = (k) => h[k] <= 0 || (lake && lake[k] > -20000);
  let A = 0;
  let AL = 0;
  let sum = 0;
  let top = 0;
  let seen = 0;
  let seenN = 0;
  const marks = [500, 1000, 2000, 3000];
  const over = [0, 0, 0, 0];
  for (let j = 0; j < H; j++) {
    const a = planet ? Math.cos(((j + 0.5) / H - 0.5) * Math.PI) : 1;
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      A += a;
      if (wet(k)) continue;
      AL += a;
      sum += a * h[k];
      if (h[k] > top) top = h[k];
      marks.forEach((m, q) => {
        if (h[k] > m) over[q] += a;
      });
      if (i > 0 && i < W - 1 && j > 0 && j < H - 1 && (i + j) % 3 === 0 && !wet(k - 1) && !wet(k + 1) && !wet(k - W) && !wet(k + W)) {
        // (a planet's cells narrow toward the poles)
        const dx = cellKm * (planet ? Math.max(0.05, a) : 1);
        seen += a * Math.atan(Math.hypot((h[k + 1] - h[k - 1]) / (2 * dx), (h[k + W] - h[k - W]) / (2 * cellKm)) / 1000);
        seenN += a;
      }
    }
  }
  // relief classes, on the map at cells of half the base length
  const f = Math.max(1, Math.round(baseKm / 2 / cellKm));
  const c = coarser(h, lake, W, H, f);
  const ck = cellKm * f;
  let level = 0;
  let hills = 0;
  let mountains = 0;
  let n = 0;
  for (let j = 1; j < c.hh - 1; j++) {
    const a = planet ? Math.cos(((j + 0.5) / c.hh - 0.5) * Math.PI) : 1;
    const dx = ck * (planet ? Math.max(0.05, a) : 1);
    for (let i = 1; i < c.w - 1; i++) {
      const k = j * c.w + i;
      if (c.land[k] < 0.999 || c.land[k - 1] < 0.999 || c.land[k + 1] < 0.999 || c.land[k - c.w] < 0.999 || c.land[k + c.w] < 0.999) continue;
      // metres per km over the base length
      const s = Math.hypot((c.h[k + 1] - c.h[k - 1]) / (2 * dx), (c.h[k + c.w] - c.h[k - c.w]) / (2 * ck));
      n += a;
      if (s < 20) level += a;
      else if (s < 100) hills += a;
      else mountains += a;
    }
  }
  return { land: AL / A, mean: sum / Math.max(1e-9, AL), top, over: over.map((v) => v / Math.max(1e-9, AL)), seen: ((seen / Math.max(1e-9, seenN)) * 180) / Math.PI, level: level / Math.max(1e-9, n), hills: hills / Math.max(1e-9, n), mountains: mountains / Math.max(1e-9, n) };
}

/** How far a finer map, averaged down, is from the coarsest one: the mean difference of their land heights, m, and the share of cells that are land on one and sea on the other. */
function apart(coarse, fine, f) {
  const a = coarser(coarse.r.height, coarse.r.lake ?? null, coarse.r.region.w, coarse.r.region.h, 4);
  const b = coarser(fine.r.height, fine.r.lake ?? null, fine.r.region.w, fine.r.region.h, 4 * f);
  const n = Math.min(a.h.length, b.h.length);
  let diff = 0;
  let both = 0;
  let coast = 0;
  for (let k = 0; k < n; k++) {
    if (a.land[k] > 0.5 !== b.land[k] > 0.5) coast++;
    if (a.land[k] > 0.9 && b.land[k] > 0.9) {
      diff += Math.abs(a.h[k] - b.h[k]);
      both++;
    }
  }
  return { metres: diff / Math.max(1, both), coast: coast / n };
}

const server = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { generate } = await server.ssrLoadModule('/src/terrain/generator.ts');
const pc = (v) => String(Math.round(v * 100)).padStart(3) + ' %';
const rows = [];
const fails = [];
console.log(`detail ${label} (${root})`);
console.log('map          cells  land  level hills mount |  mean   top  >1000 >2000 | seen°  apart  sec');
for (const map of MAPS) {
  if (only && !only.includes(map[0])) continue;
  const lowest = params(map, DETAILS[0]);
  const baseKm = Math.max(2, 2 * lowest.cellKm);
  let first = null;
  for (const cells of DETAILS) {
    const { p, cellKm, planet } = params(map, cells);
    const t0 = Date.now();
    let row;
    try {
      const r = generate(p);
      const m = measure(r, cellKm, planet, baseKm);
      const sec = (Date.now() - t0) / 1000;
      const here = { r, m };
      const d = first ? apart(first, here, cells / DETAILS[0]) : null;
      if (!first) first = here;
      else here.r = null;
      row = { map: map[0], cells, baseKm, ...m, apart: d, sec };
      console.log(`${map[0].padEnd(12)} ${String(cells).padStart(5)} ${pc(m.land)} ${pc(m.level)} ${pc(m.hills)} ${pc(m.mountains)} | ${String(Math.round(m.mean)).padStart(5)} ${String(Math.round(m.top)).padStart(5)}  ${pc(m.over[1])} ${pc(m.over[2])} | ${m.seen.toFixed(1).padStart(5)}  ${d ? String(Math.round(d.metres)).padStart(4) + ' m' : '     -'} ${sec.toFixed(0).padStart(4)}`);
      // the land asked for
      if (Math.abs(m.land - map[5]) > 0.06) fails.push(`${map[0]} ${cells}: land ${pc(m.land)}, asked ${pc(map[5])}`);
      // the same land at every detail
      if (d && d.metres > 0.25 * Math.max(300, first.m.mean)) fails.push(`${map[0]} ${cells}: ${Math.round(d.metres)} m from the map of ${DETAILS[0]} cells (its mean height ${Math.round(first.m.mean)} m)`);
      if (first !== here && Math.abs(m.level - first.m.level) > 0.12) fails.push(`${map[0]} ${cells}: level land ${pc(m.level)}, at ${DETAILS[0]} cells ${pc(first.m.level)}`);
    } catch (e) {
      row = { map: map[0], cells, error: String(e?.message ?? e).slice(0, 160) };
      console.log(`${map[0].padEnd(12)} ${String(cells).padStart(5)} failed: ${row.error}`);
      fails.push(`${map[0]} ${cells}: ${row.error}`);
    }
    rows.push(row);
  }
}
await server.close();
const outDir = path.join(here, '..', '.stand');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `detail-${label}.json`), JSON.stringify({ label, root, seed, details: DETAILS, rows, fails }, null, 1));
console.log(fails.length ? `\n${fails.length} failed:\n  ` + fails.join('\n  ') : '\nall checks passed');
if (strict && fails.length) process.exit(1);
