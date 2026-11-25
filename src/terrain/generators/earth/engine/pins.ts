import type { RegionPlan } from '../../../gen/region';
import type { Sketch } from '../../../gen/sketch';
import type { EarthOptions, EngineResult, GenParams } from './params';

/*
 * The maps by which the engine is known to make what it made: every kind of map it makes, each
 * small, with the fingerprint of the whole of what came out (see pinned.test.ts). A change that
 * is to leave the engine's worlds as they are (a refactor) leaves every fingerprint as it is; a
 * change to the worlds themselves changes the fingerprints of the kinds of map it touches, and of
 * no others: they are then taken anew (`VITE_PINS=print npx vitest run --dir src pinned`).
 */

const planet = { radiusKm: 6371, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800 };
const base = { ...planet, type: 'continents', realism: 'medium', seed: 4242, ranges: 0.5, roughness: 0.35, mountains: 0.4, warmth: 0, wetness: 0, region: null, biomes: true, rivers: 24 } as const;

/** A whole planet, `W` cells round. */
const globe = (W: number, more: Partial<GenParams> = {}): GenParams => ({ ...base, template: 'none', landFraction: 0.29, mountains: 0.75, W, H: W / 2, ...more });

/** A flat map `km` across, of `cells` cells a side. */
const flat = (km: number, cells: number, template: GenParams['template'], landFraction: number, more: Partial<GenParams> = {}): GenParams => ({
  ...base,
  template,
  landFraction,
  W: cells,
  H: cells,
  flat: { spanLonDeg: km / ((Math.PI * 6371) / 180), climateLatDeg: 45, climateSpanDeg: Math.min(60, Math.max(2, km / 111.2)), cellKm: km / cells },
  wind: { fromDeg: 270, strength: 0.5, humidity: 0, temp: 0 },
  ...more,
});

/** A drawn world: two lands, a sea cut into one, ranges young and old, volcanoes, a dry country. */
const SKETCH: Sketch = {
  land: [
    [[0.1, 0.25], [0.3, 0.15], [0.5, 0.2], [0.58, 0.4], [0.5, 0.62], [0.3, 0.7], [0.14, 0.55]],
    [[0.66, 0.5], [0.8, 0.42], [0.92, 0.55], [0.86, 0.78], [0.7, 0.8]],
  ],
  sea: [[[0.28, 0.36], [0.4, 0.34], [0.42, 0.46], [0.3, 0.48]]],
  ranges: [
    { pts: [[0.16, 0.3], [0.3, 0.24], [0.46, 0.28]], width: 0.05, height: 0.9 },
    { pts: [[0.7, 0.55], [0.84, 0.7]], width: 0.04, height: 0.6, old: true },
  ],
  volcanoes: [[0.5, 0.56, 0.8], [0.62, 0.3, 0.5]],
  rough: 0.6,
  climate: [{ pts: [[0.2, 0.5], [0.4, 0.5], [0.4, 0.66], [0.2, 0.66]], rain: 0.3, temp: 4 }],
};

/** A drawn map of a region, of W × H cells: a land with a gulf, and one of everything a plan can hold. */
function plan(W: number, H = W): RegionPlan {
  const n = 64;
  const land = new Uint8Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const v = (j + 0.5) / n;
      const main = ((u - 0.4) / 0.36) ** 2 + ((v - 0.5) / 0.4) ** 2 < 1;
      const gulf = ((u - 0.62) / 0.12) ** 2 + ((v - 0.3) / 0.09) ** 2 < 1;
      land[j * n + i] = main && !gulf ? 1 : 0;
    }
  // (a real system's heights, here a made one: two ridges and the valley between them)
  const src = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) src[y * 256 + x] = Math.max(0, 1800 + 1400 * Math.sin((x + 0.6 * y) / 17) * Math.cos((y - 0.3 * x) / 23) + 500 * Math.sin(x / 5) * Math.sin(y / 7));
  const c = (u: number, v: number): [number, number] => [u * W, v * H];
  return {
    land,
    landW: n,
    landH: n,
    ranges: [
      { points: [c(0.2, 0.3), c(0.34, 0.36), c(0.46, 0.34)], heightM: 3200, widthKm: 90, asymmetry: 0.3, seed: 5 },
      { points: [c(0.3, 0.72), c(0.44, 0.76)], heightM: 1500, widthKm: 60, asymmetry: 0, seed: 6 },
      { points: [c(0.8, 0.6), c(0.9, 0.8)], heightM: 2200, widthKm: 50, asymmetry: 0, seed: 7, marine: true },
    ],
    surfaces: [
      { pts: [[0.12, 0.42], [0.3, 0.42], [0.3, 0.6], [0.12, 0.6]], h0: 900, softKm: 30 },
      { pts: [[0.42, 0.5], [0.62, 0.5], [0.62, 0.7], [0.42, 0.7]], h0: 300, h1: 1300, from: [0.42, 0.6], to: [0.62, 0.6], warpKm: 40 },
    ],
    troughs: [{ pts: [[0.3, 0.2], [0.36, 0.4], [0.5, 0.52]], widthKm: 14, h0: 700, h1: 120 }],
    rifts: [{ pts: [[0.16, 0.66], [0.34, 0.6]], widthKm: 40, depthM: 500, shoulderM: 300 }],
    abyssM: 3600,
    seas: [{ pts: [[0.55, 0.22], [0.7, 0.22], [0.7, 0.38], [0.55, 0.38]], depthM: 180, softKm: 40 }],
    trenches: [{ pts: [[0.86, 0.1], [0.94, 0.4]], widthKm: 50, depthM: 2500 }],
    isles: [
      { u: 0.86, v: 0.3, rKm: 20, hM: 900 },
      { u: 0.84, v: 0.9, rKm: 16, hM: 500, stretch: 1.6, deg: 30, ring: 0.5, rough: 0.5 },
    ],
    seamounts: [{ u: 0.92, v: 0.62, rKm: 25, hM: 1500 }],
    marineDropM: 800,
    basins: [{ u: 0.24, v: 0.5, rxKm: 40, ryKm: 22, deg: 20, depthM: 200 }],
    drownM: 40,
    deltas: 2,
    belts: [{ axis: [c(0.5, 0.3), c(0.56, 0.44), c(0.66, 0.5)], src: { data: src, w: 256, h: 256, z: 6, x0: 40, y0: 24 }, path: [[45.6, 39.6], [47.4, 38.8], [49.6, 38.2]], heightScale: 1, halfL: 60, halfR: 50, endKm: 40, mirror: true }],
    winds: [{ fromDeg: 270, share: 0.7 }, { fromDeg: 200, share: 0.3 }],
    climate: [{ pts: [[0.1, 0.6], [0.4, 0.6], [0.4, 0.9], [0.1, 0.9]], rain: 0.4, temp: 3 }],
    oases: [{ u: 0.3, v: 0.75, rKm: 12 }],
  };
}

export interface Pinned {
  name: string;
  params: GenParams;
  /** Its land laid of pieces of the real Earth, read from the tests' own tiles (see earthTilesFixtures.ts); with what the judge's rig may say of it. */
  earth?: true | EarthOptions;
  /** Made only when all the maps are asked for (`VITE_PINS=all`): a greater map, or one more of a kind the others already show. */
  extra?: boolean;
}

export const PINNED: Pinned[] = [
  // ---- planets
  { name: 'a planet, the quickest', params: globe(256, { realism: 'easy', seed: 7, rivers: 8 }) },
  { name: 'a planet by the settings left unsaid', params: { type: 'continents', seed: 15, W: 256, H: 128, landFraction: 0.5, mountains: 0.75, roughness: 0.4, seaLevel: 0, maxElevation: 10000, minElevation: -11000, oceanFloor: -3800, region: null, biomes: true, rivers: 20 }, extra: true },
  { name: 'a planet with lakes', params: globe(512) },
  { name: 'a planet of 1024 cells, its ranges lines', params: globe(1024) },
  { name: 'a planet at the finest setting', params: globe(256, { realism: 'ultra' }) },
  { name: 'a planet of 1024 cells at the finest setting', params: globe(1024, { realism: 'ultra', seed: 9 }), extra: true },
  { name: 'a planet of 1024 cells at the quickest', params: globe(1024, { realism: 'easy', seed: 12 }), extra: true },
  { name: 'lands round a sea', params: globe(256, { template: 'innerSea', realism: 'easy' }), extra: true },
  { name: 'a shattered land', params: globe(256, { template: 'shattered', realism: 'easy', landFraction: 0.4 }), extra: true },
  { name: 'two worlds', params: globe(256, { template: 'twoWorlds', realism: 'easy' }), extra: true },
  { name: 'a polar land', params: globe(256, { template: 'polar', realism: 'easy' }), extra: true },
  { name: 'a mainland and its islands', params: globe(256, { template: 'mainland', realism: 'easy' }), extra: true },
  { name: 'a supercontinent, its mountains old', params: globe(256, { type: 'pangaea', realism: 'easy', mountainAge: 0.8 }) },
  { name: 'a planet of islands, its mountains young', params: globe(256, { type: 'archipelago', template: 'none', realism: 'easy', mountainAge: -0.8, warmth: 0.5, wetness: -0.5 }), extra: true },
  { name: 'an island in view', params: globe(256, { type: 'island', realism: 'medium', landFraction: 0.5, region: { x0: 60, y0: 30, x1: 150, y1: 96 }, rivers: 6 }) },
  { name: 'islands in view', params: globe(256, { type: 'archipelago', realism: 'easy', landFraction: 0.4, region: { x0: 20.5, y0: 40, x1: 120, y1: 100.5 }, rivers: 0, biomes: false }) },
  { name: 'a sand planet', params: globe(256, { surface: 'sand', rivers: 0, realism: 'easy' }) },
  { name: 'a snow planet', params: globe(256, { surface: 'snow', rivers: 0, realism: 'medium', biomes: false }), extra: true },
  { name: 'a drawn planet', params: globe(256, { sketch: SKETCH, realism: 'medium' }) },
  { name: 'a planet a meteorite struck', params: globe(256, { seed: 602, realism: 'easy' }), extra: true },
  // ---- flat maps: worlds of their own
  { name: 'a great map', params: flat(4000, 256, 'none', 0.4) },
  { name: 'a great map a meteorite struck', params: flat(4000, 256, 'none', 0.4, { seed: 602, realism: 'easy' }) },
  { name: 'a great map of 1024 cells', params: flat(5000, 1024, 'none', 0.4, { seed: 31 }), extra: true },
  { name: 'a great map at the finest setting', params: flat(6000, 256, 'innerSea', 0.5, { realism: 'ultra' }), extra: true },
  { name: 'a drawn great map', params: flat(5000, 256, 'none', 0.4, { sketch: SKETCH }) },
  { name: 'a small island', params: flat(120, 256, 'isle', 0.3, { realism: 'easy' }) },
  { name: 'small lands round a sea', params: flat(900, 256, 'innerSea', 0.5, { realism: 'high' }) },
  // ---- flat maps: a piece of a continent
  { name: 'a piece of a continent', params: flat(500, 256, 'part', 0.68) },
  { name: 'a coast, carefully', params: flat(500, 256, 'coast', 0.5, { realism: 'high', seed: 17 }), extra: true },
  { name: 'a peninsula, quickly', params: flat(700, 256, 'peninsula', 0.3, { realism: 'easy', seed: 23 }) },
  { name: 'an inland country, all land', params: flat(500, 256, 'inland', 1, { seed: 29, wind: { fromDeg: 90, strength: 0.8, humidity: 0.5, temp: -3 } }) },
  { name: 'a crater', params: flat(500, 256, 'crater', 0.9, { seed: 37 }) },
  { name: 'a piece of a continent, close', params: flat(60, 256, 'part', 0.68, { seed: 41 }) },
  { name: 'a piece of a continent, close, of 512 cells', params: flat(200, 512, 'part', 0.68, { seed: 41 }), extra: true },
  { name: 'a cold wet piece of a continent, close', params: { ...flat(250, 256, 'part', 0.68, { seed: 204, warmth: 0.2, wetness: 1, roughness: 1, wind: { fromDeg: 270, strength: 0.5, humidity: 0.6, temp: 0 } }), flat: { spanLonDeg: 250 / ((Math.PI * 6371) / 180), climateLatDeg: 70, climateSpanDeg: 250 / 111.2, cellKm: 250 / 256 } } },
  { name: 'a piece of a continent, far', params: flat(1500, 256, 'part', 0.68, { seed: 43 }) },
  { name: 'a piece of a continent, wide', params: { ...flat(1200, 384, 'coast', 0.5, { seed: 47, rivers: 0 }), H: 256 }, extra: true },
  { name: 'a piece of a continent of 1024 cells', params: flat(500, 1024, 'part', 0.68, { seed: 53 }), extra: true },
  { name: 'a far piece of a continent of 1024 cells', params: flat(2000, 1024, 'part', 0.68, { seed: 59, realism: 'high' }), extra: true },
  { name: 'a piece of a continent of 1024 cells, quickly', params: flat(2400, 1024, 'coast', 0.5, { seed: 61, realism: 'easy' }), extra: true },
  // ---- flat maps: a drawn plan
  { name: 'a drawn region', params: flat(1000, 256, 'part', 0.5, { plan: plan(256), seed: 71 }) },
  { name: 'a drawn region without rivers', params: flat(1000, 256, 'isle', 0.5, { plan: plan(256), seed: 73, rivers: 0, biomes: false }) },
  { name: 'a drawn region of 1024 cells', params: flat(1000, 1024, 'part', 0.5, { plan: plan(1024), seed: 101 }), extra: true },
  { name: 'a drawn region of four million cells', params: { ...flat(2200, 2200, 'part', 0.5, { plan: plan(2200, 2000), seed: 103, rivers: 60 }), H: 2000 }, extra: true },
  // ---- flat maps: the land of the real Earth
  { name: 'a coast of the Earth', params: flat(500, 256, 'coast', 0.5), earth: true },
  { name: 'an island of the Earth', params: flat(120, 256, 'isle', 0.3, { seed: 79 }), earth: true, extra: true },
  { name: 'a land of the Earth, its mountains raised', params: flat(800, 256, 'part', 0.68, { seed: 83, mountains: 0.9, rivers: 0, biomes: false }), earth: true, extra: true },
  { name: 'a land of the Earth, some ground withheld', params: flat(500, 256, 'peninsula', 0.3, { seed: 107 }), earth: { fold: 1, withheld: (lat) => lat > 40, laid: () => {} } },
  { name: 'a land of the Earth, its hollows as they are', params: flat(500, 256, 'part', 0.68, { seed: 109, rivers: 0 }), earth: { bare: true }, extra: true },
  { name: 'a land of the Earth of 1024 cells', params: flat(500, 1024, 'part', 0.68, { seed: 89 }), earth: true, extra: true },
];

/** Fingerprints of what the engine makes of each map: SHA-256 of `worldBytes`. */
export const FINGERPRINTS: Record<string, string> = {
  'a planet, the quickest': '82222f649e8a718dc0bdb8586b315d2336398407bd2b6496b5d6f7e66528b561',
  'a planet by the settings left unsaid': '17fce66f29a9af57cd0958e89d2d0ef0c62136169d4aaf80127aeb5f3be6e4a6',
  'a planet with lakes': 'a154f1da6e2e25127c609a7506a02a7ff5232ca5e24e6f17443b2d54f47481d9',
  'a planet of 1024 cells, its ranges lines': 'ff9034567708ceddff22347444bebadd4f7e37d06b35cdec9a8b9c468f2b92c0',
  'a planet at the finest setting': '9d3b4be8377a192c8e4dc0d03459feb891523985d2de66f37dd332839d7502d0',
  'a planet of 1024 cells at the finest setting': '7fe2b40825bed78735127bd51caa32b919324c8e7511baebc93d829932d0614a',
  'a planet of 1024 cells at the quickest': '04e592afabf7dbd88cd62cf8c9ce8d85431adfc1a7acbbd590749bb557182307',
  'lands round a sea': '241e52c891866e91b0f3b85cc8b1e9343b0f651eb45deda032a129ce92a7852a',
  'a shattered land': '645806e86175334a5abb5ee973506594bf6392b673a24c11fb007aa82a5badff',
  'two worlds': '0c16bc5cdbf3cb1c75e206343253bc48d6ed75231a24480854f0f2d00ac63abc',
  'a polar land': '57b62d9e0ff4f755be53307945faf4088f40bb0c8f1686fbbb7620a119c2e1a7',
  'a mainland and its islands': '5472a0d2314415e378ecab4ea24040319a4ef7f9ca40eb2039fb597cdeeb2e23',
  'a supercontinent, its mountains old': '90224b9ebf3e41eb2fa1d6d1dc778a81e286d0415d5a2d4865335cbf30beebba',
  'a planet of islands, its mountains young': '7eff6edb1c868837c3cabd1c4f6cce044834540fd544234879beedae346b91c3',
  'an island in view': '6cefb6469a9f076c98568ff4545acf059960116f7e5b96b4c61a0fa1210ff05c',
  'islands in view': 'd5787ebf017147b4dd588d70e3aebd153205bc4fd0a912653acee9feca15691d',
  'a sand planet': 'fcd75e4894ab2eb6b14f9187f9fce631d83524f03e7bed56a63d899560c0a4e5',
  'a snow planet': '0ec527cb881a831d512db2f5fc9a5000f6a85e21a318a5b5009a0b702771df4c',
  'a drawn planet': '58d453af5049bde06dbd909b5dd6d3a12a6bc885ee8c915de11350441cfaff51',
  'a planet a meteorite struck': '32ea93c500a20ff2e5b2ba1baed5582969ec229c3905498e06a20c6da995ffcd',
  'a great map': 'd98751ae3b880782bb17c6299cdb9402d1c57396eb754edec46ca7cb9a3c3018',
  'a great map a meteorite struck': '8114de86f6d8b719ae3d7e93eef6f79ec8eb9aefedbaf84ab5d3f2a1c008eddd',
  'a great map of 1024 cells': '76c25a4508c48e2470a921f40f729dcf99fad74724ee9a848ec6ed21d533aaf2',
  'a great map at the finest setting': '008dc057f496a062b2f313c77451441538f2a0760e5923880074e7b359556265',
  'a drawn great map': 'e9bc081a952e95f6a5a7054003619cc6243730b3a3a0517064f893745d75c5e3',
  'a small island': '8cba6f20fff08f0dab3f6cfbc03b8b70f1fece2b2232e0ce14f588f045eb656b',
  'small lands round a sea': '9556f837cf9189823264fb776613051ac3c9a9a53afe48505c0079fd2270c9a2',
  'a piece of a continent': 'd0dd245d5862d9aaa7cd1419791c817005216eb189f0590d72a5eae0c7ef00d2',
  'a coast, carefully': '4854d52f21f1240300276cc626763b4e55325a7485e783ad8ea6bd6deb36a654',
  'a peninsula, quickly': 'ff5e489de046cd23312944b2eda7ffa49c842b87ec3a850572f30b5ff158bced',
  'an inland country, all land': 'e240ebd95c3369a12fd3be8a8956fddc4563d7c531e56bb10822409f47995fc8',
  'a crater': '2fe27d752cb9cd46865fcf57c617eec332bb8ab5248a1a80d65d0a286e9602a5',
  'a piece of a continent, close': '261ad37f6d18eb6a8f7dfb7f25898ed9afa0c56d9613788013811162fe95eafa',
  'a piece of a continent, close, of 512 cells': '5e60244bdeafa13eee6e43559278c934f44314accb3c37abec43b4b303884888',
  'a cold wet piece of a continent, close': '1818d55dc0b71f661c4953d021154b9a04f90b230c1696f041edc18c300c2c89',
  'a piece of a continent, far': 'bbc2fad410a679a6cdc1be21d53bb4b8d7acd27a4c93c0233ccb6c8107860ca2',
  'a piece of a continent, wide': '35141132bbf8d1471ee234e2c3cbd31dd84e3d9d137eb09c328a3f969bb36f17',
  'a piece of a continent of 1024 cells': '65854813030deb6bf05857679c3f42a002e7af4a2f0add69221437f61d0bc4aa',
  'a far piece of a continent of 1024 cells': 'd8e7b60a25b7162e96eaab30fc7cb25a638656340b67f97e479473814a80ccc8',
  'a piece of a continent of 1024 cells, quickly': '3893e2c87f9cfc5ff4828452039389bd49338a9169a96ffedfe5fa4880930c10',
  'a drawn region': '1af5a11c91cb74d84fb842a258a1079109e9bdb5c465b9cd77fea89088efce2b',
  'a drawn region without rivers': 'db1a3a54712fd4f2ba4595d6cfa76e9c2b4ada461d044fd994d99589381ab605',
  'a drawn region of 1024 cells': '717906dfcca2d6e83c474e9c0fce07870e81fbd335d9bf71bb743e490096d247',
  'a drawn region of four million cells': '492c2a066557511b42c77051cffc1fdc542c0a158b627dfa93f7132a0daea68d',
  'a coast of the Earth': '8c360288b56711962c16c0ddf298288ebdec13e4154aa3612d533343a0a3a814',
  'an island of the Earth': '92706afee3170746187aac889ce78cd126eeb00cea3662b8e6eb106798706898',
  'a land of the Earth, its mountains raised': '502f6fe5f865f5b02b2514c2965bf1a9178a055f3aeb6e513a2c5988f8ca9615',
  'a land of the Earth, some ground withheld': 'bb00be053d12fb5d6c96dd88287f3234e8bceefd6cc36fe77decd0303e2618b8',
  'a land of the Earth, its hollows as they are': '95aaa554ed3e55bce554a3a80d0e1139f18d6c83683d64120d36e5f506d9fab4',
  'a land of the Earth of 1024 cells': '83f0174f9d18788375230e2d244962442b90ca219f74f9adba4d4a53c04b2526',
};

/** What a world is told by: everything the engine gives, to the bit. */
export function worldBytes(r: EngineResult): Uint8Array[] {
  const bytes = (a: Float32Array | Uint8Array | null | undefined) => (a ? new Uint8Array(a.buffer, a.byteOffset, a.byteLength) : new Uint8Array(0));
  const said = new TextEncoder().encode(JSON.stringify([r.rivers, r.ranges ?? null, r.region, r.biomeRegion, !!r.relief, !!r.lake]));
  return [bytes(r.height), bytes(r.biome), bytes(r.relief), bytes(r.lake), said];
}
