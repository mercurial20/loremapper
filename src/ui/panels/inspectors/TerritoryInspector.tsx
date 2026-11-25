import { useEffect, useMemo } from 'react';
import { combineRealm, separatePieces, updateFeature } from '../../../editor/commands';
import { defaultName, regionName } from '../../../editor/geography/names';
import { ensureGeography, freshGeography } from '../../../editor/geography/current';
import { formatArea } from '../../../core/units';
import { landInside } from '../../../editor/geography/realms';
import type { Geography } from '../../../terrain/geography';
import { TERRITORY_TYPES, TERRITORY_TYPE_LABELS, type BorderStyle, type Territory, type TerritoryType, type Vec2 } from '../../../model/types';
import { namedPieces, realmList, realmPieces } from '../../../model/realms';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { useViewInfo } from '../../../store/viewInfo';
import { fixedOutline, outlineCurve } from '../../../model/curves';
import { retraceNow } from '../../../editor/regions';
import { ColorField, Hint, NumberField, Select, Slider, TextField, Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { Actions } from './Actions';
import { SWATCHES } from '../swatches';
import { geo } from './shared';

function TerritoryLand({ t: terr }: { t: Territory }) {
  const { t } = useTranslation();
  const geography = useEditor((s) => s.geography);
  const units = useEditor((s) => s.units);
  const names = useDoc((s) => s.doc.regionNames);
  useEffect(() => {
    void ensureGeography();
  });
  const g = geography ? freshGeography() : null;
  const land = useMemo(() => (g ? landInside(g, outlineCurve(terr, 1, 2), (y) => geo().cellAreaKm2(y)) : null), [g, terr.points]);
  if (!land || !g || !geography) return null;
  const parts = [...land.byRegion.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, km2]) => `${regionName(g, g.land[id], names)?.name || defaultName(geography, g.land[id])} ${Math.round((km2 / Math.max(1, land.km2)) * 100)}%`);
  return (
    <>
      <div className="kv">
        <span>{t('Land inside')}</span>
        <b>{formatArea(land.km2, units)}</b>
      </div>
      {parts.length > 0 && (
        <div className="kv">
          <span>{t('Covers')}</span>
          <b>{parts.join(', ')}</b>
        </div>
      )}
    </>
  );
}

/** Land inside an outline, kept while neither the outline nor the land changes. */
const landKm2Cache = new WeakMap<Vec2[], { g: Geography; km2: number }>();
function landKm2(g: Geography, points: Vec2[]): number {
  const hit = landKm2Cache.get(points);
  if (hit && hit.g === g) return hit.km2;
  const km2 = landInside(g, outlineCurve({ points }, 1, 2), (y) => geo().cellAreaKm2(y)).km2;
  landKm2Cache.set(points, { g, km2 });
  return km2;
}

/** The realm a territory is a piece of: which one, how many pieces, their land together. */
function TerritoryRealm({ t: terr }: { t: Territory }) {
  const { t } = useTranslation();
  const territories = useDoc((s) => s.doc.territories);
  const geography = useEditor((s) => s.geography);
  const units = useEditor((s) => s.units);
  const pieces = realmPieces(territories, terr);
  const many = pieces.length > 1;
  const g = geography ? freshGeography() : null;
  // every realm but this territory standing alone
  const others = realmList(territories).filter((r) => r.piece.id !== terr.id || many);
  const own = many ? (others.find((r) => r.piece.realm === terr.realm)?.piece.id ?? '') : '';
  if (!others.length) return null;
  return (
    <>
      <Select<string>
        label={t('Part of')}
        value={own}
        options={[
          { value: '', label: t('A realm of its own') },
          ...others.map((r) => ({ value: r.piece.id, label: (r.piece.name || t('Unnamed territory')) + (r.pieces > 1 ? ` (${r.pieces})` : '') })),
        ]}
        onChange={(v) => {
          if (v === own) return;
          if (v) combineRealm([terr.id], v);
          else separatePieces([terr.id]);
        }}
      />
      {many && (
        <>
          <div className="kv">
            <span>{t('Pieces of the realm')}</span>
            <b>{pieces.length}</b>
          </div>
          {g && (
            <div className="kv">
              <span>{t('Land in all pieces')}</span>
              <b>{formatArea(pieces.reduce((sum, p) => sum + landKm2(g, p.points), 0), units)}</b>
            </div>
          )}
          <button className="btn" onClick={() => useEditor.getState().select(pieces.map((p) => ({ kind: 'territory' as const, id: p.id })))}>
            {t('Select all pieces')}
          </button>
          <Hint>{t('The name, type, colours, border and notes are the same for every piece. Each piece has its own name on the map: shown always, never, or only where the piece lies far from the rest.')}</Hint>
        </>
      )}
    </>
  );
}

/** A territory: its name and kind, its colour and border, its land, and the realm it is a piece of. */
export function TerritoryInspector({ t: terr }: { t: Territory }) {
  const { t } = useTranslation();
  const zoom = useViewInfo((s) => s.zoom);
  const units = useEditor((s) => s.units);
  const upd = (patch: Partial<Territory>, key: string) => updateFeature('territory', terr.id, patch, t('Edit territory'), `${key}:${terr.id}`);
  const territories = useDoc((s) => s.doc.territories);
  const nameShown = terr.autoName ? namedPieces(territories).has(terr.id) : terr.showLabel;
  const g = geo();
  // area on the sphere: sum cell areas inside the polygon would be costly; use per-row trapezoids
  const pts = outlineCurve(terr, 1, 4);
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x1, y1] = pts[j];
    const [x2, y2] = pts[i];
    const kx = (g.kmPerCellX((y1 + y2) / 2));
    area += (x1 * y2 - x2 * y1) * kx * g.kmPerCellY;
  }
  area = Math.abs(area) / 2;
  return (
    <>
      <TextField label={t('Name')} value={terr.name} onChange={(v) => upd({ name: v }, 'name')} />
      <Select<TerritoryType> label={t('Type')} value={terr.type} options={TERRITORY_TYPES.map((x) => ({ value: x, label: t(TERRITORY_TYPE_LABELS[x]) }))} onChange={(v) => upd({ type: v }, 'type')} />
      <div className="kv">
        <span>{t('Area inside the border')}</span>
        <b>{formatArea(area, units)}</b>
      </div>
      <TerritoryLand t={terr} />
      <TerritoryRealm t={terr} />
      <ColorField label={t('Fill colour')} value={terr.color} swatches={SWATCHES} onChange={(v) => upd({ color: v }, 'color')} />
      <Slider label={t('Fill opacity')} value={terr.fillOpacity} min={0} max={0.9} onChange={(v) => upd({ fillOpacity: v }, 'fill')} format={(v) => `${Math.round(v * 100)}%`} />
      {terr.seed && (
        <>
          <Hint>{t('Filled between borders: its edge is the border lines around it and the shore. Move a border, and it follows.')}</Hint>
          <div className="grid2">
            <button className="btn" onClick={retraceNow} title={t('Fit it again to the borders and the shore as they are now')}>
              {t('Trace again')}
            </button>
            <button className="btn" onClick={() => updateFeature('territory', terr.id, { seed: undefined }, t('Free the outline'))} title={t('Keep the outline as it is now and stop following the borders')}>
              {t('Free the outline')}
            </button>
          </div>
        </>
      )}
      <Toggle
        label={t('A line of its own around it')}
        checked={!terr.fillOnly}
        onChange={(v) => upd({ fillOnly: !v || undefined }, 'fillonly')}
        hint={terr.fillOnly ? t('Off: only the fill is drawn; the lines between realms are the borders drawn with the Border tool.') : undefined}
      />
      {!terr.fillOnly && (
      <>
      <ColorField label={t('Border colour')} value={terr.borderColor} swatches={['#2b2016', '#5a1f14', '#1f3550', '#2a4d30', '#ffffff']} onChange={(v) => upd({ borderColor: v }, 'bcolor')} />
      <div className="grid2">
        <Select<BorderStyle>
          label={t('Border')}
          value={terr.borderStyle}
          options={[
            { value: 'solid', label: t('Solid') },
            { value: 'dashed', label: t('Dashed') },
            { value: 'dotted', label: t('Dotted') },
            { value: 'double', label: t('Double') },
          ]}
          onChange={(v) => upd({ borderStyle: v }, 'bstyle')}
        />
        <NumberField label={t('Width')} value={terr.borderWidth} min={0.5} max={12} step={0.5} suffix="px" onChange={(v) => upd({ borderWidth: v }, 'bw')} />
      </div>
      </>
      )}
      {terr.realm ? (
        <>
          <Select<'auto' | 'show' | 'hide'>
            label={t('Name on the map')}
            value={terr.autoName ? 'auto' : terr.showLabel ? 'show' : 'hide'}
            options={[
              { value: 'auto', label: t('When far from the rest') },
              { value: 'show', label: t('Always') },
              { value: 'hide', label: t('Never') },
            ]}
            onChange={(v) => upd({ autoName: v === 'auto', showLabel: v === 'show' }, 'showlabel')}
          />
          {terr.autoName && <Hint>{nameShown ? t('This piece carries the name now: it lies far from the realm’s other names, or another realm is closer.') : t('No name here now: the realm’s name stands close enough.')}</Hint>}
        </>
      ) : (
        <Toggle label={t('Show name on map')} checked={terr.showLabel} onChange={(v) => upd({ showLabel: v }, 'showlabel')} />
      )}
      {nameShown && (
        <>
          <Slider label={t('Name size')} value={terr.labelSize * zoom} min={6} max={200} log onChange={(v) => upd({ labelSize: v / zoom }, 'lsize')} format={(v) => `${Math.round(v)} px`} />
          {terr.labelPos && (
            <button className="btn" onClick={() => upd({ labelPos: null }, 'lpos')}>
              {t('Re-centre name')}
            </button>
          )}
        </>
      )}
      <TextField label={t('Notes')} value={terr.description} multiline onChange={(v) => upd({ description: v }, 'desc')} />
      <Hint>
        {fixedOutline(terr)
          ? t('Drag the gold handle to move the name. An outline this detailed has no corners to drag.')
          : t('Drag corner handles to reshape, the gold handle to move the name. Double-click the border to add a corner; Alt-click a corner to remove it.')}
      </Hint>
      <Actions locked={terr.locked} hidden={terr.hidden} onLock={() => upd({ locked: !terr.locked }, 'lock')} onHide={() => upd({ hidden: !terr.hidden }, 'hide')} />
    </>
  );
}
