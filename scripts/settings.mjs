// Every setting of the generator's dialog does what its label says, on maps made as a user makes
// them: a region, a great flat map and a planet at the app's standard detail, each setting moved
// across its range while the others stand at the dialog's defaults; and the preview the dialog
// shows (512 cells, the quickest realism) is the map that is then made.
//
//   npm run settings -- --label now --only part500 --cells 2048
//
// Options: --seed 1   --cells 2048 (a flat map's long side; a planet is twice as wide)   --only <ids>
//          --root <tree>   --strict (exit 1 on a failed check)
// Output: .stand/settings-<label>.json and a table on the console.
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coarser, measure } from './lib/measure.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(opt('root', path.join(here, '..')));
const label = opt('label', 'now');
const CELLS = Number(opt('cells', 2048));
const seed = Number(opt('seed', 1));
const only = opt('only', '') ? String(opt('only', '')).split(',') : null;
const strict = args.includes('--strict');
const R_KM = 6371;
// (the dialog's "Hills" slider to the generator's roughness, as GenerateDialog.tsx does)
const rough = (hills) => (hills < 0.5 ? hills * 0.7 : 0.35 + (hills - 0.5) * 1.3);

// id, km (null: a planet), type, template, the dialog's default land and mountains
const MAPS = [
  ['part500', 500, 'continents', 'part', 0.68, 0.4],
  ['world5000', 5000, 'continents', 'none', 0.3, 0.75],
  ['planet', null, 'continents', 'none', 0.29, 0.75],
];
const BASE = { realism: 'medium', ranges: 0.5, roughness: rough(0.5), warmth: 0, wetness: 0, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800, region: null, biomes: false, radiusKm: R_KM, rivers: 0 };

// (the prevailing wind the dialog gives a flat map at 45°: the westerlies, of middling strength)
const WIND = { fromDeg: 270, strength: 0.5, humidity: 0, temp: 0 };
function params([, km, type, template, land, mountains], cells, more = {}) {
  const p = { ...BASE, type, template, landFraction: land, mountains, seed: 1000 + seed * 7919, ...more };
  if (km === null) return { p: { ...p, W: cells * 2, H: cells }, cellKm: (Math.PI * R_KM) / cells, planet: true };
  const cellKm = km / cells;
  return { p: { ...p, W: cells, H: cells, flat: { spanLonDeg: km / ((Math.PI * R_KM) / 180), climateLatDeg: 45, climateSpanDeg: Math.min(60, Math.max(2, km / 111.2)), cellKm }, wind: WIND }, cellKm, planet: false };
}

/** The shares of the land's biomes (grass, forest, farm, desert, swamp, snow, rock, steppe). */
function biomes(r) {
  const sum = new Float64Array(8);
  let all = 0;
  for (let k = 0; k < r.biome.length; k += 8) {
    let any = 0;
    for (let c = 0; c < 8; c++) any += r.biome[k + c];
    if (!any) continue;
    for (let c = 0; c < 8; c++) sum[c] += r.biome[k + c] / any;
    all++;
  }
  return [...sum].map((v) => v / Math.max(1, all));
}

const server = await createServer({ root, configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { generate } = await server.ssrLoadModule('/src/terrain/generators/earth/engine/generator.ts');
// (the library of real land, as the app's worker loads it, for a tree whose generator uses it)
{
  const file = path.join(root, 'public', 'relief', 'land.bin');
  if (fs.existsSync(path.join(root, 'src', 'terrain', 'gen', 'realLand.ts')) && fs.existsSync(file)) {
    const land = await server.ssrLoadModule('/src/terrain/generators/earth/engine/realLand.ts');
    const b = fs.readFileSync(file);
    land.setLandLibrary(await land.parseLandLibrary(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
  }
}
const pc = (v) => String(Math.round(v * 100)).padStart(3) + ' %';
const rows = [];
const fails = [];
const say = (map, what, m, extra = '') => console.log(`${map.padEnd(10)} ${what.padEnd(22)} land ${pc(m.land)}  level ${pc(m.level)} hills ${pc(m.hills)} mount ${pc(m.mountains)} | mean ${String(Math.round(m.mean)).padStart(5)} top ${String(Math.round(m.top)).padStart(5)} ${extra}`);
console.log(`settings ${label} (${root}), ${CELLS} cells`);
for (const map of MAPS) {
  if (only && !only.includes(map[0])) continue;
  const id = map[0];
  const make = (more, cells = CELLS) => {
    const { p, cellKm, planet } = params(map, cells, more);
    const t0 = Date.now();
    const r = generate(p);
    return { r, cellKm, planet, sec: (Date.now() - t0) / 1000, m: measure(r, cellKm, planet, Math.max(2, 2 * cellKm)) };
  };
  const row = (what, x, extra = {}) => rows.push({ map: id, setting: what, ...x.m, sec: x.sec, ...extra });
  const promised = (v) => 0.95 * v * 10000;

  // ---- the dialog's defaults, and the preview that stands for them
  const std = make({});
  say(id, 'defaults', std.m, `${std.sec.toFixed(0)} s`);
  row('defaults', std);
  if (Math.abs(std.m.land - map[4]) > 0.04) fails.push(`${id}: land ${pc(std.m.land)}, asked ${pc(map[4])}`);
  {
    // (the preview: 512 cells wide, the quickest realism; set against the map averaged to its cells)
    const pw = map[1] === null ? 256 : 512;
    const { p } = params(map, pw, { realism: 'easy' });
    const pre = generate(p);
    const f = CELLS / pw;
    const a = coarser(pre.height, pre.lake ?? null, pre.region.w, pre.region.h, 1);
    const b = coarser(std.r.height, std.r.lake ?? null, std.r.region.w, std.r.region.h, f);
    let coast = 0;
    let diff = 0;
    let both = 0;
    const n = Math.min(a.h.length, b.h.length);
    for (let k = 0; k < n; k++) {
      if (a.land[k] > 0.5 !== b.land[k] > 0.5) coast++;
      if (a.land[k] > 0.9 && b.land[k] > 0.9) {
        diff += Math.abs(a.h[k] - b.h[k]);
        both++;
      }
    }
    const apart = { coast: coast / n, metres: diff / Math.max(1, both) };
    console.log(`${id.padEnd(10)} ${'preview'.padEnd(22)} coast differs on ${pc(apart.coast)} of the map, heights by ${Math.round(apart.metres)} m`);
    rows.push({ map: id, setting: 'preview', ...apart });
    if (apart.coast > 0.05) fails.push(`${id}: the preview's coast differs from the map's on ${pc(apart.coast)} of the map`);
    if (apart.metres > 0.35 * Math.max(300, std.m.mean)) fails.push(`${id}: the preview's heights differ from the map's by ${Math.round(apart.metres)} m`);
  }

  // ---- mountain height: "up to …" (the height of young mountains: old ones are lower, see the age below)
  let last = null;
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    const x = make({ mountains: v, mountainAge: -1 });
    say(id, `mountains ${v}`, x.m, `promised up to ${Math.round(promised(v))} m`);
    row(`mountains ${v}`, x, { promised: promised(v) });
    if (x.m.top > promised(v) * 1.08 + 600) fails.push(`${id} mountains ${v}: top ${Math.round(x.m.top)} m, promised up to ${Math.round(promised(v))} m`);
    if (v >= 0.25 && x.m.top < 0.6 * promised(v)) fails.push(`${id} mountains ${v}: top ${Math.round(x.m.top)} m, far below the ${Math.round(promised(v))} m promised`);
    if (last && x.m.top < last.m.top * 0.98) fails.push(`${id} mountains ${v}: lower peaks than at the setting below`);
    last = x;
  }

  // ---- mountain age: young … ancient (the older, the lower the peaks and the less of the land is mountains)
  last = null;
  for (const v of [-1, 0, 1]) {
    const x = make({ mountainAge: v });
    say(id, `age ${v}`, x.m);
    row(`age ${v}`, x);
    // (the pieces of real land a place is given change with its age, and a peak with them: by a tenth at the most)
    if (last && x.m.top > last.m.top * 1.1) fails.push(`${id} age ${v}: higher peaks than at the younger setting`);
    last = x;
  }
  if (last) {
    const young = make({ mountainAge: -1 });
    if (last.m.top > 0.8 * young.m.top) fails.push(`${id}: ancient mountains nearly as high as young ones (${Math.round(last.m.top)} m of ${Math.round(young.m.top)} m)`);
  }

  // ---- mountain ranges: none … most
  last = null;
  for (const v of [0, 0.5, 1]) {
    const x = make({ ranges: v });
    say(id, `ranges ${v}`, x.m);
    row(`ranges ${v}`, x);
    if (last && x.m.over[1] < last.m.over[1] - 0.01) fails.push(`${id} ranges ${v}: less high land than at the setting below`);
    last = x;
  }

  // ---- hills: flat plains … rugged
  last = null;
  for (const v of [0, 0.5, 1]) {
    const x = make({ roughness: rough(v) });
    say(id, `hills ${v}`, x.m);
    row(`hills ${v}`, x);
    if (last && x.m.level > last.m.level + 0.02) fails.push(`${id} hills ${v}: more level land than at the setting below`);
    last = x;
  }

  // ---- land
  for (const v of [0.1, 0.5]) {
    const x = make({ landFraction: v });
    say(id, `land ${v}`, x.m);
    row(`land ${v}`, x);
    if (Math.abs(x.m.land - v) > 0.05) fails.push(`${id} land ${v}: ${pc(x.m.land)}`);
  }

  // ---- realism: the same land, more or less worked
  for (const v of ['easy', 'high']) {
    const x = make({ realism: v });
    say(id, `realism ${v}`, x.m, `${x.sec.toFixed(0)} s`);
    row(`realism ${v}`, x);
    if (Math.abs(x.m.level - std.m.level) > 0.15) fails.push(`${id} realism ${v}: level land ${pc(x.m.level)}, at medium ${pc(std.m.level)}`);
    if (Math.abs(x.m.mean - std.m.mean) > 0.25 * Math.max(300, std.m.mean)) fails.push(`${id} realism ${v}: mean height ${Math.round(x.m.mean)} m, at medium ${Math.round(std.m.mean)} m`);
  }

  // ---- climate: temperature and rainfall, by the land's cover (at a quarter of the cells)
  const cover = (more) => biomes(generate(params(map, CELLS / 4, { biomes: true, ...more }).p));
  const names = ['grass', 'forest', 'farm', 'desert', 'swamp', 'snow', 'rock', 'steppe'];
  const show = (b) => names.map((nm, c) => `${nm} ${pc(b[c])}`).join(' ');
  const cold = cover({ warmth: -1 });
  const mild = cover({});
  const hot = cover({ warmth: 1 });
  const dry = cover({ wetness: -1 });
  const wet = cover({ wetness: 1 });
  for (const [what, b] of [['cold', cold], ['as on Earth', mild], ['hot', hot], ['dry', dry], ['wet', wet]]) console.log(`${id.padEnd(10)} ${('climate ' + what).padEnd(22)} ${show(b)}`);
  rows.push({ map: id, setting: 'climate', cold, mild, hot, dry, wet });
  if (!(cold[5] >= mild[5] && mild[5] >= hot[5])) fails.push(`${id}: snow does not shrink as the world warms`);
  if (!(dry[3] + dry[7] >= mild[3] + mild[7] && mild[3] + mild[7] >= wet[3] + wet[7])) fails.push(`${id}: desert and steppe do not shrink as the world grows wetter`);
  if (!(wet[1] + wet[4] >= mild[1] + mild[4] && mild[1] + mild[4] >= dry[1] + dry[4])) fails.push(`${id}: forest and swamp do not grow as the world grows wetter`);

  // ---- rivers
  // (as many as the dialog asks for: none, few, normal, many; a great flat map's by its area)
  for (const n of [0, 14, 32, 70].map((v) => (map[1] !== null && map[1] >= 3000 ? Math.round(v * (map[1] / 3000) ** 2) : v))) {
    const r = generate(params(map, CELLS, { rivers: n }).p);
    console.log(`${id.padEnd(10)} ${('rivers asked ' + n).padEnd(22)} ${r.rivers.length} made`);
    rows.push({ map: id, setting: `rivers ${n}`, made: r.rivers.length });
    if (n === 0 ? r.rivers.length : r.rivers.length < 0.8 * n) fails.push(`${id}: ${r.rivers.length} rivers of ${n} asked`);
  }
}
await server.close();
const outDir = path.join(here, '..', '.stand');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `settings-${label}.json`), JSON.stringify({ label, root, seed, cells: CELLS, rows, fails }, null, 1));
console.log(fails.length ? `\n${fails.length} failed:\n  ` + fails.join('\n  ') : '\nall checks passed');
if (strict && fails.length) process.exit(1);
