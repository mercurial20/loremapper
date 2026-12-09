import { describe, expect, it } from 'vitest';
import { kindOf, type Building } from './buildings';
import { nearestOnRoad, onRoad, overlaps, type RoadLine } from './buildingRules';
import { planOf } from './plots';
import { planSettlement } from './planSettlement';
import { drawnGround, inOutlines, partsOf } from './territory';
import { planTown } from './town';
import { lineOf, planFields, type VillageEnv } from './village';

/*
 * A town is planned as a real small market town lies: a square in the middle, streets out of it,
 * houses wall to wall about the square and apart at the edge.
 */

const s = { mx: 244, my: 244 };
const m = (x: number, y: number): [number, number] => [(x - 500) * s.mx, (y - 500) * s.my];
const far = (b: { x: number; y: number }) => Math.hypot(...m(b.x, b.y));

function env(over: Partial<VillageEnv> = {}): VillageEnv {
  let n = 0;
  return {
    centre: [500, 500],
    scale: s,
    seed: 'town-1',
    groundAt: () => 100,
    wetAt: () => false,
    inPlace: (x, y) => Math.abs(m(x, y)[0]) < 1500 && Math.abs(m(x, y)[1]) < 1500,
    roads: [],
    buildings: [],
    newId: () => `id-${n++}`,
    // (a market town about its square, unless a test asks for another form or for the form the ground asks for)
    form: 'market',
    walls: false,
    ...over,
  };
}

describe('a town planned', () => {
  it('on level ground: a market square with its hall, the church and the town hall by it, some hundreds of houses, close in the middle and apart at the edge', () => {
    const t0 = Date.now();
    const plan = planTown(env())!;
    const ms = Date.now() - t0;
    expect(plan).not.toBeNull();
    const bs = plan.buildings;
    expect(bs.length).toBeGreaterThan(200);
    expect(bs.length).toBeLessThan(580);
    for (const kind of ['church', 'townhall', 'markethall', 'inn', 'fountain', 'stalls', 'guildhall', 'merchant', 'smithy', 'warehouse', 'stable', 'barracks', 'monastery', 'hospital', 'bakery']) expect(bs.some((b) => b.kind === kind)).toBe(true);
    // (the square: a quarter of a hectare, nothing on it but its hall and its well)
    const square = plan.plots.find((p) => p.use === 'square')!;
    expect(square.w * square.d).toBeGreaterThan(1800);
    expect(square.w * square.d).toBeLessThan(4200);
    const on = bs.filter((b) => overlaps(b, planOf(square), s, 0));
    expect([...new Set(on.map((b) => b.kind))].sort()).toEqual(['fountain', 'markethall', 'stalls']);
    // (the church and the town hall stand by it)
    for (const kind of ['church', 'townhall']) expect(far(bs.find((b) => b.kind === kind)!)).toBeLessThan(70);
    // (no building into another or on a street; they may stand wall to wall)
    const lines: RoadLine[] = plan.streets.map((st) => lineOf(st, s));
    let bad = 0;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) if (far(bs[i]) - far(bs[j]) < 40 && far(bs[j]) - far(bs[i]) < 40 && overlaps(bs[i], bs[j], s, 0)) bad++;
      if (onRoad(bs[i], lines, s)) bad++;
    }
    expect(bad).toBe(0);
    // (close in the middle: thirty houses to the hectare and more within 100 m of the square's middle; apart at the edge)
    const core = bs.filter((b) => far(b) < 100).length / ((Math.PI * 100 * 100) / 1e4);
    const rim = bs.filter((b) => far(b) > 250).length;
    const rimHa = (Math.PI * (Math.max(...bs.map(far)) ** 2 - 250 * 250)) / 1e4;
    expect(core).toBeGreaterThan(22);
    expect(core).toBeLessThan(60);
    expect(rim / rimHa).toBeLessThan(core / 3);
    // (houses in the middle are of two and three storeys; a plot there is narrow and a few metres deep)
    const town = bs.filter((b) => b.kind?.startsWith('townhouse') || b.kind === 'tenement');
    expect(town.length).toBeGreaterThan(40);
    expect(town.every((b) => b.storeys >= 2)).toBe(true);
    const yards = plan.plots.filter((p) => p.use === 'yard');
    expect(yards.length).toBeGreaterThan(40);
    const front = yards.reduce((sum, p) => sum + p.w, 0) / yards.length;
    expect(front).toBeGreaterThan(5);
    expect(front).toBeLessThan(11);
    // (no plot into another, none on a house that is not its own)
    let into = 0;
    for (let i = 0; i < plan.plots.length; i++) for (let j = i + 1; j < plan.plots.length; j++) if (plan.plots[i].use !== 'square' && plan.plots[j].use !== 'square' && overlaps(planOf(plan.plots[i]), planOf(plan.plots[j]), s, 0)) into++;
    expect(into).toBe(0);
    // (a street runs round the town from one street out of the square to the next: so most lanes end at a street, not blind)
    const ends = plan.streets.filter((st) => !st.main).map((st) => st.points[st.points.length - 1]);
    const met = ends.filter((p) => plan.streets.some((st) => st.points[st.points.length - 1] !== p && lineOf(st, s).pts.some((q) => Math.hypot((q[0] - p[0]) * s.mx, (q[1] - p[1]) * s.my) < 16))).length;
    expect(met).toBeGreaterThan(ends.length * 0.5);
    // (streets out of the square, and lanes: a score of them)
    expect(plan.streets.filter((st) => st.main).length).toBeGreaterThanOrEqual(3);
    expect(plan.streets.length).toBeGreaterThan(10);
    // (it has fields about it, beyond its houses)
    const strips = planFields(env(), plan, lines).strips;
    expect(strips.length).toBeGreaterThan(30);
    expect(strips.some((p) => bs.some((b: Building) => overlaps(planOf(p), b, s, 0)))).toBe(false);
    // (planned in a moment)
    expect(ms).toBeLessThan(4000);
  }, 60000);

  it('takes the form its ground asks for: a market street, a planned grid, a town about a bridge, a harbour town', () => {
    const land = (over: Record<string, number>) => ({ grass: 0, forest: 0, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0, ...over });
    const about = (stillM = Infinity, riverM = Infinity) => ({ land: land({ grass: 1 }), wet: 0, riverM, stillM, slope: 0.01, reliefM: 5 });
    // ---- a market street town: its square is its high street, long and narrow
    const street = planTown(env({ form: 'street' }))!;
    const long = street.plots.find((p) => p.use === 'square')!;
    expect(long.w).toBeGreaterThan(140);
    expect(long.d).toBeLessThan(30);
    expect(street.buildings.length).toBeGreaterThan(180);
    // ---- a planned town: every street by a line, and of two ways at right angles
    const grid = planTown(env({ form: 'grid' }))!;
    expect(grid.form).toBe('grid');
    expect(grid.streets.every((st) => st.points.length === 2)).toBe(true);
    const ways = new Set(grid.streets.map((st) => Math.round(((Math.atan2(m(...st.points[1])[1] - m(...st.points[0])[1], m(...st.points[1])[0] - m(...st.points[0])[0]) + 2 * Math.PI) % (Math.PI / 2)) * 20)));
    expect(ways.size).toBeLessThanOrEqual(2);
    expect(grid.streets.length).toBeGreaterThanOrEqual(12);
    expect(grid.buildings.length).toBeGreaterThan(220);
    // ---- by a river 40 m broad, 150 m south of the middle: a street over it, and houses on both banks
    const river = (x: number, y: number) => m(x, y)[1] > 150 && m(x, y)[1] < 190;
    const bridge = planTown(env({ wetAt: river, about: about(Infinity, 150), form: 'bridge' }))!;
    expect(bridge.form).toBe('bridge');
    expect(bridge.streets.some((st) => st.points.some((p) => m(...p)[1] < 150) && st.points.some((p) => m(...p)[1] > 190))).toBe(true);
    expect(bridge.buildings.filter((b) => m(b.x, b.y)[1] > 190).length).toBeGreaterThan(8);
    expect(bridge.buildings.filter((b) => m(b.x, b.y)[1] < 150).length).toBeGreaterThan(150);
    for (const b of bridge.buildings) expect(river(b.x, b.y)).toBe(false);
    // (the form the ground asks for, by itself: by a river that can be bridged, a bridge town most times)
    const forms = ['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => planTown(env({ seed, form: undefined, wetAt: river, about: about(Infinity, 150) }))!.form);
    expect(forms.filter((f) => f === 'bridge').length).toBeGreaterThanOrEqual(2);
    expect(forms.every((f) => f === 'bridge' || f === 'market')).toBe(true);
    // ---- by a lake (all the south is water from 170 m): a street along the shore, warehouses on it, boathouses
    const lake = (x: number, y: number) => m(x, y)[1] > 170;
    const harbour = planTown(env({ form: undefined, wetAt: lake, about: about(170) }))!;
    expect(harbour.form).toBe('harbour');
    const quay = harbour.streets.filter((st) => st.main && st.points.every((p) => 170 - m(...p)[1] > 8 && 170 - m(...p)[1] < 75));
    expect(quay.length).toBeGreaterThanOrEqual(1);
    expect(harbour.buildings.filter((b) => b.kind === 'warehouse').length).toBeGreaterThanOrEqual(3);
    expect(harbour.buildings.some((b) => b.kind === 'boathouse')).toBe(true);
    for (const b of harbour.buildings) expect(lake(b.x, b.y)).toBe(false);
    // (a city's harbour is as much longer: its quay and its warehouses)
    const port = planTown(env({ form: undefined, size: 'city', wetAt: (x, y) => m(x, y)[1] > 260, about: about(260), inPlace: (x, y) => Math.abs(m(x, y)[0]) < 2600 && Math.abs(m(x, y)[1]) < 2600 }))!;
    expect(port.form).toBe('harbour');
    expect(port.buildings.filter((b) => b.kind === 'warehouse').length).toBeGreaterThanOrEqual(7);
    for (const b of port.buildings) expect(m(b.x, b.y)[1]).toBeLessThan(260);
  }, 60000);

  it('tells it lived by a harbour only where it has one: a market town with the sea beyond its fields lived by something else', () => {
    const land = { grass: 1, forest: 0, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0 };
    // (the sea 380 m south: near enough to draw its history, too far for its streets to come down to it, as a market town)
    const sea = (x: number, y: number) => m(x, y)[1] > 380;
    let told = 0;
    for (let k = 0; k < 12; k++) {
      const plan = planTown(env({ seed: `town-sea-${k}`, wetAt: sea, about: { land, wet: 0, riverM: Infinity, stillM: 380, slope: 0.01, reliefM: 5 } }))!;
      expect(plan.history?.cause).not.toBe('harbour');
      if (plan.history) told++;
    }
    expect(told).toBe(12);
    // (and a harbour town may)
    const causes = Array.from({ length: 12 }, (_, k) => planTown(env({ seed: `town-sea-${k}`, form: undefined, wetAt: (x: number, y: number) => m(x, y)[1] > 240, about: { land, wet: 0, riverM: Infinity, stillM: 240, slope: 0.01, reliefM: 5 } }))!.history?.cause);
    expect(causes).toContain('harbour');
  });

  it('by the sea: the square a block from the shore, a quay along the waterfront with its wharf, piers, crane, customs house, warehouses, a shipwright\u2019s yard and merchants\u2019 houses', () => {
    const land = { grass: 1, forest: 0, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0 };
    // (all the south is water from 240 m: the town is asked for well inland of it, and comes down to the shore)
    const SHORE = 240;
    const sea = (x: number, y: number) => m(x, y)[1] > SHORE;
    const plan = planTown(env({ form: undefined, wetAt: sea, about: { land, wet: 0, riverM: Infinity, stillM: SHORE, slope: 0.01, reliefM: 5 } }))!;
    expect(plan.form).toBe('harbour');
    const back = (p: { x: number; y: number }) => SHORE - m(p.x, p.y)[1];
    // (its market square stands a block back from the water)
    const square = plan.plots.find((p) => p.use === 'square')!;
    expect(back(square)).toBeGreaterThan(40);
    expect(back(square)).toBeLessThan(140);
    // (the quay: main streets along the shore, 8 to 75 m from it, 300 m and more of them)
    const quays = plan.streets.filter((st) => st.main && st.points.every((p) => SHORE - m(...p)[1] > 8 && SHORE - m(...p)[1] < 75));
    let quayM = 0;
    for (const st of quays) for (let i = 1; i < st.points.length; i++) quayM += Math.hypot(m(...st.points[i])[0] - m(...st.points[i - 1])[0], m(...st.points[i])[1] - m(...st.points[i - 1])[1]);
    expect(quayM).toBeGreaterThan(300);
    // (the wharf: paved ground between the quay and the water; piers out over the water)
    const wharf = plan.plots.filter((p) => p !== square && p.use === 'square' && back(p) < 30);
    expect(wharf.length).toBeGreaterThanOrEqual(6);
    for (const p of wharf) expect(back(p)).toBeGreaterThan(0);
    const piers = plan.plots.filter((p) => p.use === 'jetty' && back(p) < 0 && Math.max(p.w, p.d) >= 28);
    expect(piers.length).toBeGreaterThanOrEqual(2);
    // (what a harbour has: one crane at the water, one customs house, warehouses behind the quay, a shipwright\u2019s shed, merchants)
    const of = (kind: string) => plan.buildings.filter((b) => b.kind === kind);
    expect(of('crane').length).toBe(1);
    expect(back(of('crane')[0])).toBeLessThan(22);
    expect(of('customs').length).toBe(1);
    expect(back(of('customs')[0])).toBeLessThan(70);
    expect(of('warehouse').filter((b) => back(b) < 80).length).toBeGreaterThanOrEqual(4);
    expect(of('shipyard').length).toBe(1);
    expect(back(of('shipyard')[0])).toBeLessThan(40);
    expect(of('merchant').length).toBeGreaterThanOrEqual(2);
    // (nothing stands in the water but the piers, and no building on the wharf\u2019s paving but the crane and the stalls)
    for (const b of plan.buildings) expect(sea(b.x, b.y)).toBe(false);
    // (the town lies along the shore: more of it to the sides than inland)
    const xs = plan.buildings.map((b) => m(b.x, b.y)[0]);
    const deep = Math.max(...plan.buildings.map(back));
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(deep);
  }, 60000);

  it('grows by the history it was given before it was built (a world generator\u2019s town), if it is of its size', () => {
    const given = { founded: 'planted' as const, steps: [{ to: 'town' as const, tempo: 'leap' as const }, { to: 'city' as const, tempo: 'slow' as const }], cause: 'lord' as const, walls: [{ stage: 'town' as const, wall: 'standing' as const }], boomed: false };
    expect(planTown(env({ size: 'city', history: given, seed: 'given-1' }))!.history).toEqual(given);
    // (not of its size: its own)
    expect(planTown(env({ size: 'town', history: given, seed: 'given-1' }))!.history?.steps.length).toBe(1);
  }, 60000);

  it('a town above a steep shore (25 %, the sea 220 m below its middle) has a stepped street down to it and its harbour there', () => {
    const sea = (x: number, y: number) => m(x, y)[1] > 220;
    for (const seed of ['steep-shore-a', 'steep-shore-b']) {
      const plan = planTown(env({ seed, groundAt: (x, y) => 100 - 0.25 * m(x, y)[1], wetAt: sea, walls: false, form: undefined }))!;
      // (a street reaches the shore, and a quay runs along it)
      expect(plan.streets.some((st) => st.main && st.points.some((p) => m(...p)[1] > 205))).toBe(true);
      expect(plan.buildings.filter((b) => b.kind === 'warehouse' && m(b.x, b.y)[1] > 150).length).toBeGreaterThanOrEqual(2);
    }
  }, 60000);

  it('keeps to the parts marked for it by hand: its castle at the citadel marked, its wall along the line drawn, its harbour on the shore marked', () => {
    const w = (u: number, v: number): [number, number] => [500 + u / s.mx, 500 + v / s.my];
    const drawn = (marks: object) => ({ parts: [], fields: [], fieldsAt: () => true, ...marks });
    // (a citadel 320 m east of the square: the castle within 60 m of it, with a lane down to the town)
    const keep = planTown(env({ seed: 'marked-citadel', drawn: drawn({ citadel: w(320, -60) }) }))!;
    const castles = keep.buildings.filter((b) => b.kind === 'castle');
    expect(castles.length).toBe(1);
    expect(Math.hypot(m(castles[0].x, castles[0].y)[0] - 320, m(castles[0].x, castles[0].y)[1] + 60)).toBeLessThan(60);
    // (a wall drawn as a long box, 900 by 500 m: its pieces along that line, gates where streets go through)
    const box = [w(-450, -250), w(450, -250), w(450, 250), w(-450, 250)];
    const walled = planTown(env({ seed: 'marked-wall', drawn: drawn({ wall: box }) }))!;
    const pieces = walled.buildings.filter((b) => b.kind === 'wall' || b.kind === 'tower' || b.kind === 'roundtower' || b.kind === 'gatehouse');
    expect(pieces.length).toBeGreaterThan(30);
    const offLine = (b: Building) => {
      const [u, v] = m(b.x, b.y);
      return Math.min(Math.abs(Math.abs(u) - 450) + Math.max(0, Math.abs(v) - 250), Math.abs(Math.abs(v) - 250) + Math.max(0, Math.abs(u) - 450));
    };
    expect(pieces.filter((b) => offLine(b) < 25).length / pieces.length).toBeGreaterThan(0.85);
    expect(walled.buildings.filter((b) => b.kind === 'gatehouse').length).toBeGreaterThanOrEqual(2);
    // (the sea to the south and a lake to the north, the lake the nearer: the harbour marked on the sea has the quay there)
    const wet = (x: number, y: number) => m(x, y)[1] > 330 || Math.hypot(m(x, y)[0], m(x, y)[1] + 260) < 90;
    const port = planTown(env({ seed: 'marked-harbour', wetAt: wet, form: undefined, drawn: drawn({ harbour: w(60, 330) }) }))!;
    expect(port.buildings.filter((b) => b.kind === 'warehouse' && m(b.x, b.y)[1] > 200).length).toBeGreaterThanOrEqual(2);
  }, 90000);

  it('whose middle and citadel are marked off the built ground drawn, near it, has its square at the mark joined to its ground and its castle at the citadel; a middle marked far off is told', () => {
    // (as the user drew it: two outlines meeting at a corner, the middle and the citadel marked in the notch between them, some 200 m off)
    const S = { mx: 10, my: 10 };
    const M = (x: number, y: number): [number, number] => [(x - 500) * S.mx, (y - 500) * S.my];
    const built: [number, number][][] = [
      [[380, 470], [480, 440], [520, 520], [430, 580]],
      [[500, 560], [600, 540], [620, 640], [520, 650]],
    ];
    const within = (x: number, y: number) => x > 0 && y > 0 && x < 1000 && y < 1000;
    const centre: [number, number] = [505, 470];
    const citadel: [number, number] = [505, 445];
    const ground = drawnGround({ built, fields: [], centre, citadel }, S, within, () => true);
    expect(ground.away).toBeUndefined();
    const plan = planTown(env({ scale: S, centre, size: 'city', seed: 'marked-off', inPlace: ground.inPlace, drawn: ground }))!;
    expect(plan).not.toBeNull();
    const near = (b: { x: number; y: number }, p: [number, number]) => Math.hypot(...M(b.x, b.y).map((v, i) => v - M(...p)[i]));
    expect(near(plan.plots.find((q) => q.use === 'square')!, centre)).toBeLessThan(15);
    expect(near(plan.buildings.find((b) => b.kind === 'castle')!, citadel)).toBeLessThan(60);
    // (and the town is built over both outlines, not only about its square)
    for (const o of built) expect(plan.buildings.filter((b) => inOutlines([o], b.x, b.y)).length).toBeGreaterThan(300);
    // (a middle marked 800 m off: not joined, and the planner is told so)
    expect(drawnGround({ built, fields: [], centre: [505, 380] }, S, within, () => true).away).toBe('centre');
  }, 90000);

  it('a town on a hillside of 35 % is built in terraces: streets along the slope one above the next, houses on them, stairs between', () => {
    const plan = planTown(env({ seed: 'terraces', groundAt: (x, y) => 100 - 0.35 * m(x, y)[1], walls: false }))!;
    expect(plan.buildings.length).toBeGreaterThan(300);
    // (the streets run along the slope: most of their length within 25 degrees of level)
    let along = 0;
    let all = 0;
    for (const st of plan.streets)
      for (let i = 1; i < st.points.length; i++) {
        const [u0, v0] = m(...st.points[i - 1]);
        const [u1, v1] = m(...st.points[i]);
        const len = Math.hypot(u1 - u0, v1 - v0);
        all += len;
        if (Math.abs(v1 - v0) < len * Math.sin((25 * Math.PI) / 180)) along += len;
      }
    expect(along / all).toBeGreaterThan(0.6);
    // (and stairs straight up between them)
    expect(plan.streets.filter((st) => st.points.length === 2 && Math.abs(m(...st.points[1])[1] - m(...st.points[0])[1]) > 20).length).toBeGreaterThan(5);
  }, 60000);

  it('a city by a river too broad for a market town to bridge (220 m) spans it as often as not, with a quarter of its own across the bridge; a market town keeps to its bank', () => {
    const wet = (x: number, y: number) => Math.abs(m(x, y)[1] - 200) < 110;
    const across = (size: 'town' | 'city') => {
      let spans = 0;
      for (let i = 0; i < 6; i++) {
        const plan = planTown(env({ size, seed: `span-${size}-${i}`, form: undefined, wetAt: wet, walls: false }))!;
        // (houses across: a windmill on the far bank's rise is no quarter)
        const far = plan.buildings.filter((b) => m(b.x, b.y)[1] > 320 && b.kind !== 'windmill');
        if (far.length >= (size === 'city' ? 60 : 1)) spans++;
      }
      return spans;
    };
    expect(across('city')).toBeGreaterThanOrEqual(2);
    expect(across('town')).toBe(0);
  }, 60000);

  it('has a wall about it: towers at its corners, a gatehouse where a street goes through, a castle; lanes end at it, houses stand within and a few without', () => {
    const plan = planTown(env({ walls: true }))!;
    const bs = plan.buildings;
    const count = (kind: string) => bs.filter((b) => b.kind === kind).length;
    expect(count('wall')).toBeGreaterThan(18);
    expect(count('tower') + count('roundtower')).toBeGreaterThan(16);
    expect(count('roundtower')).toBeGreaterThan(6);
    expect(count('gatehouse')).toBeGreaterThanOrEqual(3);
    expect(count('gatehouse')).toBeLessThanOrEqual(5);
    expect(count('castle')).toBe(1);
    // (the wall runs some 240 m from the middle, a kilometre and a half round: nearer on one side and farther on the
    // other, an oval, its middle off the market)
    const walls = bs.filter((b) => b.kind === 'wall');
    for (const w of walls) expect(far(w) / 240).toBeGreaterThan(0.6);
    for (const w of walls) expect(far(w) / 240).toBeLessThan(1.6);
    const round = walls.reduce((sum, w) => sum + w.w, 0);
    expect(round).toBeGreaterThan(1100);
    expect(round).toBeLessThan(1700);
    // (a gatehouse stands on a street out of the square; no other building on a street, none into another)
    const lines: RoadLine[] = plan.streets.map((st) => lineOf(st, s));
    for (const g of bs.filter((b) => b.kind === 'gatehouse')) expect(onRoad(g, lines.filter((_, i) => plan.streets[i].main), s)).toBe(true);
    let bad = 0;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) if (Math.abs(far(bs[i]) - far(bs[j])) < 80 && overlaps(bs[i], bs[j], s, 0)) bad++;
      if (bs[i].kind !== 'gatehouse' && onRoad(bs[i], lines, s)) bad++;
    }
    expect(bad).toBe(0);
    // (a lane does not go through the wall: no length of wall and no tower stands on one, as counted above)
    // (most houses stand within the wall, some without: its suburbs)
    const houses = bs.filter((b) => !['wall', 'tower', 'roundtower', 'gatehouse', 'castle'].includes(b.kind ?? ''));
    const within = houses.filter((b) => far(b) < 240).length;
    expect(within).toBeGreaterThan(houses.length * 0.6);
    expect(houses.length - within).toBeGreaterThan(10);
    // (by a river 60 m off, the wall is drawn in to the bank and none stands in the water)
    const river = (x: number, y: number) => m(x, y)[1] > 160;
    const by = planTown(env({ walls: true, wetAt: river }))!;
    for (const b of by.buildings) expect(river(b.x, b.y)).toBe(false);
    expect(by.buildings.filter((b) => b.kind === 'wall').length).toBeGreaterThan(14);
  }, 60000);

  it('has suburbs before its gates: a street of houses past the wall, an inn by the gate, a chapel in a large one; and a gate where a road that was there goes through the wall', () => {
    // (of five walled towns: how far their houses reach past the wall)
    let withSuburb = 0;
    let withInn = 0;
    let withChapel = 0;
    for (const seed of ['sub-1', 'sub-2', 'sub-3', 'sub-4', 'sub-5']) {
      const plan = planTown(env({ seed, walls: true }))!;
      const wallM = Math.max(...plan.buildings.filter((b) => b.kind === 'wall' || b.kind === 'tower' || b.kind === 'gatehouse').map(far));
      const gates = plan.buildings.filter((b) => b.kind === 'gatehouse');
      expect(gates.length).toBeGreaterThanOrEqual(2);
      const gateBy = (b: { x: number; y: number }) => gates.slice().sort((g, h) => Math.hypot((g.x - b.x) * s.mx, (g.y - b.y) * s.my) - Math.hypot((h.x - b.x) * s.mx, (h.y - b.y) * s.my))[0];
      const toGate = (b: { x: number; y: number }) => Math.hypot((gateBy(b).x - b.x) * s.mx, (gateBy(b).y - b.y) * s.my);
      // (a house past the wall: farther from the middle than the wall's farthest corner, or, by a gate, than the gate)
      const without = plan.buildings.filter((b) => (!b.kind || b.kind.startsWith('house') || b.kind === 'inn' || b.kind === 'chapel' || b.kind === 'smithy') && toGate(b) > 14 && (far(b) > wallM + 10 || (toGate(b) < 150 && far(b) > far(gateBy(b)) + 10)));
      if (without.length >= 15 && Math.max(...without.map(toGate)) > 110) withSuburb++;
      if (without.some((b) => b.kind === 'inn' && toGate(b) < 110)) withInn++;
      if (without.some((b) => b.kind === 'chapel')) withChapel++;
      // (every house past the wall stands by a street: within 40 m of one)
      const lines = plan.streets.map((st) => lineOf(st, s));
      for (const b of without) expect(lines.some((line) => (nearestOnRoad(line, s, b.x, b.y, 40)?.d ?? 99) <= 40)).toBe(true);
    }
    expect(withSuburb).toBeGreaterThanOrEqual(4);
    expect(withInn).toBeGreaterThanOrEqual(3);
    expect(withChapel).toBeGreaterThanOrEqual(1);
    // (an old road east to west 150 m south of the middle goes through the wall twice: a gatehouse on it each time)
    const road: RoadLine = { id: 'old', pts: Array.from({ length: 141 }, (_, i): [number, number] => [500 + (i * 10 - 700) / s.mx, 500 + 150 / s.my]), halfM: 3 };
    const by = planTown(env({ seed: 'sub-1', form: 'market', walls: true, roads: [road] }))!;
    const onRoadGates = by.buildings.filter((b) => b.kind === 'gatehouse' && Math.abs(m(b.x, b.y)[1] - 150) < 12);
    expect(onRoadGates.some((b) => m(b.x, b.y)[0] > 60)).toBe(true);
    expect(onRoadGates.some((b) => m(b.x, b.y)[0] < -60)).toBe(true);
  }, 60000);

  it('has a new town: a suburb walled in its turn, its wall sprung from the old wall\u2019s towers, the old gate within, a gate of its own, no wall built twice, no field within', () => {
    for (const [size, seed] of [['town', 'new-1'], ['town', 'new-2'], ['city', 'new-3']] as const) {
      const e = env({ seed, size, walls: true, newTown: true, inPlace: (x, y) => Math.abs(m(x, y)[0]) < 2600 && Math.abs(m(x, y)[1]) < 2600 });
      const plan = planTown(e)!;
      const plain = planTown(env({ seed, size, walls: true, newTown: false, inPlace: e.inPlace }))!;
      // (the new town's ground is told with the fields, which keep out of it)
      const keep = plan.fields.keepOut![0];
      expect(plain.fields.keepOut).toBeUndefined();
      const within = (x: number, y: number) => {
        let inside = false;
        for (let i = 0, j = keep.length - 1; i < keep.length; j = i++) if (keep[i][1] > y !== keep[j][1] > y && x < ((keep[j][0] - keep[i][0]) * (y - keep[i][1])) / (keep[j][1] - keep[i][1]) + keep[i][0]) inside = !inside;
        return inside;
      };
      const of = (p: typeof plan, ...kinds: string[]) => p.buildings.filter((b) => kinds.includes(b.kind ?? ''));
      // (twenty-five buildings and more within it, an inn and a house of prayer among them)
      const inNew = plan.buildings.filter((b) => !['wall', 'tower', 'roundtower', 'gatehouse'].includes(b.kind ?? '') && within(b.x, b.y));
      expect(inNew.length).toBeGreaterThanOrEqual(25);
      // (its inn by the old gate it is entered by: within it, or at its edge there)
      const nearNew = plan.buildings.filter((b) => b.kind === 'inn' && keep.some((p, i) => { const q = keep[(i + 1) % keep.length]; const [pu, pv] = m(...p); const [qu, qv] = m(...q); const [bu, bv] = m(b.x, b.y); const t = Math.max(0, Math.min(1, ((bu - pu) * (qu - pu) + (bv - pv) * (qv - pv)) / ((qu - pu) ** 2 + (qv - pv) ** 2 || 1))); return Math.hypot(bu - pu - (qu - pu) * t, bv - pv - (qv - pv) * t) < 30; }));
      expect(inNew.some((b) => b.kind === 'inn') || nearNew.length > 0).toBe(true);
      expect(inNew.some((b) => b.kind === 'chapel')).toBe(true);
      // (it has more wall and towers than the same town without, and one gate more or two: its own, past the old one)
      expect(of(plan, 'wall').length).toBeGreaterThan(of(plain, 'wall').length + 3);
      expect(of(plan, 'tower', 'roundtower').length).toBeGreaterThan(of(plain, 'tower', 'roundtower').length + 3);
      const wallM = Math.max(...of(plain, 'wall', 'tower', 'roundtower', 'gatehouse').map(far));
      expect(of(plan, 'gatehouse').some((b) => far(b) > wallM + 80)).toBe(true);
      // (no length of wall and no tower stands twice where the two walls are one)
      const walls = of(plan, 'wall');
      for (let i = 0; i < walls.length; i++) for (let j = i + 1; j < walls.length; j++) expect(Math.hypot((walls[i].x - walls[j].x) * s.mx, (walls[i].y - walls[j].y) * s.my)).toBeGreaterThan(6);
      const towers = of(plan, 'tower', 'roundtower', 'gatehouse');
      for (let i = 0; i < towers.length; i++) for (let j = i + 1; j < towers.length; j++) expect(Math.hypot((towers[i].x - towers[j].x) * s.mx, (towers[i].y - towers[j].y) * s.my)).toBeGreaterThan(14);
      // (no strip of the fields lies within the new wall)
      const fields = planFields(e, plan, plan.streets.map((st) => lineOf(st, s)));
      expect(fields.strips.length).toBeGreaterThan(50);
      for (const q of fields.strips) expect(within(q.x, q.y)).toBe(false);
    }
  }, 60000);

  it('is not finished: of its plain houses a few are being built, more of them at its edge, a few are ruins, and a lot here and there lies empty; what it has one of stands whole', () => {
    let sites = 0;
    let ruins = 0;
    let empty = 0;
    let houses = 0;
    const outOf = { site: 0, all: 0 };
    for (const seed of ['un-1', 'un-2', 'un-3', 'un-4']) {
      const e = env({ seed, form: undefined, walls: undefined });
      const plan = planSettlement('town', e)!;
      const bare = planTown(env({ seed, form: undefined, walls: undefined }))!;
      const plain = (b: Building) => !b.kind || b.kind.startsWith('house') || b.kind.startsWith('townhouse') || b.kind === 'cottage';
      for (const b of plan.buildings) {
        if (!b.state) continue;
        // (only a plain house is so)
        expect(plain(b)).toBe(true);
        if (b.state === 'site') sites++;
        else ruins++;
      }
      houses += plan.buildings.filter(plain).length;
      // (how far out the houses in building stand, beside all the houses)
      const fars = plan.buildings.filter(plain).map(far).sort((a, b) => a - b);
      const mid = fars[Math.floor(fars.length / 2)];
      outOf.all += plan.buildings.filter((b) => plain(b) && far(b) > mid).length / Math.max(1, fars.length);
      outOf.site += plan.buildings.filter((b) => b.state === 'site' && far(b) > mid).length;
      // (an empty lot: a house of the town's plan that is not built, and no plot is left that was that house's)
      const ids = new Set(plan.buildings.map((b) => b.id));
      empty += bare.buildings.filter((b) => !ids.has(b.id)).length;
      for (const p of plan.plots) if (p.house) expect(ids.has(p.house)).toBe(true);
    }
    // (of some 1600 houses: one to four in a hundred in building, a few in a thousand ruined, one or two in a hundred lots empty)
    expect(houses).toBeGreaterThan(1000);
    expect(sites / houses).toBeGreaterThan(0.008);
    expect(sites / houses).toBeLessThan(0.045);
    expect(ruins / houses).toBeGreaterThan(0.002);
    expect(ruins / houses).toBeLessThan(0.02);
    expect(empty / houses).toBeGreaterThan(0.005);
    expect(empty / houses).toBeLessThan(0.03);
    // (more of the houses in building stand in the outer half than in the inner)
    expect(outOf.site / sites).toBeGreaterThan(0.5);
  }, 60000);

  it('by broad water: the wall ends at the shore and the waterfront is open; towers stand evenly; what the town builds stands by a street, none past the river', () => {
    // (a river 120 m broad, its near bank 150 m south of the square)
    const river = (x: number, y: number) => m(x, y)[1] > 150 && m(x, y)[1] < 270;
    for (const size of ['town', 'city'] as const) {
      const plan = planTown(env({ size, walls: true, wetAt: river, inPlace: (x, y) => far({ x, y }) < 2400 }))!;
      const bs = plan.buildings;
      const towers = bs.filter((b) => ['tower', 'roundtower', 'gatehouse'].includes(b.kind ?? '')).map((b) => m(b.x, b.y));
      expect(towers.length).toBeGreaterThan(8);
      // (no wall and no tower along the bank, but the towers the wall ends in: the bank between them is the town's)
      const along = [...towers, ...bs.filter((b) => b.kind === 'wall').map((b) => m(b.x, b.y))].filter(([u, v]) => v > 100 && Math.abs(u) < 100);
      expect(along.length).toBe(0);
      expect(towers.filter(([, v]) => v > 120 && v <= 150).length).toBeGreaterThanOrEqual(2);
      // (a tower's nearest neighbour is neither on top of it nor far off)
      for (const [u, v] of towers) {
        const next = Math.min(...towers.filter((q) => q[0] !== u || q[1] !== v).map((q) => Math.hypot(q[0] - u, q[1] - v)));
        expect(next).toBeGreaterThan(22);
        expect(next).toBeLessThan(80);
      }
      // (nothing of the town's own stands past the river, where no street of it goes)
      const own = bs.filter((b) => ['church', 'chapel', 'monastery', 'hospital', 'barracks', 'stable', 'inn', 'guildhall'].includes(b.kind ?? ''));
      expect(own.length).toBeGreaterThan(2);
      for (const b of own) expect(m(b.x, b.y)[1]).toBeLessThan(150);
      for (const b of bs) expect(river(b.x, b.y)).toBe(false);
    }
  });

  it('has its country: hamlets of its own at the edge of its fields, each with its road to the town, and a grange of barns and granaries by a road out of it', () => {
    const big = (x: number, y: number) => far({ x, y }) < 2400;
    for (const [size, least] of [['town', 1], ['city', 2]] as const) {
      const e = env({ size, inPlace: big, seed: `country-${size}` });
      const plan = planSettlement('town', e)!;
      const hamlets = plan.hamlets ?? [];
      expect(hamlets.length).toBeGreaterThanOrEqual(least);
      for (const [x, y] of hamlets) {
        // (a village: a dozen houses and more about it, out at the fields' edge)
        expect(far({ x, y })).toBeGreaterThan(plan.fields.rM * 0.5);
        expect(plan.buildings.filter((b) => Math.hypot((b.x - x) * s.mx, (b.y - y) * s.my) < 250).length).toBeGreaterThan(12);
      }
      // (the grange: a great barn, granaries by it)
      const barns = plan.buildings.filter((b) => b.kind === 'barn' && b.w >= 24);
      expect(barns.length).toBeGreaterThanOrEqual(1);
      for (const barn of barns) expect(plan.buildings.filter((b) => b.kind === 'granary' && Math.hypot((b.x - barn.x) * s.mx, (b.y - barn.y) * s.my) < 40).length).toBeGreaterThanOrEqual(1);
    }
  }, 60000);

  it('built alone, as the user may ask, has no fields, farmsteads, hamlets or granges about it', () => {
    const big = (x: number, y: number) => far({ x, y }) < 2400;
    const e = env({ size: 'city', inPlace: big, seed: 'country-city', country: false });
    const plan = planSettlement('town', e)!;
    expect(plan.hamlets ?? []).toHaveLength(0);
    expect(plan.steads ?? []).toHaveLength(0);
    expect(plan.buildings.filter((b) => b.kind === 'barn' && b.w >= 24)).toHaveLength(0);
    expect(planFields(e, plan, plan.streets.map((st) => lineOf(st, s))).strips).toHaveLength(0);
    // (the town itself as it is with them)
    expect(plan.buildings.length).toBeGreaterThan(400);
  }, 60000);

  it('has farmsteads among its fields: a few to a town, more to a city, each a house with its barn by a track to the town, the fields laid about them', () => {
    const big = (x: number, y: number) => far({ x, y }) < 2400;
    for (const [size, least] of [['town', 3], ['city', 5]] as const) {
      const e = env({ size, inPlace: big });
      const plan = planSettlement('town', e)!;
      const steads = plan.steads ?? [];
      expect(steads.length).toBeGreaterThanOrEqual(least);
      // (the town's own: not its farms', its hamlets' or its granges')
      const town = plan.buildings.filter((b) => b.kind !== 'barn' && b.kind !== 'granary' && ![...steads, ...(plan.hamlets ?? [])].some((p) => Math.hypot((p[0] - b.x) * s.mx, (p[1] - b.y) * s.my) < (steads.includes(p) ? 90 : 300)));
      const reach = Math.max(...town.map(far));
      for (const [x, y] of steads) {
        // (out among the fields: past the town's last house, within the fields' round, apart from the next)
        expect(far({ x, y })).toBeGreaterThan(reach + 100);
        expect(far({ x, y })).toBeLessThan(plan.fields.rM);
        const own = plan.buildings.filter((b) => Math.hypot((b.x - x) * s.mx, (b.y - y) * s.my) < 90);
        expect(own.some((b) => b.kind === 'farmhouse' || b.kind === 'longhouse')).toBe(true);
        expect(own.length).toBeGreaterThanOrEqual(3);
        for (const [ox, oy] of steads) if (ox !== x || oy !== y) expect(Math.hypot((ox - x) * s.mx, (oy - y) * s.my)).toBeGreaterThan(200);
        // (a way leads to it: a track ends within its yard's reach)
        expect(plan.streets.some((st) => st.points.some((p) => Math.hypot((p[0] - x) * s.mx, (p[1] - y) * s.my) < 60))).toBe(true);
      }
      // (the fields are laid about them: no strip under a farm's building)
      const strips = planFields(e, plan, plan.streets.map((st) => lineOf(st, s))).strips;
      expect(strips.length).toBeGreaterThan(40);
      for (const [x, y] of steads) {
        const own = plan.buildings.filter((b) => Math.hypot((b.x - x) * s.mx, (b.y - y) * s.my) < 90);
        for (const b of own) for (const q of strips) if (Math.hypot((q.x - b.x) * s.mx, (q.y - b.y) * s.my) < 200) expect(overlaps(b, planOf(q), s, 0)).toBe(false);
        // (and it has fields of its own about it: a farmstead stood among a town's fields to work them)
        expect(strips.filter((q) => Math.hypot((q.x - x) * s.mx, (q.y - y) * s.my) < 160).length).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('is as large as it is asked to be: a city of about a thousand buildings, a great city of two thousand and more, each with its parishes', () => {
    const big = (x: number, y: number) => Math.abs(m(x, y)[0]) < 2600 && Math.abs(m(x, y)[1]) < 2600;
    const town = planTown(env({ walls: true }))!;
    const t0 = Date.now();
    const city = planTown(env({ size: 'city', walls: true, inPlace: big }))!;
    const great = planTown(env({ size: 'metropolis', walls: true, inPlace: big }))!;
    const t2 = Date.now();
    const count = (p: typeof city, kind: string) => p.buildings.filter((b) => b.kind === kind).length;
    expect(city.buildings.length).toBeGreaterThan(town.buildings.length * 1.8);
    expect(city.buildings.length).toBeGreaterThan(750);
    expect(great.buildings.length).toBeGreaterThan(1700);
    // (more ways out, each through a gate; parishes with their churches; more of the great buildings)
    expect(count(city, 'gatehouse')).toBeGreaterThanOrEqual(5);
    expect(count(great, 'gatehouse')).toBeGreaterThanOrEqual(6);
    expect(count(city, 'church') + count(city, 'chapel')).toBeGreaterThanOrEqual(3);
    expect(count(great, 'church') + count(great, 'chapel')).toBeGreaterThanOrEqual(5);
    expect(count(great, 'barracks')).toBeGreaterThanOrEqual(2);
    expect(great.plots.filter((p) => p.use === 'square').length).toBeGreaterThanOrEqual(4);
    // (the larger the town the closer it is built: how much of the ground about its middle is under roofs, and how few gardens it keeps there)
    const cover = (p: typeof city, r: number) => p.buildings.filter((b) => far(b) < r).reduce((sum, b) => sum + b.w * b.d, 0) / (Math.PI * r * r);
    const gardens = (p: typeof city, r: number) => p.plots.filter((q) => q.use === 'garden' && far(q) < r).length / Math.max(1, p.buildings.filter((b) => far(b) < r).length);
    expect(cover(great, 200)).toBeGreaterThan(cover(town, 200) * 1.25);
    expect(cover(great, 200)).toBeGreaterThan(0.3);
    expect(gardens(great, 300)).toBeLessThan(0.03);
    expect(gardens(town, 300)).toBeGreaterThan(gardens(great, 300) * 2);
    // (a great city has two walls, the old town's within the city's; and quarters: thatch among its tiles, slate over its merchants)
    const walls = great.buildings.filter((b) => b.kind === 'wall').map(far);
    expect(walls.filter((d) => d < 340).length).toBeGreaterThan(15);
    expect(walls.filter((d) => d > 420).length).toBeGreaterThan(30);
    const covers = new Set(great.buildings.filter((b) => !b.kind && far(b) > 150 && far(b) < 460).map((b) => b.cover));
    expect(covers.size).toBeGreaterThanOrEqual(3);
    expect(count(great, 'merchant')).toBeGreaterThan(count(town, 'merchant') + 5);
    // (its wall is as much longer)
    const round = (p: typeof city) => p.buildings.filter((b) => b.kind === 'wall').reduce((sum, w) => sum + w.w, 0);
    expect(round(great)).toBeGreaterThan(round(town) * 2.4);
    // (no building into another, in the great city either)
    const bs = great.buildings;
    let bad = 0;
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) if (Math.abs(bs[i].x - bs[j].x) * s.mx < 45 && Math.abs(bs[i].y - bs[j].y) * s.my < 45 && overlaps(bs[i], bs[j], s, 0)) bad++;
    expect(bad).toBe(0);
    // (planned in seconds)
    expect(t2 - t0).toBeLessThan(20000);
  }, 60000);

  it('is the same town for the same seed, lies along a road that is there, and is not planned in water', () => {
    const a = planTown(env())!;
    const b = planTown(env())!;
    expect(a.buildings.map((x) => [x.x, x.y])).toEqual(b.buildings.map((x) => [x.x, x.y]));
    // (a road running east to west 150 m north of the middle: the square's long side lies along it, and a street reaches it)
    const road: RoadLine = { id: 'old', pts: Array.from({ length: 141 }, (_, i): [number, number] => [500 + (i * 10 - 700) / s.mx, 500 - 150 / s.my]), halfM: 3 };
    const by = planTown(env({ roads: [road] }))!;
    const square = by.plots.find((p) => p.use === 'square')!;
    expect(Math.abs(Math.sin(square.rot))).toBeLessThan(0.05);
    expect(by.streets.some((st) => st.points.some((p) => Math.abs(m(...p)[1] + 150) < 16))).toBe(true);
    expect(by.buildings.some((x) => onRoad(x, [road], s))).toBe(false);
    expect(planTown(env({ wetAt: () => true }))).toBeNull();
  });
  it('has merchants\u2019 great houses in a city: two plots built as one about a court, clear of their neighbours', () => {
    const plan = planTown(env({ size: 'city' }))!;
    const merchants = plan.buildings.filter((b) => b.kind === 'merchant');
    const great = merchants.filter((b) => b.w >= 11);
    expect(merchants.length).toBeGreaterThan(8);
    // (most found a neighbour to take in)
    expect(great.length).toBeGreaterThan(merchants.length * 0.4);
    for (const g of great) {
      expect(g.w).toBeLessThan(26);
      expect(g.d).toBeGreaterThanOrEqual(13);
      expect(g.storeys).toBeGreaterThanOrEqual(3);
    }
    // (none stands into another building or on a street: the house taken in is gone)
    const lines = plan.streets.map((st) => lineOf(st, s));
    let into = 0;
    for (const g of great) {
      if (onRoad(g, lines, s)) into++;
      for (const b of plan.buildings) if (b !== g && far(b) < 600 && overlaps(g, b, s, 0)) into++;
    }
    expect(into).toBe(0);
  }, 60000);

  it('on a hill: the castle stands on the height within the wall, above the town, and a lane leads up to it', () => {
    // (a hill east and a little north of the square, 24 m high, some 300 m across)
    const hill = (x: number, y: number) => 100 + 24 * Math.exp(-((m(x, y)[0] - 140) ** 2 + (m(x, y)[1] + 60) ** 2) / (2 * 95 ** 2));
    const plan = planTown(env({ walls: true, groundAt: hill }))!;
    const castle = plan.buildings.find((b) => b.kind === 'castle')!;
    expect(castle).toBeDefined();
    // (well above the square, and near the top)
    expect(hill(castle.x, castle.y) - hill(500, 500)).toBeGreaterThan(10);
    expect(Math.hypot(m(castle.x, castle.y)[0] - 140, m(castle.x, castle.y)[1] + 60)).toBeLessThan(80);
    // (within the wall, clear of every street and building)
    expect(plan.buildings.filter((b) => b.kind === 'gatehouse').length).toBeGreaterThanOrEqual(2);
    const lines = plan.streets.map((st) => lineOf(st, s));
    expect(onRoad(castle, lines, s)).toBe(false);
    expect(plan.buildings.some((b) => b !== castle && overlaps(castle, b, s, 0))).toBe(false);
    // (a street comes up to it)
    expect(lines.some((l) => l.pts.some((p) => Math.hypot((p[0] - castle.x) * s.mx, (p[1] - castle.y) * s.my) < 34))).toBe(true);
    // (on level ground it stands by the wall, as before)
    const flat = planTown(env({ walls: true }))!;
    const low = flat.buildings.find((b) => b.kind === 'castle');
    if (low) expect(far(low)).toBeGreaterThan(150);
  }, 60000);

  it('has its streets in one net: no lane stops a few metres short of a street, none ends blind against the wall, no piece of them stands apart', () => {
    /** How far a point (metres about the middle) is from a line of points. */
    const off = (p: [number, number], pts: [number, number][]) => {
      let least = Infinity;
      for (let k = 1; k < pts.length; k++) {
        const [a, b] = [pts[k - 1], pts[k]];
        const du = b[0] - a[0];
        const dv = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * du + (p[1] - a[1]) * dv) / (du * du + dv * dv || 1)));
        least = Math.min(least, Math.hypot(p[0] - a[0] - du * t, p[1] - a[1] - dv * t));
      }
      return least;
    };
    // (a town of each size, a planned one, walled and not; on ground that falls gently, as most ground does)
    const cases = [
      { size: 'town', form: 'market', walls: true },
      { size: 'town', form: 'grid', walls: true },
      { size: 'city', form: 'market', walls: true },
      { size: 'city', form: 'street', walls: false },
      { size: 'metropolis', form: 'grid', walls: true },
      { size: 'metropolis', form: 'grid', walls: false },
      { size: 'metropolis', form: 'street', walls: true },
    ] as const;
    for (const c of cases) {
      const plan = planTown(env({ ...c, seed: `net-${c.size}-${c.form}`, groundAt: (x) => 100 + 0.02 * (x - 500) * s.mx }))!;
      const lines = plan.streets.map((st) => lineOf(st, s).pts.map((p) => m(...p)));
      // (the square's sides are where the streets out of it begin)
      const square = plan.plots.find((q) => q.use === 'square')!;
      const [qx, qy] = m(square.x, square.y);
      const sides = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([u, v]): [number, number] => [qx + ((u * square.w) / 2) * Math.cos(square.rot) - ((v * square.d) / 2) * Math.sin(square.rot), qy + ((u * square.w) / 2) * Math.sin(square.rot) + ((v * square.d) / 2) * Math.cos(square.rot)]);
      const walls = plan.buildings.filter((b) => b.kind === 'wall').map((b): [number, number][] => {
        const [x, y] = m(b.x, b.y);
        return [[x - (Math.cos(b.rot) * b.w) / 2, y - (Math.sin(b.rot) * b.w) / 2], [x + (Math.cos(b.rot) * b.w) / 2, y + (Math.sin(b.rot) * b.w) / 2]];
      });
      let short = 0;
      let againstWall = 0;
      lines.forEach((pts, i) => {
        for (const end of [pts[0], pts[pts.length - 1]]) {
          // (a street that goes all round, as one within a wall may, ends where it began)
          const round = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 3;
          const onSquare = overlaps({ id: '', x: 500 + end[0] / s.mx, y: 500 + end[1] / s.my, w: 0.1, d: 0.1, rot: 0, storeys: 1, roof: 'flat', cover: 'tile' }, planOf(square), s, 0);
          const d = round || onSquare ? 0 : Math.min(off(end, sides), ...lines.filter((_, j) => j !== i).map((o) => off(end, o)));
          if (d > 3 && d < 20) short++;
          if (d > 3 && walls.some((w) => off(end, w) < 25)) againstWall++;
        }
      });
      expect(short, `${c.size} ${c.form}: lanes short of a street`).toBe(0);
      // (a blind alley under the wall, a lane run out from its street with no street along the wall to lead it to, is
      // left now and then, as towns had them: one at the most)
      expect(againstWall, `${c.size} ${c.form}: lanes blind against the wall`).toBeLessThanOrEqual(1);
      // (one net: every street meets the rest, by its points a few metres apart)
      const piece = lines.map((_, i) => i);
      const root = (i: number): number => (piece[i] === i ? i : (piece[i] = root(piece[i])));
      lines.forEach((a, i) => lines.forEach((b, j) => {
        if (j > i && root(i) !== root(j) && a.some((p) => off(p, b) < 3.5)) piece[root(j)] = root(i);
      }));
      expect(new Set(lines.map((_, i) => root(i))).size, `${c.size} ${c.form}: pieces of the streets`).toBe(1);
      // (a walled town has a street within its wall)
      if (c.walls) expect(lines.some((pts) => pts.filter((p) => walls.some((w) => off(p, w) < 14)).length > 40)).toBe(true);
    }
  }, 120000);

  it('has its open ground: a churchyard about its churches, a garth within its monastery, a garden by its castle and its lords\' houses, a fairground before a gate, gardens and vineyards on the ground within its wall that was not built on', () => {
    const plan = planTown(env({ size: 'city', walls: true, seed: 'open-city', groundAt: (x) => 100 + 0.02 * (x - 500) * s.mx }))!;
    const of = (use: string) => plan.plots.filter((p) => p.use === use);
    const roads = plan.streets.map((st) => lineOf(st, s));
    const walls = plan.buildings.filter((b) => b.kind === 'wall');
    // (within the wall: nearer the middle than the wall's nearest piece the same way)
    const within = (p: { x: number; y: number }) => {
      const [u, v] = m(p.x, p.y);
      const a = Math.atan2(v, u);
      const wall = walls.map((w) => m(w.x, w.y)).filter(([wu, wv]) => Math.abs(Math.atan2(Math.sin(Math.atan2(wv, wu) - a), Math.cos(Math.atan2(wv, wu) - a))) < 0.2);
      return wall.length > 0 && wall.every(([wu, wv]) => Math.hypot(wu, wv) > Math.hypot(u, v));
    };
    // ---- a churchyard about most of its churches, the church in it (of three such cities: one may have little room for them)
    const churches = plan.buildings.filter((b) => b.kind === 'church' || b.kind === 'chapel');
    const yards = of('churchyard');
    let allChurches = churches.length;
    let allYards = yards.length;
    for (const seed of ['open-city-2', 'open-city-3']) {
      const other = planTown(env({ size: 'city', walls: true, seed, groundAt: (x) => 100 + 0.02 * (x - 500) * s.mx }))!;
      allChurches += other.buildings.filter((b) => b.kind === 'church' || b.kind === 'chapel').length;
      allYards += other.plots.filter((p) => p.use === 'churchyard').length;
    }
    expect(allYards).toBeGreaterThanOrEqual(Math.ceil(allChurches / 2));
    for (const y of yards) expect(churches.some((c) => overlaps(c, planOf(y), s, 0))).toBe(true);
    // ---- the monastery's garth within its ranges
    const monasteries = plan.buildings.filter((b) => b.kind === 'monastery');
    expect(monasteries.length).toBeGreaterThan(0);
    for (const b of monasteries) expect(of('cloister').some((g) => Math.hypot(...m(g.x, g.y).map((v, i) => v - m(b.x, b.y)[i])) < 3)).toBe(true);
    // ---- a pleasure garden behind a castle or a manor, beside it and not under it
    const lords = plan.buildings.filter((b) => b.kind === 'castle' || b.kind === 'manor');
    expect(of('pleasance').length).toBeGreaterThan(0);
    for (const g of of('pleasance')) {
      expect(lords.some((b) => overlaps(b, planOf(g), s, 1.5))).toBe(true);
      expect(lords.some((b) => overlaps(b, planOf(g), s, -0.3))).toBe(false);
    }
    // ---- a fairground out of the town, before a gate by a street out of the square
    const fair = of('fair');
    expect(fair.length).toBe(1);
    expect(within(fair[0])).toBe(false);
    expect(roads.some((r) => r.halfM >= 3 && (nearestOnRoad(r, s, fair[0].x, fair[0].y)?.d ?? 99) < fair[0].d / 2 + 8)).toBe(true);
    // ---- gardens on the ground within the wall that no house was built on
    const loose = plan.plots.filter((p) => (p.use === 'garden' || p.use === 'orchard' || p.use === 'vineyard') && !p.house && within(p));
    expect(loose.length).toBeGreaterThan(3);
    // ---- none of the open ground on a street, nor under a building but its own
    const own = (g: { use: string }, b: Building) => (g.use === 'churchyard' && (b.kind === 'church' || b.kind === 'chapel')) || (g.use === 'cloister' && b.kind === 'monastery') || b.kind === 'well' || b.kind === 'fountain';
    for (const g of [...yards, ...of('cloister'), ...of('pleasance'), ...fair, ...loose]) {
      if (g.use !== 'cloister') expect(onRoad(planOf(g), roads, s), `${g.use} on a street`).toBe(false);
      const under = plan.buildings.filter((b) => !own(g, b) && overlaps(b, planOf(g), s, -0.2));
      expect(under.map((b) => b.kind ?? 'house'), `${g.use} under buildings`).toEqual([]);
    }
  }, 60000);

  it('is of houses and plots of many kinds: cottages among the poor, families\' towers among the merchants, a craft\'s hall, a court behind a great house and an inn, a workshop\'s yard, and a smallholding\'s shed, byre or barn at its edge', () => {
    const plan = planTown(env({ size: 'metropolis', walls: true, seed: 'kinds-city', groundAt: (x) => 100 + 0.02 * (x - 500) * s.mx }))!;
    const kinds = (k: string) => plan.buildings.filter((b) => b.kind === k);
    const uses = (u: string) => plan.plots.filter((p) => p.use === u);
    expect(kinds('cottage').length).toBeGreaterThan(10);
    expect(kinds('towerhouse').length).toBeGreaterThan(0);
    expect(kinds('shed').length + kinds('byre').length + kinds('barn').length).toBeGreaterThan(10);
    expect(uses('court').length).toBeGreaterThan(2);
    expect(uses('racks').length + uses('woodyard').length).toBeGreaterThan(3);
    // (a court lies behind a merchant's house or an inn, touching it)
    const owners = new Map(plan.buildings.map((b) => [b.id, b]));
    for (const c of uses('court')) expect(['merchant', 'inn']).toContain(owners.get(c.house!)?.kind);
    // (a smallholding's outhouse stands on a plot, at its far end)
    for (const b of [...kinds('shed'), ...kinds('byre'), ...kinds('barn')]) expect(plan.plots.some((p) => p.house && overlaps(b, planOf(p), s, -0.1))).toBe(true);
    // (and every kind a town now builds is a kind of the pack)
    for (const b of plan.buildings) if (b.kind) expect(kindOf(b.kind), b.kind).toBeTruthy();
  }, 60000);

  it('whose ground was drawn down to the sea, its middle far from the shore, has its harbour on the shore of its ground, as large as the town: a quay along the shore, piers, warehouses, a customs house, and a great port\u2019s moles', () => {
    const S = { mx: 10, my: 10 };
    // (the sea to the south of a wavy line; ground drawn 1.4 km by 1.2 km down into it: its middle some 600 m from the shore)
    const sea = (x: number, y: number) => y > 560 + 8 * Math.sin(x / 9);
    const plan = (size: 'town' | 'city' | 'metropolis', w: number, h: number) => {
      const outline: [number, number][] = [[500 - w / 2, 590 - h], [500 + w / 2, 590 - h], [500 + w / 2, 590], [500 - w / 2, 590]];
      const parts = partsOf([outline], S, (x, y) => !sea(x, y));
      return planTown(env({ scale: S, size, walls: true, form: undefined, seed: 'port', centre: parts[0].heart, wetAt: sea, inPlace: (x, y) => !sea(x, y) && parts.some((p) => p.holds(x, y)), drawn: { parts, fields: [], fieldsAt: () => false } }))!;
    };
    const count = (p: ReturnType<typeof planTown>) => {
      const jetties = p!.plots.filter((q) => q.use === 'jetty');
      return { form: p!.form, piers: jetties.filter((q) => q.d < 8).length, moles: jetties.filter((q) => q.d >= 8 && q.w > 60).length, warehouses: p!.buildings.filter((b) => b.kind === 'warehouse').length, customs: p!.buildings.filter((b) => b.kind === 'customs').length };
    };
    const town = count(plan('town', 50, 50));
    const city = count(plan('city', 140, 120));
    expect(town.form).toBe('harbour');
    expect(city.form).toBe('harbour');
    expect(town.customs).toBe(1);
    expect(city.customs).toBe(1);
    expect(town.piers).toBeGreaterThanOrEqual(4);
    expect(city.piers).toBeGreaterThanOrEqual(10);
    expect(city.piers).toBeGreaterThan(town.piers);
    expect(city.warehouses).toBeGreaterThan(20);
    expect(town.moles).toBe(0);
    expect(city.moles).toBe(1);
  }, 120000);

  it('whose ground was drawn far larger than it builds lays no gardens over the empty ground within its wall: gardens are the gaps among its houses', () => {
    // (a band of ground 2 km by 0.8 km, walled round by its edge as a town whose ground was drawn is: a city's, for a market town is drawn no more than 1.2 km across)
    const S = { mx: 10, my: 10 };
    const M = (x: number, y: number): [number, number] => [(x - 500) * S.mx, (y - 500) * S.my];
    const outline: [number, number][] = [[400, 460], [600, 460], [600, 540], [400, 540]];
    const plan = planTown(env({ scale: S, size: 'city', walls: true, seed: 'drawn', groundAt: (x) => 100 + 0.02 * (x - 500) * S.mx, inPlace: (x, y) => inOutlines([outline], x, y), drawn: { parts: partsOf([outline], S), fields: [], fieldsAt: () => false } }))!;
    expect(plan.buildings.some((b) => b.kind === 'wall')).toBe(true);
    const loose = plan.plots.filter((p) => ['garden', 'orchard', 'vineyard'].includes(p.use) && !p.house);
    for (const p of loose) expect(plan.buildings.some((b) => Math.hypot(...M(b.x, b.y).map((v, i) => v - M(p.x, p.y)[i])) < 45)).toBe(true);
    // (the flood was 94; a city drawn so has some 15 to 30 by its chances)
    expect(loose.length).toBeLessThan(45);
  }, 60000);

  it('in a forest has cleared its round of fields all the same, the nearest first', () => {
    const land = { grass: 0, forest: 1, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0 };
    const e = env({ walls: true, inPlace: (x, y) => Math.abs(m(x, y)[0]) < 2500 && Math.abs(m(x, y)[1]) < 2500, about: { land, wet: 0, riverM: Infinity, stillM: Infinity, slope: 0.01, reliefM: 5 } });
    const plan = planTown(e)!;
    const strips = planFields(e, plan, plan.streets.map((st) => lineOf(st, s))).strips;
    // (some 65 ha; it was 4 to 7, a third of its furlongs tilled by lot, the rest left as forest among them and up to its wall)
    expect(strips.reduce((a, p) => a + p.w * p.d, 0) / 1e4).toBeGreaterThan(40);
    // (the forest left is beyond them: half the strips lie in the inner half of the round's ring)
    const d = strips.map(far).sort((a, b) => a - b);
    expect(d[d.length >> 1]).toBeLessThan((plan.fields.innerM! + plan.fields.rM) / 2 + 30);
  }, 60000);

  it('by the sea on a low shore keeps its houses above high water: only the quay\u2019s warehouses, its crane and customs house, the boathouses and a well stand lower', () => {
    const land = { grass: 1, forest: 0, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0 };
    // (all the south is water from 240 m; the shore rises a metre in 100 m, so the first 150 m of it high water covers)
    const SHORE = 240;
    const sea = (x: number, y: number) => m(x, y)[1] > SHORE;
    const groundAt = (x: number, y: number) => (SHORE - m(x, y)[1]) * 0.01;
    const floodAt = (x: number, y: number) => !sea(x, y) && groundAt(x, y) < 1.5;
    const e = env({ form: undefined, size: 'city', wetAt: sea, groundAt, floodAt, about: { land, wet: 0, riverM: Infinity, stillM: SHORE, slope: 0.01, reliefM: 5 }, inPlace: (x, y) => Math.abs(m(x, y)[0]) < 2600 && Math.abs(m(x, y)[1]) < 2600 });
    const plan = planTown(e)!;
    expect(plan.form).toBe('harbour');
    const low = new Set(['warehouse', 'crane', 'customs', 'shipyard', 'stalls', 'boathouse', 'well', 'fountain']);
    const houses = plan.buildings.filter((b) => !low.has(b.kind ?? '') && !/wall|tower|gate/.test(b.kind ?? ''));
    expect(houses.length).toBeGreaterThan(500);
    for (const b of houses) expect(floodAt(b.x, b.y)).toBe(false);
    // (the harbour is still there, on its quay)
    expect(plan.buildings.filter((b) => b.kind === 'warehouse').length).toBeGreaterThanOrEqual(5);
  }, 60000);
});
