import { describe, expect, it } from 'vitest';
import { overlaps } from './buildingRules';
import { planSettlement } from './planSettlement';
import { kindOf, type Building } from './buildings';
import { cultureOf, localBuildings, styleOf, type Style } from './styles';
import type { VillageEnv } from './villageStreets';

/*
 * A settlement is built as its people builds and prays as its faith asks, and neither is bound
 * to the land: the same plan dressed for a desert people, a coast, the highlands, with a church,
 * a mosque or a temple.
 */

const s = { mx: 244, my: 244 };
const m = (x: number, y: number): [number, number] => [(x - 500) * s.mx, (y - 500) * s.my];

function env(style: Style | undefined, over: Partial<VillageEnv> = {}): VillageEnv {
  let n = 0;
  return {
    centre: [500, 500],
    scale: s,
    seed: 'style-1',
    groundAt: () => 100,
    wetAt: () => false,
    inPlace: (x, y) => Math.abs(m(x, y)[0]) < 1500 && Math.abs(m(x, y)[1]) < 1500,
    roads: [],
    buildings: [],
    newId: () => `id-${n++}`,
    form: 'market',
    walls: true,
    style,
    ...over,
  };
}
const count = <T>(all: T[], is: (x: T) => boolean) => all.reduce((sum, x) => sum + (is(x) ? 1 : 0), 0);
/** How far a building's head lies from a way, radians: 0 the very way. */
const off = (rot: number, way: number) => Math.abs(Math.atan2(Math.sin(rot - way), Math.cos(rot - way)));
const QIBLA = (3 * Math.PI) / 4;

describe('a settlement built by a people of a faith', () => {
  it('a desert town of the mosque: clay and flat roofs throughout, houses about their courts, the mosque turned to the holy city, the covered market, the caravanserai, the schools', () => {
    const plan = planSettlement('town', env({ culture: 'desert', faith: 'mosque' }))!;
    const bs = plan.buildings;
    const west = planSettlement('town', env({ culture: 'west', faith: 'church' }))!.buildings;
    // (built closer than a temperate town of the same plan: a house's ground is built over, no garden behind it)
    expect(bs.length).toBeGreaterThan(west.length);
    expect(bs.length).toBeGreaterThan(200);
    for (const kind of ['mosque', 'bazaar', 'caravanserai', 'madrasa', 'courthouse']) expect(bs.some((b) => b.kind === kind), kind).toBe(true);
    for (const kind of ['church', 'chapel', 'inn', 'markethall', 'guildhall']) expect(bs.some((b) => b.kind === kind), kind).toBe(false);
    // (nothing is roofed with a pitch but a tent's cloth and a dome)
    const pitched = bs.filter((b) => !b.flat && b.roof !== 'flat' && b.roof !== 'dome' && b.cover !== 'canvas' && b.kind !== 'well' && b.kind !== 'fountain' && b.kind !== 'kiln');
    expect(pitched.map((b) => b.kind ?? 'house')).toEqual([]);
    expect(count(bs, (b) => b.cover === 'clay') / bs.length).toBeGreaterThan(0.9);
    expect(count(bs, (b) => b.kind === 'courthouse')).toBeGreaterThan(20);
    // (the great mosque faces the holy city, to the very way where it had the room, else as near as its plot let it)
    const mosque = bs.find((b) => b.kind === 'mosque')!;
    expect(mosque.w).toBeGreaterThan(30);
    expect(off(mosque.rot, QIBLA)).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
    // (and it stands clear of everything else, as it was placed of its own size)
    for (const o of bs) if (o !== mosque && o.kind !== 'wall') expect(overlaps(mosque, o, s, 0), o.kind ?? 'house').toBe(false);
  });

  it('whatever the chances and the form: a town of the mosque has its mosque, its covered market and a caravanserai', () => {
    const missing: string[] = [];
    for (const form of ['market', 'street', 'grid'] as const)
      for (let k = 0; k < 6; k++) {
        const bs = planSettlement('town', env({ culture: 'desert', faith: 'mosque' }, { seed: `many-${k}`, form, walls: k % 2 === 0 }))!.buildings;
        for (const kind of ['mosque', 'bazaar', 'caravanserai']) if (!bs.some((b) => b.kind === kind)) missing.push(`${form} ${k}: ${kind}`);
      }
    expect(missing).toEqual([]);
  });

  it('the same desert town of the church: a church of clay, its altar to the east, and no mosque', () => {
    const plan = planSettlement('town', env({ culture: 'desert', faith: 'church' }))!;
    const bs = plan.buildings;
    const church = bs.find((b) => b.kind === 'church')!;
    expect(church).toBeDefined();
    expect(church.cover).toBe('clay');
    expect(church.flat).toBe(true);
    expect(off(church.rot, 0)).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
    expect(bs.some((b) => b.kind === 'mosque' || b.kind === 'masjid' || b.kind === 'madrasa')).toBe(false);
    expect(bs.some((b) => b.kind === 'caravanserai')).toBe(true);
  });

  it('a temperate town of the mosque: its own roofs, a mosque where the church stood', () => {
    const plan = planSettlement('town', env({ culture: 'west', faith: 'mosque' }))!;
    const bs = plan.buildings;
    expect(bs.some((b) => b.kind === 'mosque')).toBe(true);
    expect(bs.some((b) => b.kind === 'church')).toBe(false);
    expect(bs.some((b) => b.kind === 'inn')).toBe(true);
    expect(count(bs, (b) => b.cover === 'clay')).toBeLessThan(8);
  });

  it('a village: its house of prayer is its faith’s, a small mosque, a temple, a cairn', () => {
    const of = (style: Style) => planSettlement('village', env(style, { form: 'street', walls: undefined }))!.buildings;
    expect(of({ culture: 'west', faith: 'church' }).some((b) => b.kind === 'church')).toBe(true);
    expect(of({ culture: 'desert', faith: 'mosque' }).some((b) => b.kind === 'masjid')).toBe(true);
    expect(of({ culture: 'west', faith: 'temple' }).some((b) => b.kind === 'temple')).toBe(true);
    expect(of({ culture: 'highland', faith: 'sky' }).some((b) => b.kind === 'ovoo')).toBe(true);
  });

  it('a coast: most houses whitewashed under flat roofs, the rest under tile; highlanders: slate, two storeys, tower houses', () => {
    const coast = planSettlement('town', env({ culture: 'coast', faith: 'church' }))!.buildings;
    const white = count(coast, (b) => b.cover === 'plaster');
    expect(white / coast.length).toBeGreaterThan(0.4);
    expect(count(coast, (b) => b.cover === 'tile') / coast.length).toBeGreaterThan(0.2);
    expect(coast.some((b) => b.cover === 'thatch')).toBe(false);
    const high = planSettlement('town', env({ culture: 'highland', faith: 'church' }))!.buildings;
    expect(count(high, (b) => b.kind === 'towerhouse')).toBeGreaterThan(3);
    expect(count(high, (b) => b.cover === 'slate') / high.length).toBeGreaterThan(0.6);
    expect(high.some((b) => b.cover === 'thatch')).toBe(false);
  });

  it('keeps a steppe town permanent, with independent fortifications, religion and an optional seasonal camp', () => {
    const style: Style = { culture: 'nomad', faith: 'mosque' };
    const city = planSettlement('town', env(style))!;
    const ids = city.buildings.map((b) => b.kind);
    for (const kind of ['steppe-yard', 'steppe-tower', 'wall-pakhsa', 'steppe-gate', 'mosque']) expect(ids).toContain(kind);
    expect(ids).not.toContain('yurt');
    expect(city.streets.length).toBeGreaterThan(3);
    const open = planSettlement('town', env(style, { walls: false, outskirts: true }))!;
    expect(open.buildings.some((b) => b.kind === 'wall-pakhsa')).toBe(false);
    expect(open.buildings.some((b) => b.kind === 'yurt')).toBe(true);
    const walled = planSettlement('town', env(style, { outskirts: true }))!;
    const radius = (b: Building) => Math.hypot(...m(b.x, b.y));
    const walls = walled.buildings.filter((b) => b.kind === 'wall-pakhsa');
    const camp = walled.buildings.filter((b) => b.kind?.startsWith('yurt'));
    expect(camp.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...camp.map(radius))).toBeGreaterThan(Math.max(...walls.map(radius)));
    const village = planSettlement('village', env(style, { form: 'cluster' }))!;
    expect(village.buildings.some((b) => b.kind === 'yurt')).toBe(false);
  });

  it.each([
    ['north', 'north-turf', 'gate-turf', 'north-tower', 'wall-timber'],
    ['slavic', 'slav-five', 'gate-log', 'slav-tower', 'wall-timber'],
    ['east', 'east-shop', 'gate-east', 'east-tower', 'wall-brick'],
  ] as const)('uses %s homes and fortifications while keeping the chosen faith', (culture, home, gate, tower, wall) => {
    const city = planSettlement('town', env({ culture, faith: 'mosque' }, { country: false }))!;
    expect(city.buildings.map((b) => b.kind)).toEqual(expect.arrayContaining([home, gate, tower, wall, 'mosque']));
  });

  it('can leave out the market and pens without losing the families', () => {
    const aul = planSettlement('aul', env({ culture: 'nomad', faith: 'sky' }, { camp: { density: 'loose', pens: false, market: false } }))!;
    expect(aul.buildings.some((b) => b.kind?.startsWith('yurt'))).toBe(true);
    expect(aul.buildings.some((b) => ['stalls', 'fold-rails'].includes(b.kind ?? ''))).toBe(false);
    expect(aul.plots.some((p) => p.use === 'pen' || p.use === 'paddock')).toBe(false);
  });

  it('an explicit aul or mobile court: felt tents in rings of kin, no street but the way in, no fields; a lord\u2019s camp is a ring of rings about his great tent', () => {
    const aul = planSettlement('aul', env({ culture: 'nomad', faith: 'sky' }, { form: undefined, walls: undefined }))!;
    const yurts = (bs: typeof aul.buildings) => count(bs, (b) => !!b.kind?.startsWith('yurt'));
    expect(yurts(aul.buildings)).toBeGreaterThanOrEqual(8);
    expect(yurts(aul.buildings)).toBeLessThan(40);
    expect(aul.buildings.some((b) => b.kind === 'ovoo')).toBe(true);
    expect(aul.buildings.some((b) => b.kind === 'camp-hearth')).toBe(true);
    expect(aul.buildings.some((b) => b.kind === 'horse-line')).toBe(true);
    expect(aul.plots.some((p) => p.use === 'pen')).toBe(true);
    expect(aul.plots.some((p) => p.use === 'strip' || p.use === 'garden')).toBe(false);
    // (no field lies about it)
    expect(aul.fields.innerM).toBe(aul.fields.rM);
    const orda = planSettlement('orda', env({ culture: 'nomad', faith: 'sky' }, { form: undefined, walls: undefined }))!;
    expect(count(orda.buildings, (b) => b.kind === 'yurt-great')).toBe(1);
    expect(yurts(orda.buildings)).toBeGreaterThan(150);
    expect(orda.buildings.some((b) => b.kind === 'stalls')).toBe(true);
    expect(orda.streets.length).toBeLessThanOrEqual(3);
    // (nothing is pitched before the lord\u2019s door: the ground south of his tent is open as far as the traders)
    const court = orda.buildings.find((b) => b.kind === 'yurt-great')!;
    const before = orda.buildings.filter((b) => b !== court && Math.abs((b.x - court.x) * s.mx) < 14 && (b.y - court.y) * s.my > 6 && (b.y - court.y) * s.my < 60);
    expect(before.map((b) => b.kind)).toEqual([]);
    // (no two tents stand in one another)
    const ys = orda.buildings.filter((b) => b.kind === 'yurt');
    let touching = 0;
    for (let i = 0; i < ys.length; i++) for (let j = i + 1; j < ys.length; j++) if (Math.hypot((ys[i].x - ys[j].x) * s.mx, (ys[i].y - ys[j].y) * s.my) < (ys[i].w + ys[j].w) / 2) touching++;
    expect(touching).toBe(0);
    // (a herding people of the mosque keeps a small one by the open ground, and a city\u2019s camp is greater)
    const moslem = planSettlement('orda', env({ culture: 'nomad', faith: 'mosque' }, { form: undefined, walls: undefined, size: 'city' }))!;
    expect(moslem.buildings.some((b) => b.kind === 'masjid')).toBe(true);
    expect(yurts(moslem.buildings)).toBeGreaterThan(yurts(orda.buildings) * 1.3);
  });

  it('highlanders on a hillside build in terraces: street above street along the slope, a stepped lane up through them, houses on every level', () => {
    // (a hillside rising to the north, 12 m in a hundred)
    const hill = (_x: number, y: number) => 300 - m(0, y)[1] * 0.12;
    const plan = planSettlement('village', env({ culture: 'highland', faith: 'church' }, { form: undefined, walls: undefined, groundAt: hill }))!;
    expect(plan.form).toBe('terraces');
    // (the terraces keep to the level: none climbs more than a few metres from end to end; the stepped lane climbs through them all)
    const climb = (pts: [number, number][]) => Math.abs(hill(...pts[0]) - hill(...pts[pts.length - 1]));
    const level = plan.streets.filter((st) => climb(st.points) < 5);
    const stair = plan.streets.filter((st) => climb(st.points) >= 5);
    expect(level.length).toBeGreaterThanOrEqual(3);
    expect(stair.length).toBe(1);
    const heights = level.map((st) => hill(...st.points[Math.floor(st.points.length / 2)])).sort((p, q) => p - q);
    for (let k = 1; k < heights.length; k++) expect(heights[k] - heights[k - 1]).toBeGreaterThan(2.5);
    // (houses stand on every level, in number)
    const houses = plan.buildings.filter((b) => b.cover === 'slate' || b.cover === 'shingle');
    expect(houses.length).toBeGreaterThan(25);
    for (const h of heights) expect(count(houses, (b) => Math.abs(hill(b.x, b.y) - h) < 2.2), `at ${Math.round(h)} m`).toBeGreaterThan(3);
    // (the same people on level ground builds as any village does)
    expect(planSettlement('village', env({ culture: 'highland', faith: 'church' }, { form: undefined, walls: undefined }))!.form).not.toBe('terraces');
  });

  it('a coast\u2019s town by the sea has a light on the point: where a tongue of land runs out into the water, and none on a straight shore or inland', () => {
    const about = { land: { grass: 1 }, wet: 0.3, riverM: 5000, stillM: 150, slope: 0.01, reliefM: 10 };
    // (the sea to the south, 320 m off; a tongue of land 60 m broad runs 180 m out into it)
    const cape = (x: number, y: number) => m(x, y)[1] > 320 && !(Math.abs(m(x, y)[0] - 150) < 30 && m(x, y)[1] < 500);
    const town = planSettlement('town', env({ culture: 'coast', faith: 'church' }, { form: undefined, walls: false, wetAt: cape, about }))!;
    const light = town.buildings.filter((b) => b.kind === 'lighthouse');
    expect(light.length).toBe(1);
    expect(Math.abs(m(light[0].x, light[0].y)[0] - 150)).toBeLessThan(30);
    expect(m(light[0].x, light[0].y)[1]).toBeGreaterThan(380);
    expect(light[0].cover).toBe('plaster');
    // (a harbour town: it lies to the water)
    expect(town.form).toBe('harbour');
    const straight = planSettlement('town', env({ culture: 'coast', faith: 'church' }, { form: undefined, walls: false, wetAt: (x, y) => m(x, y)[1] > 320, about }))!;
    expect(straight.buildings.some((b) => b.kind === 'lighthouse')).toBe(false);
    const inland = planSettlement('town', env({ culture: 'coast', faith: 'church' }))!;
    expect(inland.buildings.some((b) => b.kind === 'lighthouse')).toBe(false);
  });

  it('the same plan for the same seed, and a plan with no style is what the planner lays out', () => {
    const a = planSettlement('town', env({ culture: 'desert', faith: 'mosque' }))!.buildings;
    const b = planSettlement('town', env({ culture: 'desert', faith: 'mosque' }))!.buildings;
    expect(a).toEqual(b);
    const plain = planSettlement('town', env(undefined))!.buildings;
    expect(plain.some((x) => x.kind === 'church')).toBe(true);
    expect(plain.some((x) => x.cover === 'clay' || x.cover === 'plaster')).toBe(false);
  });

  it('the land says whose a settlement is where no one chose, and the choice overrides the land', () => {
    const land = (over: Record<string, number>, more = {}) => ({ land: { grass: 0, ...over }, wet: 0, riverM: 5000, stillM: 5000, slope: 0.02, reliefM: 30, ...more });
    expect(cultureOf(land({ desert: 0.6, grass: 0.4 }))).toBe('desert');
    expect(cultureOf(land({ steppe: 0.8 }))).toBe('nomad');
    expect(cultureOf(land({ rock: 0.4, grass: 0.6 }))).toBe('highland');
    expect(cultureOf(land({ grass: 1 }, { reliefM: 400 }))).toBe('highland');
    expect(cultureOf(land({ steppe: 0.3, grass: 0.7 }, { stillM: 200 }))).toBe('coast');
    expect(cultureOf(land({ grass: 0.6, forest: 0.4 }, { stillM: 200 }))).toBe('west');
    expect(cultureOf(undefined)).toBe('west');
    expect(styleOf(land({ desert: 0.9 }))).toEqual({ culture: 'desert', faith: 'mosque' });
    expect(styleOf(land({ desert: 0.9 }), undefined, 'church')).toEqual({ culture: 'desert', faith: 'church' });
    expect(styleOf(land({ forest: 1 }), 'nomad')).toEqual({ culture: 'nomad', faith: 'sky' });
  });
});

describe('local buildings', () => {
  it.each([
    ['west', 'house-lobby', 'wall'],
    ['coast', 'house-stairs', 'wall'],
    ['highland', 'house-chalet', 'wall-buttress'],
    ['desert', 'windcatcher', 'wall-adobe'],
  ] as const)('fits %s buildings within the old plans without shifting a wall', (culture, home, wall) => {
    const make = (kind: string): Building => ({ ...kindOf(kind)!.shape, id: kind, kind, x: 45, y: 32, rot: 1.1 });
    const house = make('house');
    const length = make('wall');
    const ruin = { ...house, state: 'ruin' as const };
    localBuildings([house, length, ruin], culture, () => 0);
    expect(house.kind).toBe(home);
    expect(house.w).toBeLessThanOrEqual(ruin.w);
    expect(house.d).toBeLessThanOrEqual(ruin.d);
    expect(ruin.kind).toBe('house');
    expect(length).toEqual({ ...make('wall'), kind: wall });
  });
});
