import { describe, expect, it } from 'vitest';
import { BIOMES } from '../core/planet';
import type { Building } from './buildings';
import { CAMP_NEED, CASTLE_NEED, chooseSite, chooseSites, survey, surroundings, type SiteEnv, type Water } from './site';

/*
 * A place is surveyed and a site chosen as a village's builders chose: level, dry, by water but
 * above it, apart from the next village.
 */

const s = { mx: 250, my: 250 };
/** Metres east and south of the place's corner. */
const m = (x: number, y: number): [number, number] => [(x - 100) * s.mx, (y - 100) * s.my];
const biome = (id: string) => BIOMES.findIndex((b) => b.id === id);

function env(over: Partial<SiteEnv> = {}): SiteEnv {
  return { frame: { x: 100, y: 100, w: 12, h: 12 }, scale: s, groundAt: () => 100, waterAt: () => 'dry', biomeAt: () => biome('grass'), rivers: [], roads: [], buildings: [], ...over };
}

describe('the site of a settlement', () => {
  it('is on level ground, not on the hillside', () => {
    // (the western half of the place rises a metre in five; the eastern is level)
    const sv = survey(env({ groundAt: (x, y) => 100 + Math.max(0, 1500 - m(x, y)[0]) * 0.2 }));
    const site = chooseSite(sv)!;
    expect(m(site.x, site.y)[0]).toBeGreaterThan(1600);
    expect(site.parts.level).toBeGreaterThan(-0.05);
  });

  it('is by the water, a few minutes off and above the flood; on a dead level plain it keeps back from the river', () => {
    // (a river 60 m broad running north to south 2 km east of the corner; the ground rising 3 m in 100 away from it)
    const river = (x: number, y: number): Water => (Math.abs(m(x, y)[0] - 2000) < 30 ? 'river' : 'dry');
    const rising = survey(env({ waterAt: river, groundAt: (x, y) => 100 + Math.abs(m(x, y)[0] - 2000) * 0.03 }));
    const site = chooseSite(rising)!;
    const off = Math.abs(m(site.x, site.y)[0] - 2000);
    expect(off).toBeGreaterThan(60);
    expect(off).toBeLessThan(330);
    expect(site.parts.flood).toBeGreaterThan(0);
    const level = chooseSite(survey(env({ waterAt: river })))!;
    expect(Math.abs(m(level.x, level.y)[0] - 2000)).toBeGreaterThan(400);
    // (and never in the water)
    expect(river(site.x, site.y)).toBe('dry');
  });

  it('comes close to a lake, though the lake is deep: the bank is not steep because the bed is', () => {
    // (a lake east of 2 km, its bed 40 m down; the land about it level)
    const lake = (x: number, y: number): Water => (m(x, y)[0] > 2000 ? 'still' : 'dry');
    const sv = survey(env({ waterAt: lake, groundAt: (x, y) => (m(x, y)[0] > 2000 ? 60 : 100 + (2000 - m(x, y)[0]) * 0.004) }));
    const site = chooseSite(sv)!;
    const off = 2000 - m(site.x, site.y)[0];
    expect(off).toBeGreaterThan(50);
    expect(off).toBeLessThan(260);
  });

  it('keeps apart from a settlement that is there, and is none where the place is water', () => {
    const first = chooseSite(survey(env()))!;
    const there: Building = { id: 'b', x: first.x, y: first.y, w: 9, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' };
    const second = chooseSite(survey(env({ buildings: [there] })))!;
    expect(Math.hypot(...m(second.x, second.y).map((v, i) => v - m(first.x, first.y)[i]))).toBeGreaterThanOrEqual(700);
    expect(chooseSite(survey(env({ waterAt: () => 'still' })))).toBeNull();
  });

  it('is by a road where there is one', () => {
    const road = { id: 'r', pts: [[100, 103], [112, 103]] as [number, number][], halfM: 3 };
    const site = chooseSite(survey(env({ roads: [road] })))!;
    expect(Math.abs(m(site.x, site.y)[1] - 750)).toBeLessThan(130);
  });

  it('offers several sites to choose among, the best first, apart from one another', () => {
    const river = (x: number, y: number): Water => (Math.abs(m(x, y)[0] - 2000) < 30 ? 'river' : 'dry');
    const sv = survey(env({ waterAt: river, groundAt: (x, y) => 100 + Math.abs(m(x, y)[0] - 2000) * 0.03 }));
    const sites = chooseSites(sv, undefined, '', 4);
    expect(sites.length).toBeGreaterThanOrEqual(3);
    expect(sites[0]).toEqual(chooseSite(sv));
    for (let i = 1; i < sites.length; i++) expect(sites[i].score).toBeLessThanOrEqual(sites[i - 1].score);
    for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) expect(Math.hypot(...m(sites[i].x, sites[i].y).map((v, k) => v - m(sites[j].x, sites[j].y)[k]))).toBeGreaterThanOrEqual(700);
  });

  it('tells what lies about a site: forest to the west, a lake to the east', () => {
    const sv = survey(env({ biomeAt: (x) => biome(m(x, 0)[0] < 1500 ? 'forest' : 'steppe'), waterAt: (x, y) => (m(x, y)[0] > 2100 ? 'still' : 'dry') }));
    const about = surroundings(sv, 100 + 1500 / s.mx, 106, 800);
    expect(about.land.forest).toBeGreaterThan(0.4);
    expect(about.land.steppe).toBeGreaterThan(0.2);
    expect(about.land.forest + about.land.steppe).toBeCloseTo(1, 5);
    expect(about.stillM).toBeGreaterThan(550);
    expect(about.stillM).toBeLessThan(650);
    expect(about.riverM).toBe(Infinity);
    expect(about.wet).toBeGreaterThan(0.02);
  });

  it('of a castle is on the height, where the place has one', () => {
    // (a hill 50 m high in the north-east of the place, falling a metre in ten)
    const hill = (x: number, y: number) => 100 + Math.max(0, 50 - Math.hypot(m(x, y)[0] - 2200, m(x, y)[1] - 800) / 10);
    const site = chooseSite(survey(env({ groundAt: hill })), CASTLE_NEED)!;
    expect(Math.hypot(m(site.x, site.y)[0] - 2200, m(site.x, site.y)[1] - 800)).toBeLessThan(150);
    expect(site.parts.high).toBeGreaterThan(1.5);
    // (a village asked for in the same place keeps to the level ground below)
    const village = chooseSite(survey(env({ groundAt: hill })))!;
    expect(Math.hypot(m(village.x, village.y)[0] - 2200, m(village.x, village.y)[1] - 800)).toBeGreaterThan(400);
  });

  it('of two armies\u2019 camps is on open ground, not in the forest', () => {
    // (the western half of the place is forest)
    const sv = survey(env({ biomeAt: (x, y) => biome(m(x, y)[0] < 1500 ? 'forest' : 'grass') }));
    const site = chooseSite(sv, CAMP_NEED)!;
    expect(m(site.x, site.y)[0]).toBeGreaterThan(1700);
    expect(site.parts.open).toBeGreaterThan(1);
  });
});
