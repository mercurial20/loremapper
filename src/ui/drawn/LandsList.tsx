import { LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatArea } from '../../core/units';
import { pickRegion } from '../../editor/drawn/region';
import { session } from '../../editor/drawn/session';
import { kindLabel } from '../../editor/geography/names';
import { formatNumber } from '../../i18n';
import { landsOf, type Land } from '../../model/drawn/lands';
import type { DrawnDoc } from '../../model/drawn/types';
import { landKind, type RegionKind } from '../../terrain/geography';
import { useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { Hint, Segmented } from '../controls/controls';

/*
 * The lands and the waters of a drawn map, greatest first, as a world's map lists them in its
 * World task (ui/panels/geography/LandsList.tsx): a click shows one on the map and picks it.
 */

/** What a land or water is called, in the words of a world's map: a land by its size beside the map, the open sea an ocean. */
const kindOf = (doc: DrawnDoc, l: Land): RegionKind => (l.kind === 'sea' ? 'ocean' : l.kind === 'lake' ? 'lake' : landKind(l.area / 1e6, (doc.w * doc.h) / 1e6, 0));

/** They are counted again so long after the ground last changed. */
const REST_MS = 600;

function useLands(doc: DrawnDoc) {
  const [lands, setLands] = useState<Land[] | null>(null);
  const ground = doc.ground;
  const labels = doc.labels;
  useEffect(() => {
    const id = window.setTimeout(() => setLands(landsOf(useDrawn.getState().doc ?? doc)), lands ? REST_MS : 0);
    return () => clearTimeout(id);
    // (the ground and the names are what it is counted from)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [ground, labels, doc.w, doc.h, doc.kind]);
  return lands;
}

export function LandsList() {
  const { t } = useTranslation();
  const doc = useDrawn((s) => s.doc)!;
  const units = useEditor((s) => s.units);
  const lands = useLands(doc);
  const [tab, setTab] = useState<'land' | 'water'>('land');
  const [showSmall, setShowSmall] = useState(false);
  if (!lands) {
    return (
      <p className="hint">
        <LoaderCircle className="spin" size={13} /> {t('Measuring the map…')}
      </p>
    );
  }
  const kinds = lands.map((l) => kindOf(doc, l));
  const count = (k: RegionKind) => kinds.filter((x) => x === k).length;
  const mapKm2 = (doc.kind === 'planet' ? (doc.w * doc.w) / Math.PI : doc.w * doc.h) / 1e6;
  const landKm2 = lands.filter((l) => !l.water).reduce((a, l) => a + l.area, 0) / 1e6;
  const small = (k: RegionKind) => k === 'islet' || k === 'lake';
  const all = lands.map((l, i) => ({ l, kind: kinds[i] })).filter(({ l }) => l.water === (tab === 'water'));
  const shown = all.filter(({ kind }) => showSmall || !small(kind));
  const hidden = all.length - shown.length;
  // (a land without a name is called by its kind and its rank among those of its kind, as on a world's map)
  const rank = new Map<Land, number>();
  const seen = new Map<RegionKind, number>();
  for (const { l, kind } of all) {
    seen.set(kind, (seen.get(kind) ?? 0) + 1);
    rank.set(l, seen.get(kind)!);
  }
  const show = (l: Land) => {
    useDrawn.getState().setTool('select');
    const pad = Math.max(l.box.x1 - l.box.x0, l.box.y1 - l.box.y0) * 0.08;
    session.stage?.fly({ x0: l.box.x0 - pad, y0: l.box.y0 - pad, x1: l.box.x1 + pad, y1: l.box.y1 + pad });
    // (picked once the view is there: a region is told as finely as the map is seen)
    window.setTimeout(() => pickRegion(l.at[0], l.at[1]), 450);
  };
  return (
    <>
      <p className="hint">
        {t('Continents: {n}', { n: count('continent') })} · {t('Islands: {n}', { n: count('island') })} · {t('Islets: {n}', { n: count('islet') })}
        <br />
        {t('Land {pct}% · {area}', { pct: formatNumber((landKm2 / mapKm2) * 100, 1), area: formatArea(landKm2, units) })}
      </p>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'land', label: t('Land') },
          { value: 'water', label: t('Water') },
        ]}
      />
      <ul className="region-list">
        {shown.map(({ l, kind }, i) => (
          <li key={`${tab}-${i}`}>
            <button onClick={() => show(l)} title={t('Show on the map')}>
              <span className="region-name">
                {l.name ?? (kind === 'ocean' ? t('World ocean') : `${kindLabel(kind)} ${rank.get(l)}`)}
                <small>{kindLabel(kind)}</small>
              </span>
              <span className="region-size">{formatArea(l.area / 1e6, units)}</span>
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button className="btn small" onClick={() => setShowSmall(true)}>
          {tab === 'land' ? t('Show smaller islets ({n})', { n: hidden }) : t('Show smaller lakes ({n})', { n: hidden })}
        </button>
      )}
      <Hint>{t('With Select (V), point at land or water to see its name and size; click it for the full card.')}</Hint>
    </>
  );
}
