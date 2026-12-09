import { mulberry32, simplifyPath, uid } from '../../core/math';
import type { MapObject, Territory, Vec2 } from '../../model/types';
import { planWorldTowns, type WorldTown } from '../../model/worldTowns';
import type { GenResult } from '../../terrain/generators/contract';
import { isLake, type TerrainModel } from '../../terrain/TerrainModel';
import { newObject } from '../commands';
import { outerRings, ringArea } from '../worldFeatures';
import { makeName } from './placeNames';
import { SMALL_MAP_KM } from './request';

/** The most settlements a map is given. */
const MOST_SETTLEMENTS = 400;

/** How many settlements a great flat map is given: a region's 26 at SMALL_MAP_KM, growing with the map's area. */
export const settlementCount = (sizeKm: number) => Math.min(MOST_SETTLEMENTS, Math.round(26 * (sizeKm / SMALL_MAP_KM) ** 2));

/** A town's mark by its rank, and how large it is drawn: on a great map each rank a good deal smaller than the one above (from afar the capitals and cities show, the towns and villages come in as one nears); on a region's map closer in size. */
const TOWN_MARKS: Record<number, { asset: string; great: number; small: number }> = {
  0: { asset: 'builtin:city-capital', great: 1, small: 1.4 },
  1: { asset: 'builtin:city-fortified', great: 0.55, small: 1.1 },
  2: { asset: 'builtin:city-merchant', great: 0.3, small: 1 },
  3: { asset: 'builtin:village', great: 0.16, small: 0.9 },
};
const CASTLE_MARK = { asset: 'builtin:castle', great: 0.3, small: 1 };
const TOWER_MARK = { asset: 'builtin:watchtower', great: 0.16, small: 0.8 };

/** The realms' colours, muted as a map maker washes them. */
const REALM_COLORS = ['#b5654a', '#5f7fa8', '#7c9a52', '#a8894a', '#8a6aa0', '#4f9a8f', '#a85f7a', '#6d7f8f', '#9a7d5a', '#5a8a6a', '#b07a3a', '#7a6aa8'];

/** What a town's mark carries of what it is (see MapObject.meta): its size, the realm it is of, and its history (JSON, see model/townHistory.ts). */
export const TOWN_META = { size: 'town', realm: 'realm', history: 'history' } as const;

/**
 * Where a generated world's people live (see model/worldTowns.ts): its towns, castles and towers
 * as marks on the map, each town's mark carrying its size and its history, so that the town built
 * for it is the town it was planned as (see editor/settleLand.ts); and its realms as territories,
 * their borders along the crests, rivers and straits that part them (a map of one realm has none).
 */
export function scatterSettlements(model: TerrainModel, count: number, region: GenResult['region'], seed: number, rivers: GenResult['rivers'], great = false): { objects: MapObject[]; territories: Territory[] } {
  const geo = model.geo;
  const sea = model.seaLevel;
  const plan = planWorldTowns({
    x0: region.x0,
    y0: region.y0,
    w: region.w,
    h: region.h,
    cellKm: geo.cellKm,
    heightAt: (x, y) => model.landHeightAt(geo.wrapX(x), y) - sea,
    biomeAt: (x, y) => model.biomeAt(geo.wrapX(x), y),
    lakeAt: (x, y) => isLake(model.lake.get(Math.floor(geo.wrapX(x)), Math.floor(y))),
    rivers: rivers.map((r) => ({ points: r.points, widthKm: r.widthKm })),
    count,
    seed: String(seed),
  });
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const size = Math.max(2.5, Math.min(region.w, region.h) / 48);

  // ---- the realms: their land on the plan's grid, traced
  const territories: Territory[] = [];
  const realmIds: string[] = [];
  const long = Math.max(region.w, region.h);
  const { owner, gw, gh, step, x0, y0 } = plan.grid;
  plan.realms.forEach((_, r) => {
    const mask = new Uint8Array(gw * gh);
    for (let k = 0; k < mask.length; k++) if (owner[k] === r) mask[k] = 1;
    const outer = outerRings(mask, gw, gh);
    if (!outer.length) {
      realmIds.push('');
      return;
    }
    const biggest = -ringArea(outer[0]);
    const name = makeName('realm', rnd);
    const color = REALM_COLORS[r % REALM_COLORS.length];
    const kept = outer.filter((ring) => -ringArea(ring) >= Math.max(6, biggest * 0.004));
    const realm = kept.length > 1 ? uid('realm-') : undefined;
    realmIds.push(realm ?? '');
    kept.forEach((ring, k) => {
      const pts = simplifyPath(ring, 0.7).map(([x, y]) => [x0 + x * step, y0 + y * step] as Vec2);
      if (pts.length < 3) return;
      const t: Territory = {
        id: uid('terr-'),
        name,
        type: 'kingdom',
        points: pts,
        color,
        fillOpacity: 0.18,
        borderColor: darken(color),
        borderStyle: 'solid',
        borderWidth: 1.6,
        showLabel: k === 0,
        labelSize: Math.min(long / 38, Math.max(long / 140, Math.sqrt(-ringArea(ring)) * step * 0.09)),
        labelPos: null,
        description: '',
        hidden: false,
        locked: false,
        ...(realm ? { realm, ...(k > 0 ? { autoName: true } : {}) } : {}),
      };
      if (!realmIds[r]) realmIds[r] = t.id;
      territories.push(t);
    });
  });

  // ---- the marks: the greatest drawn over the least
  const order = [...plan.towns].sort((a, b) => b.rank - a.rank);
  const objects: MapObject[] = [];
  const markOf = (t: WorldTown) => (t.kind === 'castle' ? CASTLE_MARK : t.kind === 'tower' ? TOWER_MARK : TOWN_MARKS[t.rank]);
  for (const t of order) {
    const mark = markOf(t);
    const meta: Record<string, string> = {};
    if (t.size) meta[TOWN_META.size] = t.size;
    if (t.realm >= 0 && realmIds[t.realm]) meta[TOWN_META.realm] = realmIds[t.realm];
    if (t.history) meta[TOWN_META.history] = JSON.stringify(t.history);
    objects.push(
      newObject({
        assetId: mark.asset,
        x: geo.wrapX(t.x),
        y: t.y,
        size: size * (great ? mark.great : mark.small),
        name: makeName(t.kind, rnd),
        ...(great ? { rank: t.rank } : {}),
        layerId: 'layer-settlements',
        z: objects.length + 1,
        meta,
      }),
    );
  }
  return { objects, territories };
}

function darken(hex: string): string {
  const v = hex.replace('#', '');
  const f = (i: number) => Math.round(parseInt(v.slice(i, i + 2), 16) * 0.55).toString(16).padStart(2, '0');
  return `#${f(0)}${f(2)}${f(4)}`;
}
