import { Eye, EyeOff, ImagePlus, Lock, LockOpen, Move, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { assetLibrary } from '../../../assets/library';
import { editor } from '../../../editor/Editor';
import { Toggle } from '../../controls/controls';
import { track } from '../../../analytics';
import { setReference } from '../../../editor/commands';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { useTranslation } from 'react-i18next';

/** Where a picture lands: fitted inside the map, keeping its proportions, centred. */
function fitToMap(width: number, height: number, stretch: boolean) {
  const m = editor.model!;
  if (stretch) return { x: 0, y: 0, w: m.W, h: m.H };
  const a = height / Math.max(1, width);
  const w = a * m.W <= m.H ? m.W : m.H / a;
  const h = w * a;
  return { x: (m.W - w) / 2, y: (m.H - h) / 2, w, h };
}

/** The tracing picture: add one, fade it, place it, lock it, keep it out of exports, remove it. */
export function ReferenceItem() {
  const { t } = useTranslation();
  const ref = useDoc((s) => s.doc.reference);
  const editing = useEditor((s) => s.referenceEdit);
  const set = useEditor((s) => s.set);
  const notify = useEditor((s) => s.notify);
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(true);
  const pick = async (f: File) => {
    try {
      const { id, width, height } = await assetLibrary.importReference(f);
      const rect = fitToMap(width, height, false);
      setReference({ assetId: id, ...rect, opacity: 0.5, visible: true, locked: false, inExport: true }, ref ? t('Replace reference image') : t('Add reference image'));
      set({ referenceEdit: true });
      track('reference_image_added');
      notify(t('Drag the picture to place it, drag a corner to resize (Shift: free proportions). Esc when done.'));
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), 'error');
    }
  };
  const input = (
    <input
      ref={fileRef}
      type="file"
      hidden
      accept="image/png,image/jpeg,image/webp"
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void pick(f);
      }}
    />
  );
  if (!ref)
    return (
      <li className="layer-item reference-empty">
        <button className="btn small add-layer" onClick={() => fileRef.current?.click()} title={t('A picture to trace from, for example a map made in another tool')}>
          <ImagePlus size={13} /> {t('Add reference image…')}
        </button>
        {input}
      </li>
    );
  return (
    <li className={'layer-item' + (ref.visible ? '' : ' off')}>
      <div className="layer-row">
        <button className="icon-btn small" onClick={() => setReference({ visible: !ref.visible }, ref.visible ? t('Hide reference image') : t('Show reference image'))} title={ref.visible ? t('Hide') : t('Show')}>
          {ref.visible ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
        <button className="layer-name" onClick={() => setOpen(!open)} title={t('A picture to trace from; it never changes your terrain')}>
          {t('Reference image')}
        </button>
        <button
          className={'icon-btn small' + (ref.locked ? ' on' : '')}
          onClick={() => {
            setReference({ locked: !ref.locked }, ref.locked ? t('Unlock reference image') : t('Lock reference image'));
            if (!ref.locked) set({ referenceEdit: false });
          }}
          title={ref.locked ? t('Unlock to move or resize') : t('Lock in place')}
        >
          {ref.locked ? <Lock size={13} /> : <LockOpen size={13} />}
        </button>
      </div>
      {open && (
        <div className="layer-detail reference-detail">
          <label>
            {t('Opacity')}
            <input type="range" min={0.05} max={1} step={0.01} value={ref.opacity} onChange={(e) => setReference({ opacity: parseFloat(e.target.value) }, t('Reference opacity'), 'ref-opacity')} />
            <output>{Math.round(ref.opacity * 100)}%</output>
          </label>
          <div className="btn-row">
            <button className={'btn small' + (editing ? ' on' : '')} disabled={ref.locked} onClick={() => set({ referenceEdit: !editing })} title={ref.locked ? t('Unlock it first') : t('Drag to move, drag a corner to resize')}>
              <Move size={13} /> {editing ? t('Done') : t('Move & resize')}
            </button>
            <button className="btn small" disabled={ref.locked} onClick={() => setReference(fitToMapOf(ref.assetId, false), t('Fit reference image'))} title={t('Fit inside the map, keeping its proportions')}>
              {t('Fit')}
            </button>
            <button className="btn small" disabled={ref.locked} onClick={() => setReference(fitToMap(1, 1, true), t('Stretch reference image'))} title={t('Cover the whole map exactly (for a world map with the same proportions)')}>
              {t('Stretch to map')}
            </button>
          </div>
          <Toggle label={t('Include in image exports')} checked={ref.inExport} onChange={(v) => setReference({ inExport: v }, t('Reference in exports'))} />
          <div className="btn-row">
            <button className="btn small" onClick={() => fileRef.current?.click()}>
              <ImagePlus size={13} /> {t('Replace…')}
            </button>
            <button
              className="btn small danger"
              onClick={() => {
                set({ referenceEdit: false });
                setReference(null, t('Remove reference image'));
              }}
            >
              <Trash2 size={13} /> {t('Remove')}
            </button>
          </div>
          {input}
        </div>
      )}
    </li>
  );
}

/** Fit using the stored picture's own proportions. */
function fitToMapOf(assetId: string, stretch: boolean) {
  const info = assetLibrary.referenceSize(assetId);
  return fitToMap(info?.width ?? 1, info?.height ?? 1, stretch);
}
