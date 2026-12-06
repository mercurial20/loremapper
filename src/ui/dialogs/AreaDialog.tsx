import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { editor } from '../../editor/Editor';
import { nextAreaName, placeWeight, rectKm } from '../../model/areas';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { EXAMPLES_KM, HEAVY_KM, check, createArea, formatBytes, formatCell, problemText } from '../../editor/areas';
import { TextField } from '../controls/controls';
import { Modal } from './Modal';

/**
 * Confirming a frame placed with the area tool: its name, its size, its cell, and what it will
 * weigh. A place has a cell of about a metre whatever its size, and weighs by what is made in it:
 * a large one worked over whole is hundreds of megabytes, which is said here, plainly, before it
 * is made, with what smaller ones weigh.
 */
export function AreaDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const r = useEditor((s) => s.areaPending);
  const units = useEditor((s) => s.units);
  const areas = useDoc((s) => s.doc.areas);
  const [name, setName] = useState(() => nextAreaName(areas, t('Detail area')));
  const close = () => set({ dialog: null, areaPending: null });
  if (!r || !editor.model) return null;
  const c = check(r);
  const f = c.rect ?? r;
  const { wKm, hKm } = rectKm(editor.model.geo, f);
  const cellM = c.cellKm * 1000;
  const w = placeWeight(wKm, hKm, cellM);
  const heavy = Math.max(wKm, hKm) > HEAVY_KM;
  const create = () => {
    const id = createArea(r, name.trim() || nextAreaName(areas, t('Detail area')));
    if (!id) return;
    close();
    // (the place is made: the pointer no longer carries the frame of another one, and the way into this one is shown in plain sight)
    useEditor.getState().setTool('select');
    set({ enterOffer: id });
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
        {c.parent && (
          <div>
            <span>{t('Lies in')}</span>
            <b>{c.parent.name}</b>
          </div>
        )}
        <div>
          <span>{t('Weighs now')}</span>
          <b>{t('nothing: only what is made in it is kept')}</b>
        </div>
        <div>
          <span>{t('Worked over whole')}</span>
          <b>{t('{memory} in memory, about {disk} on disk', { memory: formatBytes(w.memory), disk: formatBytes(w.disk) })}</b>
        </div>
      </div>
      {c.problem && <p className="error-text">{problemText(c, r)}</p>}
      {heavy && !c.problem && (
        <p className="error-text">
          {t('This is a heavy place. Worked over whole it takes {memory} of memory, and nothing stops you: watch the memory yourself. If you want many such places on one map (cities, say), keep each to {km} or less.', {
            memory: formatBytes(w.memory),
            km: formatLength(HEAVY_KM, units),
          })}
        </p>
      )}
      <p className="muted">
        {t('A place worked over whole weighs: {list}.', {
          list: EXAMPLES_KM.map((km) => t('{size} — {memory}', { size: `${formatLength(km, units)} × ${formatLength(km, units)}`, memory: formatBytes(placeWeight(km, km, cellM).memory) })).join(', '),
        })}
      </p>
      <p className="muted">{t('Every place has the same fine cell, whatever its size. Its land is made where you look and kept where you work.')}</p>
    </Modal>
  );
}
