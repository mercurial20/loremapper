import { Trash2 } from 'lucide-react';
import { formatHeight } from '../../../core/units';
import { formatPlace } from '../../format';
import { annotatePeak, removePeak } from '../../../editor/commands';
import type { NameStyleKey, PeakAnnotation } from '../../../model/types';
import { peakNameGroup, peakNameStyle } from '../../../model/names';
import { ownStylePatch } from '../../../editor/names';
import { ItemNameStyle } from '../NameStyles';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Hint, TextField } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { geo, longSide } from './shared';

/** A peak: its name, its elevation and place as the land has them now, and whether it is marked as significant (a peak the terrain no longer has is said to be gone). */
export function PeakInspector({ id }: { id: string }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const peak = useEditor((s) => s.peaks.find((p) => p.id === id));
  const doc = useDoc((s) => s.doc);
  if (!peak) return <Hint>{t('This peak no longer exists — the terrain changed.')}</Hint>;
  const g = geo();
  const ann = peak.annotationId ? doc.peaks[peak.annotationId] : undefined;
  // (a peak given a style is remembered, as a named one is; the selection follows it)
  const annotateKeep = (patch: Partial<PeakAnnotation>) => {
    const annId = annotatePeak(peak, patch);
    if (!peak.annotationId) useEditor.getState().select([{ kind: 'peak', id: annId }]);
  };
  return (
    <>
      <TextField label={t('Name')} value={peak.name} placeholder={t('e.g. Mount Varr')} onChange={(v) => {
        const annId = annotatePeak(peak, { name: v });
        if (!peak.annotationId) useEditor.getState().select([{ kind: 'peak', id: annId }]);
      }} />
      <div className="kv">
        <span>{t('Elevation')}</span>
        <b>{formatHeight(peak.elevation, units)}</b>
      </div>
      <div className="kv">
        <span>{t('Location')}</span>
        <b>{formatPlace(g, peak.x, peak.y, units)}</b>
      </div>
      <div className="kv">
        <span>{t('Status')}</span>
        <b>{peak.designated ? t('Designated (always shown)') : t('Detected automatically')}</b>
      </div>
      <ItemNameStyle
        group={peakNameGroup(doc, ann).id}
        onGroup={(id) => annotateKeep({ nameGroup: id })}
        style={peakNameStyle(doc, ann, longSide())}
        own={Object.keys(ann?.nameStyle ?? {}) as NameStyleKey[]}
        onSet={(k, v) => annotateKeep({ nameStyle: ownStylePatch(ann?.nameStyle, k, v) })}
        onReset={(k) => annotateKeep({ nameStyle: ownStylePatch(ann?.nameStyle, k, undefined) })}
        onResetAll={() => annotateKeep({ nameStyle: undefined })}
        sample={peak.name || formatHeight(peak.elevation, units)}
      />
      <Hint>{t('The height updates live as you sculpt. Designated peaks follow the summit if it moves slightly.')}</Hint>
      <div className="btn-row">
        {!peak.designated && (
          <button className="btn" onClick={() => {
            const annId = annotatePeak(peak, {});
            useEditor.getState().select([{ kind: 'peak', id: annId }]);
          }}>
            {t('Mark as significant')}
          </button>
        )}
        <button className="btn danger" onClick={() => {
          removePeak(peak.id);
          useEditor.getState().select([]);
        }}>
          <Trash2 size={14} /> {t('Remove peak')}
        </button>
      </div>
    </>
  );
}
