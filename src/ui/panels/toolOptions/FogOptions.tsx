import { CloudFog, Eye, Sun } from 'lucide-react';
import { editor } from '../../../editor/Editor';
import { useEditor } from '../../../store/editorStore';
import { pushTileChange } from '../../../editor/rasterHistory';
import { Hint, Segmented, Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { BrushControls } from './BrushControls';

/** The Fog tool: hide or reveal, the brush, the whole map at once, and how the editor shows fog. */
export function FogOptions() {
  const { t } = useTranslation();
  const fogMode = useEditor((s) => s.fogMode);
  const fogPreview = useEditor((s) => s.fogPreview);
  const set = useEditor((s) => s.set);
  const fillFog = (value: number) => {
    const m = editor.model;
    if (!m) return;
    const change = m.replaceLayer('fog', null, value);
    pushTileChange(change, value ? t('Cover map with fog') : t('Clear all fog'), m);
  };
  return (
    <>
      <Segmented
        value={fogMode}
        onChange={(v) => set({ fogMode: v })}
        options={[
          { value: 'hide', label: <><CloudFog size={14} /> {t('Hide')}</>, title: t('Paint fog over unexplored land') },
          { value: 'reveal', label: <><Sun size={14} /> {t('Reveal')}</>, title: t('Clear fog from explored areas') },
        ]}
      />
      <BrushControls group="fog" />
      <Hint>{t('Opacity sets fog density — paint at 50% for haze players can partly see through. Hold Shift/Alt to invert.')}</Hint>
      <div className="btn-row">
        <button className="btn" onClick={() => fillFog(255)}>{t('Cover entire map')}</button>
        <button className="btn" onClick={() => fillFog(0)}>{t('Clear all fog')}</button>
      </div>
      <Toggle label={t('See through fog (editor)')} checked={fogPreview} onChange={(v) => set({ fogPreview: v })} hint={t('Show hidden content dimmed. Turn off to preview exactly what players see.')} />
      {!fogPreview && (
        <Hint>
          <Eye size={12} /> {t('Player view: fogged areas are fully opaque.')}
        </Hint>
      )}
    </>
  );
}
