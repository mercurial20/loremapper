import { makeGrid, mercatorPatch, type Grid } from './grid';
import { drawnPlan } from './planFixtures';
import type { RegionalOptions, RegionalRelief, RegionLayout } from './region';

/*
 * The regions by which the regional generator is known to make what it made: every layout, on a
 * region and on a great map, with and without a drawn plan, each small, with the fingerprint of
 * the whole of what came out (see regionPinned.test.ts; taken anew, when the regions were meant to
 * change, with `VITE_PINS=print npx vitest run --dir src regionPinned`).
 */

const LAYOUTS: RegionLayout[] = ['part', 'coast', 'peninsula', 'inland', 'isle', 'crater', 'continents', 'pangaea', 'mainland', 'archipelago', 'innerSea', 'shattered'];

export interface PinnedRegion {
  name: string;
  km: number;
  cells: number;
  options: Omit<RegionalOptions, 'cellKm'>;
}

const settings = { landFraction: 0.5, mountains: 0.6, ranges: 0.5, roughness: 0.4, maxElevation: 8000, maxDepth: 4000 };

export const PINNED_REGIONS: PinnedRegion[] = [
  ...LAYOUTS.map((layout, n): PinnedRegion => ({ name: `a region: ${layout}`, km: 500, cells: 192, options: { ...settings, layout, seed: 11 + n } })),
  ...LAYOUTS.map((layout, n): PinnedRegion => ({ name: `a great map: ${layout}`, km: 5000, cells: 192, options: { ...settings, layout, seed: 31 + n } })),
  // (the least and the most of the settings; and seeds that give what the others miss)
  { name: 'a flat smooth region', km: 800, cells: 192, options: { ...settings, layout: 'part', seed: 51, mountains: 0, ranges: 0, roughness: 0 } },
  { name: 'a rugged region of many ranges', km: 1500, cells: 192, options: { ...settings, layout: 'continents', seed: 52, mountains: 1, ranges: 1, roughness: 1, landFraction: 0.7 } },
  { name: 'a great map of over 7000 km', km: 9000, cells: 192, options: { ...settings, layout: 'continents', seed: 53 } },
  { name: 'an island with a massif', km: 300, cells: 192, options: { ...settings, layout: 'isle', seed: 54 } },
  { name: 'islands of volcanoes', km: 600, cells: 192, options: { ...settings, layout: 'archipelago', seed: 55, mountains: 0.9 } },
  // ---- a drawn plan
  { name: 'a drawn region', km: 1000, cells: 192, options: { ...settings, layout: 'part', seed: 61, plan: drawnPlan(192) } },
  { name: 'a drawn great map', km: 4000, cells: 192, options: { ...settings, layout: 'continents', seed: 62, plan: drawnPlan(192) } },
  { name: 'a drawn island', km: 1000, cells: 192, options: { ...settings, layout: 'isle', seed: 63, plan: drawnPlan(192) } },
  { name: 'drawn islands', km: 1000, cells: 192, options: { ...settings, layout: 'archipelago', seed: 64, plan: drawnPlan(192) } },
  { name: 'a drawn crater', km: 1000, cells: 192, options: { ...settings, layout: 'crater', seed: 65, plan: drawnPlan(192) } },
  { name: 'a drawn inner sea, great', km: 6000, cells: 192, options: { ...settings, layout: 'innerSea', seed: 66, plan: drawnPlan(192) } },
  { name: 'a drawn plan with nothing but land and ranges', km: 1000, cells: 192, options: { ...settings, layout: 'part', seed: 67, plan: { land: drawnPlan(192).land, landW: 64, landH: 64, ranges: drawnPlan(192).ranges.slice(0, 1) } } },
  { name: 'a drawn plan without ranges', km: 1000, cells: 192, options: { ...settings, layout: 'part', seed: 68, plan: { land: drawnPlan(192).land, landW: 64, landH: 64, ranges: [] } } },
  { name: 'a drawn region on a grid of two cells a cell', km: 1000, cells: 384, options: { ...settings, layout: 'part', seed: 69, plan: drawnPlan(384) } },
];

/** The grid a pinned region is made on (`a drawn region on a grid of two cells a cell`: every second cell). */
export function gridOf(r: PinnedRegion): Grid {
  const R = 6371;
  const proj = mercatorPatch(r.cells, r.cells, R, r.km / R);
  return makeGrid(r.cells, r.cells, R, r.name.includes('two cells a cell') ? 2 : 1, { x0: 0, y0: 0, w: r.cells, h: r.cells }, proj);
}

/** Fingerprints of what the regional generator makes of each: SHA-256 of `regionBytes`. */
export const REGION_FINGERPRINTS: Record<string, string> = {
  'a region: part': '8b9a1da65402f53823cb9b06f7a2b8f2441c1e6e8a95a8217a850ff4d01ca905',
  'a region: coast': '6f2288dea300a93cb6ef8af9881973e55ff7683076455f5f56d0149792f50770',
  'a region: peninsula': 'aea62f4d13635abf03d04bee2cd20ffc2caf95cad9baf56da19a245a45b65d9c',
  'a region: inland': 'aba1e64c048639af96de7e5aec3da44f7f6185297728f70c03845d0e98ea70fe',
  'a region: isle': '6914142eb523699df551fdd29787bcb38db63d8bb77ed4c291762632429ce44a',
  'a region: crater': '3eda1abb01c6ef8a22de362f5ebe472745f38292d0e662ac629e929cc779e017',
  'a region: continents': '563fd410a11060e03d69e5cf7b9431dae720f8b9182ca04f8a6463dc38803afa',
  'a region: pangaea': 'cbc06d6f5c2eb86bab5c221aae26ca13a5ce600ed2581f10962a4201267de800',
  'a region: mainland': 'af6b857648dc1dfb9a00cdc15520bd16b5412149cab1faa281fd380c61037c7a',
  'a region: archipelago': '22473b423f1ce88e6c84dd7782040fc36087adcd1b9bd3c7aaea7d2b3c22a660',
  'a region: innerSea': 'd412c3e79f037eb04552b45c0923b37bb920b672fc9f7b7306d9590811b52704',
  'a region: shattered': 'a7be6b7044fcb85050e472f553eea93e58356e4b0815512f02da6faa77f1c281',
  'a great map: part': '9f793ab84771d600d56c169070334f624f4405770ae3670fb3c6a4479c784164',
  'a great map: coast': 'ab92743a3464835881a8cf10dbd69ace7f9b51ca5ce8805d62bcf7f41cf7493a',
  'a great map: peninsula': '47d0f547dae1313a708e7f653523b6abb8aa6696c1a6e02c3447ffd028db0402',
  'a great map: inland': '4815ce3520090a54fe9f505ee389b8506e73330b44d4fd8df7d88399be0ab247',
  'a great map: isle': '1d904cc013ba97f027c8e4170198a16cdd96f3fb89084e80d5dfc07666f96c8e',
  'a great map: crater': '8223ea42f36caee7ea123e6825d34fd76e80e9c7270b9944dce1c10a7dc0b38c',
  'a great map: continents': 'ad0e34f9f826d068ee382cf5317122061086e6145097dfe29a0dda6007fb1c3c',
  'a great map: pangaea': '69f2ea51b4e586ffcdcec001319bfc7848cd66c94bca3f279fd4d47b922c38ff',
  'a great map: mainland': 'd12c2c7966f8d39e840cf60cfba89eeeeb0013781c8ed532a7d374b43323acbb',
  'a great map: archipelago': 'f439882cc1f700054008a5d4cbc665f168fd85cc9f6cac51f5ac33b21ba74c65',
  'a great map: innerSea': 'c1155de7304e9559f57a5b475631a7f0dbc7942104a7ceff5b665c7ac12e4064',
  'a great map: shattered': '44a9b31148bb822aa7d1c30283959bd425c1994ea6a1b8582804ac03bbd38778',
  'a flat smooth region': '199a621bd08d804c2254142f0b162ced67d8d01c977595b313cddc59f246c405',
  'a rugged region of many ranges': 'e970485f354acaa11b750b9d1fbc34007daf9aeb43ac63f2a856935df1f26ec0',
  'a great map of over 7000 km': 'b189fce41981a3ae83f8f00603edc49332b76cc3cc127c6ef5830f3a4e416e55',
  'an island with a massif': '9d1d3cd74d8b2de2320a913cc5e9e6fd1eea70b68e9ae31c469fda3a0c3a9e35',
  'islands of volcanoes': 'c3e4111cdd9df6483057fd301b3715c45b66a41782a73aec6f501fe5bca44f3e',
  'a drawn region': '889e789dd727d8c9a868d1e5625d594b10b3cb9fbaf3c8bc2e1a0694ea58081a',
  'a drawn great map': '8c452e7918fe367de5e19c13f9c9e6bd9af5ceafeaea541669e0edc23a1dac76',
  'a drawn island': '402a0f92d71c09352c3149107160eff377824dd1169b794affd05d400ced827a',
  'drawn islands': 'c7f36073659a36395878675d037d476c46cd090bdc2d700aac08d69a36e9ca37',
  'a drawn crater': 'a0ed6a7df447c56f2a27a3150c322e8939f00815d784ebcdb98f6f4d1b2cccd5',
  'a drawn inner sea, great': 'a9ac4866069a33c3c362c2cbabbe9c92d5b4372afac62d5589bb8a0ce2c70393',
  'a drawn plan with nothing but land and ranges': '46748539854947d4b9723454b4df854b5144109859a5093f3122ff7a5b69db11',
  'a drawn plan without ranges': '44b8a6d7dfb274c69d978e023fb7a6d82e967e2b7a6b14e6ee490cf260cd85a2',
  'a drawn region on a grid of two cells a cell': '970890cd32293052085fe10b2c32fbda7ad25337a6632dab517a3561282f2452',
};

/** What a region is told by: everything the regional generator gives, to the bit. */
export function regionBytes(r: RegionalRelief): Uint8Array[] {
  const bytes = (a: Float32Array | Uint8Array | undefined) => (a ? new Uint8Array(a.buffer, a.byteOffset, a.byteLength) : new Uint8Array(0));
  return [bytes(r.land), bytes(r.h), bytes(r.rangeRelief), bytes(r.coastSigned), bytes(r.base), new TextEncoder().encode(JSON.stringify(r.ranges))];
}
