import { polygonCentroid } from '../../core/math';
import { type Vec2 } from '../../model/types';
import { useDoc } from '../../store/docStore';
import type { Geography, RegionInfo } from '../../terrain/geography';
import { t } from '../../i18n';
import { regionAt } from './current';

// ---------------------------------------------------------------- territories

/** Land area (km²) inside a closed outline, and how it splits between landmasses. */
export function landInside(g: Geography, poly: Vec2[], cellArea: (y: number) => number): { km2: number; byRegion: Map<number, number> } {
  const byRegion = new Map<number, number>();
  let km2 = 0;
  if (poly.length < 3) return { km2, byRegion };
  let ymin = Infinity;
  let ymax = -Infinity;
  for (const [, y] of poly) {
    ymin = Math.min(ymin, y);
    ymax = Math.max(ymax, y);
  }
  const xs: number[] = [];
  for (let j = Math.max(0, Math.floor(ymin)); j <= Math.min(g.H - 1, Math.ceil(ymax)); j++) {
    const y = j + 0.5;
    xs.length = 0;
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const [x1, y1] = poly[b];
      const [x2, y2] = poly[a];
      if (y1 <= y !== y2 <= y) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((p, q) => p - q);
    const area = cellArea(y);
    for (let s = 0; s + 1 < xs.length; s += 2)
      for (let i = Math.ceil(xs[s] - 0.5); i <= Math.floor(xs[s + 1] - 0.5); i++) {
        const l = g.labels[j * g.W + (((i % g.W) + g.W) % g.W)];
        if (l < 0) continue;
        km2 += area;
        byRegion.set(l, (byRegion.get(l) ?? 0) + area);
      }
  }
  return { km2, byRegion };
}

/** Territories whose centre lies on this landmass. */
export function realmsOn(g: Geography, r: RegionInfo): string[] {
  const out: string[] = [];
  // (a realm of several pieces is named once)
  const seen = new Set<string>();
  for (const terr of Object.values(useDoc.getState().doc.territories)) {
    if (terr.realm && seen.has(terr.realm)) continue;
    const [x, y] = polygonCentroid(terr.points);
    const at = regionAt(g, x, y);
    if (!at || at.land !== r.land || at.id !== r.id) continue;
    if (terr.realm) seen.add(terr.realm);
    out.push(terr.name || t('Unnamed territory'));
  }
  return out;
}
