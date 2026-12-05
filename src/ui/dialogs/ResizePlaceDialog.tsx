import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { editor } from '../../editor/Editor';
import { EXAMPLES_KM, HEAVY_KM, check, flyTo, formatBytes, formatCell, problemText, resizeArea } from '../../editor/areas';
import { AREA_MIN_KM, PLACE_MAX_KM, placeWeight, rectAround, rectKm } from '../../model/areas';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { MeasureField, Row, Segmented } from '../controls/controls';
import { Modal } from './Modal';

/**
 * A place's size changed: its frame is made larger or smaller about its middle (its corners on
 * the map move it any other way). The place is the same, a metre a cell: what was made in it
 * stays where it is in the world, and what a smaller frame leaves outside is hidden, not removed.
 * The size is chosen from a few at hand or typed; what the place weighs worked over whole is told
 * before it is changed, and a heavy one is called so.
 */
export function ResizePlaceDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const id = useEditor((s) => s.areaExpand);
  const units = useEditor((s) => s.units);
  const place = useDoc((s) => (id ? s.doc.areas[id] : undefined));
  const m = editor.model;
  const [size, setSize] = useState(() => {
    if (!place || !m) return { w: 2, h: 2 };
    const { wKm, hKm } = rectKm(m.geo, place);
    // (the size at hand next above its own; none: its own)
    const next = EXAMPLES_KM.find((km) => km > Math.max(wKm, hKm) * 1.05);
    return next ? { w: next, h: next } : { w: Math.round(wKm * 10) / 10, h: Math.round(hKm * 10) / 10 };
  });
  const close = () => set({ dialog: null, areaExpand: null });
  if (!place || !m || !id) return null;
  const geo = m.geo;
  const own = rectKm(geo, place);
  const rect = rectAround(geo, geo.wrapX(place.x + place.w / 2), place.y + place.h / 2, size.w, size.h);
  const c = check(rect, id);
  const f = c.rect ?? rect;
  const { wKm, hKm } = rectKm(geo, f);
  const cellM = c.cellKm * 1000;
  const weight = placeWeight(wKm, hKm, cellM);
  const smaller = wKm < own.wKm - 1e-6 || hKm < own.hKm - 1e-6;
  const same = f.x === place.x && f.y === place.y && f.w === place.w && f.h === place.h;
  const preset = EXAMPLES_KM.find((km) => size.w === km && size.h === km);
  const apply = () => {
    if (!resizeArea(id, rect)) return;
    close();
    flyTo(f);
  };
  return (
    <Modal
      title={t('Size of “{name}”', { name: place.name })}
      onClose={close}
      footer={
        <div className="btn-row end">
          <button className="btn" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="btn primary" onClick={apply} disabled={!!c.problem || same}>
            {t('Change size')}
          </button>
        </div>
      }
    >
      <p className="muted">{t('The frame is made larger or smaller about its middle. The place stays the same: what is made in it stays where it is.')}</p>
      <Segmented label={t('Size')} value={preset ? String(preset) : ''} options={EXAMPLES_KM.map((km) => ({ value: String(km), label: formatLength(km, units) }))} onChange={(v) => setSize({ w: Number(v), h: Number(v) })} />
      <Row>
        <MeasureField label={t('Width')} kind="length" value={size.w} min={AREA_MIN_KM} max={PLACE_MAX_KM} step={{ metric: 0.5, imperial: 0.5 }} onChange={(w) => setSize((s) => ({ ...s, w }))} />
        <MeasureField label={t('Height')} kind="length" value={size.h} min={AREA_MIN_KM} max={PLACE_MAX_KM} step={{ metric: 0.5, imperial: 0.5 }} onChange={(h) => setSize((s) => ({ ...s, h }))} />
      </Row>
      <div className="planet-stats">
        <div>
          <span>{t('Now')}</span>
          <b>
            {formatLength(own.wKm, units)} × {formatLength(own.hKm, units)}
          </b>
        </div>
        <div>
          <span>{t('Will be')}</span>
          <b>
            {formatLength(wKm, units)} × {formatLength(hKm, units)}
          </b>
        </div>
        <div>
          <span>{t('Cell')}</span>
          <b>{formatCell(c.cellKm, units)}</b>
        </div>
        <div>
          <span>{t('Worked over whole')}</span>
          <b>{t('{memory} in memory, about {disk} on disk', { memory: formatBytes(weight.memory), disk: formatBytes(weight.disk) })}</b>
        </div>
      </div>
      {c.problem && <p className="error-text">{problemText(c, rect)}</p>}
      {!c.problem && Math.max(wKm, hKm) > HEAVY_KM && (
        <p className="error-text">
          {t('This is a heavy place. Worked over whole it takes {memory} of memory, and nothing stops you: watch the memory yourself. If you want many such places on one map (cities, say), keep each to {km} or less.', {
            memory: formatBytes(weight.memory),
            km: formatLength(HEAVY_KM, units),
          })}
        </p>
      )}
      {!c.problem && smaller && <p className="muted">{t('What was made outside the new frame is hidden, not removed: it comes back when the frame is drawn over it again.')}</p>}
      <p className="muted">
        {t('A place worked over whole weighs: {list}.', {
          list: EXAMPLES_KM.map((km) => t('{size} — {memory}', { size: `${formatLength(km, units)} × ${formatLength(km, units)}`, memory: formatBytes(placeWeight(km, km, cellM).memory) })).join(', '),
        })}
      </p>
    </Modal>
  );
}
