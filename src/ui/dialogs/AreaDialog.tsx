import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { editor } from '../../editor/Editor';
import { AREA_CELLS, AREA_CELLS_FINE, areaWeight, nextAreaName, rectKm } from '../../model/areas';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { check, createArea, formatBytes, formatCell, problemText } from '../../tools/areaTool';
import { Segmented, TextField } from '../controls/controls';
import { Modal } from './Modal';

/** Confirming a frame placed with the area tool: its name, its detail, its size and what it will weigh. */
export function AreaDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const r = useEditor((s) => s.areaPending);
  const units = useEditor((s) => s.units);
  const areas = useDoc((s) => s.doc.areas);
  const [name, setName] = useState(() => nextAreaName(areas, t('Detail area')));
  const ok = (cells: number) => (r ? !check(r, undefined, cells).problem : false);
  // (an area too big for the usual grid can still be one with the finer grid)
  const [cells, setCells] = useState(() => (ok(AREA_CELLS) ? AREA_CELLS : AREA_CELLS_FINE));
  const close = () => set({ dialog: null, areaPending: null });
  if (!r || !editor.model) return null;
  const c = check(r, undefined, cells);
  const { wKm, hKm } = rectKm(editor.model.geo, r);
  const w = areaWeight(c.nx, c.ny);
  const create = () => {
    if (createArea(r, name.trim() || nextAreaName(areas, t('Detail area')), cells)) close();
  };
  return (
    <Modal
      title={t('New detail area')}
      onClose={close}
      footer={
        <div className="btn-row end">
          <button className="btn" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="btn primary" onClick={create} disabled={!!c.problem}>
            {t('Create area')}
          </button>
        </div>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <TextField label={t('Name')} value={name} onChange={setName} autoFocus />
      </form>
      <Segmented
        label={t('Detail')}
        value={String(cells)}
        options={[
          { value: String(AREA_CELLS), label: t('Usual'), title: ok(AREA_CELLS) ? undefined : problemText(check(r, undefined, AREA_CELLS), r) },
          { value: String(AREA_CELLS_FINE), label: t('Fine') },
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
        {c.parent && (
          <div>
            <span>{t('Lies in')}</span>
            <b>{c.parent.name}</b>
          </div>
        )}
        <div>
          <span>{t('On disk')}</span>
          <b>{t('nothing until its relief is made, then about {size}', { size: formatBytes(w.disk) })}</b>
        </div>
        <div>
          <span>{t('In memory')}</span>
          <b>{t('{size} while it is open', { size: formatBytes(w.memory) })}</b>
        </div>
      </div>
      {c.problem && <p className="error-text">{problemText(c, r)}</p>}
      <p className="muted">{t('Its relief is made on the first edit inside it. Areas can lie apart or one inside another.')}</p>
    </Modal>
  );
}
