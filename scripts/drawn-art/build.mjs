// Draws the starter pack of the drawn maps ("The chronicle") into public/drawn/chronicle:
//   node scripts/drawn-art/build.mjs
// The pack is plain files and a list of them (pack.json), so any drawing can be replaced by a
// better one, SVG or PNG, under the same name or a new one listed there; no code knows them.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { BUILT, DECOR } from './built.mjs';
import { broadleaf, bush, cactus, conifer, deadTree, grass, hill, mountain, palm, rock, volcano } from './nature.mjs';
import { SMALL } from './small.mjs';
import { crag, crater, crystal, dune, geyser, stack, toadstool } from './strange.mjs';
import { acacia, baobab, birch, blossom, charred, cypress, jungle, mangrove, olive, pine, willow } from './trees.mjs';
import { districts } from './districts.mjs';
import { wilderness } from './wilderness.mjs';
import { street } from './street.mjs';
import { ornaments } from './ornaments.mjs';
import { textures } from './textures.mjs';

const dir = 'public/drawn/chronicle';
rmSync(dir, { recursive: true, force: true });
mkdirSync(`${dir}/textures`, { recursive: true });

// role: [its group in the library, how many variants, its true height in metres, the drawing]
// (a fifth word: it lies on the sheet and does not stand)
const ROLES = {
  mountain: ['land', 8, 1800, (s) => mountain(s, 'rock')],
  peak: ['land', 5, 3200, (s) => mountain(s, 'snow')],
  hill: ['land', 5, 260, hill],
  volcano: ['land', 1, 2600, volcano],
  rock: ['land', 4, 4, rock],
  conifer: ['plants', 6, 17, (s) => conifer(s)],
  'conifer-snow': ['plants', 4, 17, (s) => conifer(s, 'snow')],
  'conifer-autumn': ['plants', 4, 17, (s) => conifer(s, 'autumn')],
  broadleaf: ['plants', 6, 14, (s) => broadleaf(s)],
  'broadleaf-dark': ['plants', 4, 15, (s) => broadleaf(s, 'dark')],
  'broadleaf-autumn': ['plants', 4, 14, (s) => broadleaf(s, 'autumn')],
  palm: ['plants', 3, 12, palm],
  dead: ['plants', 3, 9, deadTree],
  bush: ['plants', 4, 2.2, bush],
  'bush-dry': ['plants', 3, 1.8, (s) => bush(s, 'dry')],
  cactus: ['plants', 2, 4, cactus],
  grass: ['plants', 4, 0.9, grass],
  'grass-dry': ['plants', 4, 0.9, (s) => grass(s, 'dry')],
  reed: ['plants', 3, 2, (s) => grass(s, 'reed')],
  village: ['places', 3, 40, BUILT.village],
  town: ['places', 2, 60, BUILT.town],
  capital: ['places', 2, 80, BUILT.capital],
  castle: ['places', 2, 50, BUILT.castle],
  fort: ['places', 1, 30, BUILT.fort],
  monastery: ['places', 1, 40, BUILT.monastery],
  farm: ['places', 2, 20, BUILT.farm],
  port: ['places', 1, 40, BUILT.port],
  ruins: ['places', 2, 20, BUILT.ruins],
  camp: ['places', 1, 12, BUILT.camp],
  tower: ['places', 1, 30, BUILT.tower],
  watch: ['places', 1, 30, BUILT.watch],
  lighthouse: ['places', 1, 35, BUILT.lighthouse],
  windmill: ['places', 1, 22, BUILT.windmill],
  mine: ['places', 1, 15, BUILT.mine],
  stones: ['places', 1, 8, BUILT.stones],
  ship: ['marks', 1, 35, DECOR.ship],
  serpent: ['marks', 1, 40, DECOR.serpent],
  compass: ['marks', 1, 1000, DECOR.compass],
  battle: ['marks', 1, 100, DECOR.battle],
  anchor: ['marks', 1, 100, DECOR.anchor],
  ...Object.fromEntries(Object.entries(SMALL).map(([id, o]) => [id, ['small', ...o]])),
  // (added after the first ones were drawn: at the end, that those keep their seeds)
  pine: ['plants', 5, 20, pine],
  birch: ['plants', 5, 16, (s) => birch(s)],
  'birch-autumn': ['plants', 4, 16, (s) => birch(s, 'gold')],
  cypress: ['plants', 4, 16, cypress],
  olive: ['plants', 4, 7, olive],
  acacia: ['plants', 4, 11, acacia],
  baobab: ['plants', 3, 18, baobab],
  jungle: ['plants', 5, 32, jungle],
  mangrove: ['plants', 4, 10, mangrove],
  willow: ['plants', 3, 13, willow],
  blossom: ['plants', 4, 9, blossom],
  charred: ['plants', 4, 10, charred],
  toadstool: ['plants', 5, 14, toadstool],
  crystal: ['plants', 4, 12, (s) => crystal(s)],
  'crystal-rose': ['plants', 3, 12, (s) => crystal(s, 'rose')],
  crag: ['land', 5, 26, (s) => crag(s)],
  'crag-basalt': ['land', 4, 26, (s) => crag(s, 'basalt')],
  stack: ['land', 3, 22, stack],
  dune: ['land', 4, 9, dune],
  geyser: ['land', 2, 14, geyser],
  'rock-dark': ['land', 4, 4, (s) => rock(s, 'dark')],
  crater: ['land', 4, 400, (s) => crater(s), true],
  'crater-lake': ['land', 2, 400, (s) => crater(s, 'water'), true],
  'crater-lava': ['land', 2, 400, (s) => crater(s, 'lava'), true],
  ...districts,
  ...wilderness,
  ...street,
  ...ornaments,
};

const roles = {};
let seed = 11;
for (const [id, [group, count, heightM, draw, flat]] of Object.entries(ROLES)) {
  const files = [];
  let foot = 1;
  for (let i = 0; i < count; i++) {
    const made = draw((seed += 101), i);
    const file = `${id}-${i + 1}.svg`;
    writeFileSync(`${dir}/${file}`, made.svg);
    files.push(file);
    foot = Math.round(made.foot * 1000) / 1000;
  }
  // (a mark lies on the sheet, the rest stand up on their foot)
  roles[id] = { group, heightM, foot, ...(group === 'marks' || flat ? { flat: true } : {}), files };
}
const pack = { name: 'The chronicle', light: 'upper left', roles, textures: textures(`${dir}/textures`) };
writeFileSync(`${dir}/pack.json`, JSON.stringify(pack, null, 1) + '\n');
console.log(`${Object.keys(roles).length} roles, ${Object.values(roles).reduce((n, r) => n + r.files.length, 0)} drawings`);
