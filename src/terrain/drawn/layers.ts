import { groundOf } from '../../model/drawn/ground';
import type { DrawnDoc, DrawnLine, DrawnPlace, Pt } from '../../model/drawn/types';
import { gridOf, placeOf } from './grid';
import { landOf } from './land';
import type { Site } from './livelihood';
import { languageOf } from './names';
import { Channels, distance } from './passages';
import { realmsOf, specialise } from './people';
import { roadsOf, type Travel } from './roads';
import { scaleOf } from './scale';
import { intact, signed } from './signature';
import { namesOf } from './sketch';
import type { SketchWish } from './wish';

export type Redraw = 'realm' | 'journey' | 'names';
type Patch = Pick<DrawnDoc, 'lines' | 'places' | 'labels' | 'wish'>;

const culture = (p: DrawnPlace) => p.culture === 'auto' ? 'west' : p.culture;
const named = (p: DrawnPlace) => !!p.settlement && !p.locked && p.name === p.settlement.original;
const table = <T extends { id: string }>(values: T[]) => Object.fromEntries(values.map((v) => [v.id, v]));

/** Redraw from the current document. Even if the coast has been moved, it
 * remains the authority for water and transport. The seed supplies relief. */
export function redraw(doc: DrawnDoc, layer: Redraw, wish: SketchWish): Patch {
  const places = { ...doc.places }, labels = { ...doc.labels }, lines = { ...doc.lines };
  const settings = { ...doc.wish };
  const patch = { places, labels, lines, wish: settings };
  const all = Object.values(places);
  const word = languageOf(wish.vocabulary, wish.naming, all.filter((p) => layer !== 'names' || !named(p)).map((p) => p.name));
  if (layer === 'names') {
    settings.naming = wish.naming ?? 0;
    settings.vocabulary = wish.vocabulary ?? '';
    settings.names = true;
    for (const p of all) if (named(p) && p.settlement) {
      const name = word(culture(p), p.settlement);
      places[p.id] = { ...p, name, settlement: { ...p.settlement, original: name } };
    }
    for (const l of Object.values(labels)) if (l.polity && !l.locked && l.text === l.original) {
      const seat = all.find((p) => p.settlement?.role === 'capital' && p.settlement.polity === l.polity);
      if (!seat?.settlement) continue;
      const text = word(culture(seat), seat.settlement, true);
      labels[l.id] = { ...l, text, original: text };
    }
    return patch;
  }
  const g = gridOf(doc.w, doc.h, doc.kind === 'planet');
  const { nx, ny, step } = g;
  const n = nx * ny;
  const land = landOf(g, wish, scaleOf(doc.w, doc.h, wish.round));
  const ground = groundOf(doc, step / 2);
  const coast = groundOf(doc, 300);
  const lake = new Uint8Array(n), stream = new Float32Array(n);
  for (let k = 0; k < n; k++) land.level[k] = ground.at(...placeOf(g, k, 0));
  const cell = ([x, y]: Pt) => Math.max(0, Math.min(nx - 1, Math.round(x / step))) + nx * Math.max(0, Math.min(ny - 1, Math.round(y / step)));
  const sites: Site[] = [];
  const ids = new Map<number, string>();
  for (const p of all) {
    if (!p.settlement) continue;
    const at: Pt = [p.x + p.w / 2, p.y + p.h / 2];
    const k = cell(at);
    if (ids.has(k) || coast.at(...at) < 0) continue;
    const info = { ...p.settlement };
    if (layer === 'realm') {
      info.role = info.vocation ?? info.role;
      if (info.role === 'capital') info.role = 'market';
      if (info.vocation) info.showAt = p.size === 'town' ? doc.w / 1150 : doc.w / 300;
      delete info.polity;
      delete info.vocation;
    } else {
      if (info.feature === 'bridge' || info.feature === 'ford' || info.feature === 'cross') delete info.feature;
      if (info.role === 'crossing') info.role = p.what === 'town' ? 'market' : 'farming';
    }
    const { what, size, culture } = p;
    sites.push({ k, at, shore: coast.at(...at) < 1400, wish: { what, size, culture }, info, weight: Math.log10(1 + info.people) / 4, degree: 0 });
    ids.set(k, p.id);
    land.level[k] = 1;
  }
  const rivers = Object.values(lines).filter((l) => l.kind === 'river');
  const merge = (made: DrawnLine[]) => {
    const keep = Object.values(lines).filter((l) => l.generated !== layer || !intact(l));
    patch.lines = table(keep);
    const reserved = new Set(keep.filter((l) => l.generated === layer).map((l) => l.original));
    for (const l of made) {
      const line = signed(l);
      if (reserved.has(line.original)) continue;
      let id = line.id;
      while (patch.lines[id]) id = layer + '-' + id;
      patch.lines[id] = { ...line, id };
    }
  };
  if (layer === 'journey') {
    const channels = new Channels(rivers, doc.w, doc.h, step);
    merge(roadsOf(g, sites, land, ground, channels, rivers, wish).lines);
    for (const key of ['era', 'roads', 'trade', 'bridges', 'ferries'] as const) if (wish[key] !== undefined) settings[key] = wish[key];
  } else {
    const travel: Travel = { road: new Uint8Array(n), shipping: new Map(), lines: [] };
    for (const l of Object.values(lines)) {
      if (l.place || l.pts.length < 2) continue;
      if (l.use === 'shipping') {
        const a = cell(l.pts[0]), b = cell(l.pts[l.pts.length - 1]);
        travel.shipping.set(a, [...travel.shipping.get(a) ?? [], b]);
        travel.shipping.set(b, [...travel.shipping.get(b) ?? [], a]);
      }
      if (l.kind !== 'river' && l.kind !== 'road') continue;
      for (let i = 1; i < l.pts.length; i++) {
        const a = l.pts[i - 1], b = l.pts[i];
        const steps = Math.ceil(distance(a, b) * 2 / step) || 1;
        for (let j = 0; j <= steps; j++) {
          const k = cell([a[0] + (b[0] - a[0]) * j / steps, a[1] + (b[1] - a[1]) * j / steps]);
          if (l.kind === 'river') stream[k] = Math.min(1, l.width / 150);
          else travel.road[k] = Math.max(travel.road[k], l.width > 6 ? 3 : l.width > 4 ? 2 : 1);
        }
      }
    }
    for (const site of sites) site.degree = travel.road[site.k];
    const { of, realms, borders } = realmsOf(g, wish, sites, land, { lake, stream }, travel);
    merge(borders);
    for (const key of ['realms', 'politics', 'power', 'frontier'] as const) if (wish[key] !== undefined) settings[key] = wish[key];
    for (const l of Object.values(labels)) if (l.polity && !l.locked && l.text === l.original) delete labels[l.id];
    if (wish.names) for (const label of namesOf(g, land, of, realms, [], realms.map((r) => r.seat))) {
      if (!label.polity || Object.values(labels).some((l) => l.polity === label.polity)) continue;
      const seat = sites.find((s) => s.info.polity === label.polity && s.info.role === 'capital');
      if (!seat) continue;
      const id = 'name-' + label.polity;
      if (labels[id]) continue;
      const text = word(culture(places[ids.get(seat.k)!]), seat.info, true);
      labels[id] = { id, polity: label.polity, text, original: text, x: label.at[0], y: label.at[1], size: label.size, rot: 0, arc: 0, look: 'land' };
    }
  }
  for (const s of sites) {
    const p = places[ids.get(s.k)!];
    if (p.locked || !p.settlement) continue;
    if (layer === 'journey' && p.settlement.vocation) {
      s.info.vocation = s.info.role === p.settlement.role ? p.settlement.vocation : s.info.role;
      s.info.role = p.settlement.role;
    }
    let name = p.name;
    if (layer === 'journey' && p.settlement.feature && p.settlement.feature !== s.info.feature && name && named(p)) {
      name = word(culture(p), s.info);
      s.info.original = name;
    }
    specialise(s);
    places[p.id] = { ...p, name, settlement: s.info, ...(p.settlement.pending ? s.wish : {}) };
  }
  return patch;
}
