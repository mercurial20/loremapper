import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatArea, formatLatLon, formatLength, formatPosition } from '../../core/units';
import { nameOf } from '../../editor/drawn/region';
import { kindLabel } from '../../editor/geography/names';
import { formatNumber } from '../../i18n';
import { useSay } from '../../i18n/drawn';
import { biomeOf } from '../../model/drawn/biomes';
import { fogAt } from '../../model/drawn/fog';
import { measured, latLonOf } from '../../model/drawn/measure';
import { hereOf, landShare } from '../../model/drawn/pointInfo';
import { regionAt, type Region } from '../../model/drawn/regions';
import type { DrawnDoc } from '../../model/drawn/types';
import { landKind, type RegionKind } from '../../terrain/geography';
import { useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { TOOL_DEFS, useWord } from './toolDefs';

/*
 * The bar under a drawn map, told as a world's is: where the pointer is (on a planet its latitude
 * and longitude), what lies there (the biome, or water), the fog, and with Select in hand the land
 * or the water it is in; on the right how much of the map is land, the scale and the map's size.
 */

/** What a drawn region is called, in the words of a world's map: a land by its size beside the map, the open sea an ocean. */
export function regionKind(doc: DrawnDoc, r: Region): RegionKind {
  if (r.kind === 'sea') return 'ocean';
  if (r.kind === 'lake') return 'lake';
  return landKind(r.area / 1e6, (doc.w * doc.h) / 1e6, (r.step * r.step) / 1e6);
}

/** How long the pointer rests before the land or water under it is found: that is told by spreading over it. */
const REST_MS = 140;

/** The land or water under the pointer, with Select in hand: its name, what it is and how large. */
function RegionUnderCursor({ doc }: { doc: DrawnDoc }) {
  const units = useEditor((s) => s.units);
  const cursor = useDrawn((s) => s.cursor);
  const mpp = useDrawn((s) => s.mpp);
  const [r, setR] = useState<Region | null>(null);
  useEffect(() => {
    if (!cursor) return setR(null);
    // (still within the one found: nothing is asked again)
    const id = window.setTimeout(() => setR(regionAt(doc, cursor[0], cursor[1], mpp * 2)), REST_MS);
    return () => clearTimeout(id);
  }, [cursor, doc, mpp]);
  if (!r) return null;
  const kind = regionKind(doc, r);
  const name = nameOf(doc, r)?.text;
  return (
    <span className={'sb-item region ' + (r.water ? 'sea' : 'land')}>
      {name && <b>{name}</b>}
      {name ? ' · ' : ''}
      {kindLabel(kind)} · {formatArea(r.area / 1e6, units)}
    </span>
  );
}

/** How much of the map is land, told again a little after its ground last changed. */
function useLandShare(doc: DrawnDoc | null) {
  const [told, setTold] = useState<{ share: number; area: number } | null>(null);
  const ground = doc?.ground;
  const base = doc?.base;
  useEffect(() => {
    if (!doc) return;
    const id = window.setTimeout(() => setTold(landShare(doc)), 400);
    return () => clearTimeout(id);
    // (only the painted ground changes it)
  }, [ground, base, doc?.w, doc?.h, doc?.kind]);
  return told;
}

export function StatusBar() {
  const { t } = useTranslation();
  const say = useSay();
  const word = useWord();
  const units = useEditor((s) => s.units);
  const { cursor, mpp, doc, tool, measure, line } = useDrawn();
  const here = useMemo(() => (doc && cursor ? hereOf(doc, cursor[0], cursor[1], mpp * 2) : null), [doc, cursor, mpp]);
  const land = useLandShare(doc);
  const fog = doc && cursor ? fogAt(doc, ...cursor) : 0;
  const way = doc && measure && measure.length > 1 ? measured(doc, measure).total : 0;
  const biome = here?.biome && doc ? biomeOf(doc, here.biome) : undefined;
  const planet = doc?.kind === 'planet';
  return (
    <footer className="statusbar">
      {cursor && doc ? (
        <>
          <span className="sb-item mono">{planet ? ((p) => formatLatLon(p.lat, p.lon))(latLonOf(doc, cursor[0], cursor[1])) : formatPosition(cursor[0] / 1000, cursor[1] / 1000, units)}</span>
          {here && <span className={'sb-item ' + (here.land ? 'land' : 'sea')}>{here.land ? (biome ? (doc.biomes[biome.id] ? biome.name : say(biome.name)) : t('Unpainted land')) : t('Water')}</span>}
          {fog > 0.02 && <span className="sb-item">{t('Fog {n}%', { n: Math.round(fog * 100) })}</span>}
          {tool === 'select' && <RegionUnderCursor doc={doc} />}
        </>
      ) : (
        <span className="sb-item muted">{say('Move over the map to see what is there and where')}</span>
      )}
      <span className="sb-item">{word(TOOL_DEFS[tool].name)}</span>
      {way > 0 && <span className="sb-item land">{say('Distance {len}', { len: formatLength(way / 1000, units) })}</span>}
      {line && line.length > 0 && <span className="sb-item muted">{say('Enter or a double click ends the line, Esc drops it, Backspace takes back a point')}</span>}
      <span className="spacer" />
      {land && doc && (
        <span className="sb-item" title={planet ? t('Measured on the sphere: each cell is weighted by its true surface area') : t('Land share of the whole map')}>
          {t('Land {pct}% · {area}', { pct: formatNumber(land.share * 100, 1), area: formatArea(land.area / 1e6, units) })}
        </span>
      )}
      <span className="sb-item mono sb-scale" title={t('Ground distance per screen pixel (north–south)')}>1 px ≈ {formatLength(mpp / 1000, units)}</span>
      {doc && (
        <span className="sb-item muted" title={planet ? t('Planet') : t('Flat map')}>
          {planet ? `R ${formatLength(doc.w / (2 * Math.PI) / 1000, units)}` : `${formatLength(doc.w / 1000, units)} × ${formatLength(doc.h / 1000, units)}`} · {formatArea((planet ? (doc.w * doc.w) / Math.PI : doc.w * doc.h) / 1e6, units)}
        </span>
      )}
    </footer>
  );
}
