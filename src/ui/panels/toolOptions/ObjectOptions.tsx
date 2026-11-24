import { useAssets } from '../../../assets/library';
import { formatLength } from '../../../core/units';
import { editor } from '../../../editor/Editor';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { ICON_SHARE_MAX, ICON_SHARE_MIN, mapSpan } from '../../../model/names';
import { Hint, Segmented, Select, Slider, Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';

/** The Symbol tool: the symbol in hand, single or stamped, the layer and the size. */
export function ObjectOptions() {
  const { t } = useTranslation();
  const { assetId, stamp, set, activeObjectLayer, units } = useEditor();
  const layers = useDoc((s) => s.doc.objectLayers);
  // sizes are on the map: a share of its shorter side, shown in km
  const model = editor.model;
  const spanKm = model ? mapSpan(model.W, model.H) * model.geo.kmPerCellY : 1000;
  const assets = useAssets((s) => s.assets);
  const a = assets.find((x) => x.id === assetId);
  return (
    <>
      <div className="asset-current">
        {a ? (
          <>
            <img src={a.url} alt="" />
            <div>
              <b>{t(a.name)}</b>
              <small>{t(a.category)}</small>
            </div>
          </>
        ) : (
          <div className="empty">{t('No asset chosen')}</div>
        )}
        <button className="btn" onClick={() => set({ assetPanelOpen: true })}>
          {t('Library…')}
        </button>
      </div>
      <Segmented
        value={stamp.mode}
        onChange={(v) => set({ stamp: { ...stamp, mode: v } })}
        options={[
          { value: 'single', label: t('Single'), title: t('Click to place one object') },
          { value: 'stamp', label: t('Stamp brush'), title: t('Drag to place many') },
        ]}
      />
      <Select
        label={t('Place on layer')}
        value={activeObjectLayer}
        options={layers.map((l) => ({ value: l.id, label: t(l.name) + (l.locked ? ' ' + t('(locked)') : '') }))}
        onChange={(v) => set({ activeObjectLayer: v })}
      />
      <Slider label={t('Size on the map')} value={stamp.share} min={ICON_SHARE_MIN} max={ICON_SHARE_MAX} log onChange={(v) => set({ stamp: { ...stamp, share: v } })} format={(v) => formatLength(v * spanKm, units)} hint={t('[ and ] keys')} />
      {stamp.mode === 'stamp' && (
        <>
          <Slider label={t('Spacing')} value={stamp.spacingShare} min={ICON_SHARE_MIN} max={ICON_SHARE_MAX} log onChange={(v) => set({ stamp: { ...stamp, spacingShare: v } })} format={(v) => formatLength(v * spanKm, units)} />
          <Slider label={t('Random scale')} value={stamp.randomScale} min={0} max={0.9} onChange={(v) => set({ stamp: { ...stamp, randomScale: v } })} format={(v) => `±${Math.round(v * 100)}%`} />
          <Slider label={t('Random rotation')} value={stamp.randomRotation} min={0} max={180} step={1} onChange={(v) => set({ stamp: { ...stamp, randomRotation: v } })} format={(v) => `±${Math.round(v)}°`} />
          <Toggle label={t('Random mirroring')} checked={stamp.randomFlip} onChange={(v) => set({ stamp: { ...stamp, randomFlip: v } })} />
        </>
      )}
      <Hint>{t('Every object is placed at this size on the map, whatever the zoom. Resize one with the handles on its corners and sides. Drag assets straight from the library onto the map, too.')}</Hint>
    </>
  );
}
