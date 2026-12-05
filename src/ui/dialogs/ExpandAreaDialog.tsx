import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { editor } from '../../editor/Editor';
import { check, createArea, flyTo, formatBytes, formatCell, problemText } from '../../editor/areas';
import { AREA_CELLS, AREA_CELLS_FINE, GROW_TO_KM, areaWeight, gridOf, grownRect, largestSideKm, nextAreaName, rectKm } from '../../model/areas';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { MeasureField, Row, Segmented } from '../controls/controls';
import { ResizePlaceDialog } from './ResizePlaceDialog';
import { Modal } from './Modal';

/** The size of a place changed: a place on the lattice has its own frame changed; an area made before is grown by a larger place about it. */
export function ExpandAreaDialog() {
  const id = useEditor((s) => s.areaExpand);
  const lattice = useDoc((s) => (id ? s.doc.areas[id]?.lattice : undefined));
  return lattice ? <ResizePlaceDialog /> : <ExpandOldAreaDialog />;
}

/**
 * Growing an area made before: a larger place is made about it, with a coarser cell, and the place itself
 * stays within, its fine grid and all that was made on it as they are. The size is chosen from a
 * few at hand or typed; the cell it comes to and what it will weigh are told before it is made.
 */
function ExpandOldAreaDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const id = useEditor((s) => s.areaExpand);
  const units = useEditor((s) => s.units);
  const areas = useDoc((s) => s.doc.areas);
  const inner = id ? areas[id] : undefined;
  const m = editor.model;
  const at = (km: number, grid: number) => (inner && m ? check(grownRect(m.geo, m, inner, km, km), undefined, grid) : null);
  // (the first size at hand that can be had with the fine grid; else the first with the usual one)
  const [cells, setCells] = useState(() => (GROW_TO_KM.some((km) => at(km, AREA_CELLS_FINE)?.problem === null) ? AREA_CELLS_FINE : AREA_CELLS));
  const [size, setSize] = useState(() => {
    const km = GROW_TO_KM.find((k) => at(k, cells)?.problem === null) ?? GROW_TO_KM[0];
    return { w: km, h: km };
  });
  const close = () => set({ dialog: null, areaExpand: null });
  if (!inner || !m) return null;
  const geo = m.geo;
  const rect = grownRect(geo, m, inner, size.w, size.h);
  const c = check(rect, undefined, cells);
  const { wKm, hKm } = rectKm(geo, rect);
  const own = rectKm(geo, inner);
  const innerCell = gridOf(geo, inner).cellKm;
  const weight = areaWeight(c.nx, c.ny);
  const most = largestSideKm(geo, inner.y + inner.h / 2, cells);
  const preset = GROW_TO_KM.find((km) => size.w === km && size.h === km);
  const make = () => {
    if (!createArea(rect, nextAreaName(areas, t('Detail area')), cells)) return;
    close();
    flyTo(rect);
  };
  return (
    <Modal
      title={t('Expand “{name}”', { name: inner.name })}
      onClose={close}
      footer={
        <div className="btn-row end">
          <button className="btn" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="btn primary" onClick={make} disabled={!!c.problem}>
            {t('Expand')}
          </button>
        </div>
      }
    >
      <p className="muted">{t('A larger place is made around this one. This one stays inside as it is, with its own fine grid and everything made on it.')}</p>
      <Segmented
        label={t('Size')}
        value={preset ? String(preset) : ''}
        options={GROW_TO_KM.map((km) => {
          const p = at(km, cells)?.problem;
          return { value: String(km), label: formatLength(km, units), title: p ? t('Cannot be had with this grid') : undefined };
        })}
        onChange={(v) => setSize({ w: Number(v), h: Number(v) })}
      />
      <Row>
        <MeasureField label={t('Width')} kind="length" value={size.w} min={own.wKm} max={most} step={{ metric: 0.5, imperial: 0.5 }} onChange={(w) => setSize((s) => ({ ...s, w }))} />
        <MeasureField label={t('Height')} kind="length" value={size.h} min={own.hKm} max={most} step={{ metric: 0.5, imperial: 0.5 }} onChange={(h) => setSize((s) => ({ ...s, h }))} />
      </Row>
      <Segmented
        label={t('Detail')}
        value={String(cells)}
        options={[
          { value: String(AREA_CELLS), label: t('Usual'), title: t('A grid of 1024 cells: a quarter of the memory, a cell twice as coarse') },
          { value: String(AREA_CELLS_FINE), label: t('Fine'), title: t('A grid of 2048 cells') },
        ]}
        onChange={(v) => setCells(Number(v))}
      />
      <div className="planet-stats">
        <div>
          <span>{t('Size')}</span>
          <b>
            {formatLength(wKm, units)} × {formatLength(hKm, units)}
          </b>
        </div>
        <div>
          <span>{t('Cell')}</span>
          <b>{formatCell(c.cellKm, units)}</b>
        </div>
        <div>
          <span>{t('Grid')}</span>
          <b>
            {c.nx} × {c.ny}
          </b>
        </div>
        <div>
          <span>{t('The place inside')}</span>
          <b>{t('keeps its cell of {size}', { size: formatCell(innerCell, units) })}</b>
        </div>
        <div>
          <span>{t('In memory')}</span>
          <b>{t('{size} while it is open', { size: formatBytes(weight.memory) })}</b>
        </div>
        <div>
          <span>{t('On disk')}</span>
          <b>{t('nothing until its relief is made, then about {size}', { size: formatBytes(weight.disk) })}</b>
        </div>
      </div>
      {c.problem && (
        <p className="error-text">
          {c.problem === 'holds' ? t('Too small for this grid: the place inside must stay at least 4 times finer than the one around it. Choose a larger size, or the usual grid.') : problemText(c, rect)}
        </p>
      )}
    </Modal>
  );
}
