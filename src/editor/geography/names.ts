import { uid } from '../../core/math';
import { NAME_GROUP, type MapLabel, type RegionName } from '../../model/types';
import { groupStyle, mapLong } from '../../model/names';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import type { Geography, RegionInfo, RegionKind } from '../../terrain/geography';
import { addFeature } from '../commands';
import { editor } from '../Editor';
import { N_, t } from '../../i18n';
import { freshGeography, regionAt } from './current';

// ---------------------------------------------------------------- names

const KIND_LABEL: Record<RegionKind, string> = { continent: N_('Continent'), island: N_('Island'), islet: N_('Islet'), ocean: N_('Ocean'), sea: N_('Inland sea'), lake: N_('Lake') };
export const kindLabel = (k: RegionKind) => t(KIND_LABEL[k]);

/** A name pinned inside this region, if any. */
export function regionName(g: Geography, r: RegionInfo, names: Record<string, RegionName>): RegionName | null {
  for (const n of Object.values(names)) {
    const at = regionAt(g, n.x, n.y);
    if (at && at.land === r.land && at.id === r.id) return n;
  }
  return null;
}

/** Placeholder name: kind and rank by size, e.g. "Continent 2". */
export function defaultName(g: { land: RegionInfo[]; water: RegionInfo[] }, r: RegionInfo): string {
  const list = r.land ? g.land : g.water;
  if (r.kind === 'ocean') return t('World ocean');
  let rank = 0;
  for (const x of list) {
    if (x.kind === r.kind) rank++;
    if (x === r || x.id === r.id) break;
  }
  return `${kindLabel(r.kind)} ${rank}`;
}

/** The name of the landmass or water body at a cell (its own, or the default), when measured. */
export function nameAt(x: number, y: number): string | null {
  const g = freshGeography();
  const geography = useEditor.getState().geography;
  if (!g || !geography) return null;
  const r = regionAt(g, x, y);
  if (!r) return null;
  return regionName(g, r, useDoc.getState().doc.regionNames)?.name || defaultName(geography, r);
}

export function setRegionName(r: RegionInfo, name: string) {
  const g = freshGeography();
  if (!g) return;
  const existing = regionName(g, r, useDoc.getState().doc.regionNames);
  const entry: RegionName = existing ? { ...existing, name } : { id: uid('region-'), x: r.anchorX, y: r.anchorY, name };
  useDoc.getState().commit(
    t('Rename region'),
    (d) => {
      const regionNames = { ...d.regionNames };
      if (name.trim()) regionNames[entry.id] = entry;
      else delete regionNames[entry.id];
      // its name written on the map follows (unless that label's text was changed by hand)
      let labels = d.labels;
      for (const l of Object.values(d.labels)) {
        if (!l.anchor?.syncText || !name.trim()) continue;
        const at = regionAt(g, l.anchor.x, l.anchor.y);
        if (at && at.land === r.land && at.id === r.id) {
          if (labels === d.labels) labels = { ...d.labels };
          labels[l.id] = { ...l, text: name };
        }
      }
      return { regionNames, labels };
    },
    `region-name:${entry.id}`,
  );
}

/** The label on the map that names this region, if there is one. */
export function regionLabel(r: RegionInfo): MapLabel | null {
  const g = freshGeography();
  if (!g) return null;
  for (const l of Object.values(useDoc.getState().doc.labels)) {
    if (!l.anchor) continue;
    const at = regionAt(g, l.anchor.x, l.anchor.y);
    if (at && at.land === r.land && at.id === r.id) return l;
  }
  return null;
}

/**
 * Write the region's name on the map: a label that names it, so its text follows the region's
 * name and it goes while the region is gone. Its style is the Lands or Waters group's, sized to
 * the region (a large one gets a larger name). A region named on the map already: that label.
 */
export function labelRegion(r: RegionInfo, text: string) {
  const existing = regionLabel(r);
  if (existing) {
    useEditor.getState().select([{ kind: 'label', id: existing.id }]);
    return;
  }
  const doc = useDoc.getState().doc;
  const group = doc.nameGroups.find((x) => x.id === (r.land ? NAME_GROUP.places : NAME_GROUP.waters)) ?? doc.nameGroups[0];
  const model = editor.model!;
  const gs = groupStyle(group, mapLong(model.W, model.H));
  const span = Math.max(r.x1 - r.x0, (r.y1 - r.y0) * 1.5);
  const l: MapLabel = {
    id: uid('label-'),
    text,
    x: r.cx,
    y: r.cy,
    size: Math.min(gs.size * 2.2, Math.max(gs.size * 0.45, span * 0.045)),
    font: gs.font,
    color: gs.color,
    rotation: 0,
    letterSpacing: r.land ? 0.25 : 0.08,
    uppercase: gs.uppercase,
    italic: gs.italic,
    halo: gs.halo,
    curve: 0,
    opacity: 1,
    hidden: false,
    locked: false,
    group: group.id,
    // sized to the region; the rest follows its group
    own: ['size'],
    anchor: { kind: 'region', x: r.anchorX, y: r.anchorY, land: r.land, syncText: true, w: r.x1 - r.x0, h: r.y1 - r.y0 },
  };
  addFeature('label', l, t('Label region'));
  useEditor.getState().select([{ kind: 'label', id: l.id }]);
}
