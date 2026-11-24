import { Globe2 } from 'lucide-react';
import { PROJECTIONS } from '../core/projections';
import { useTranslation } from 'react-i18next';
import { useEditor } from '../store/editorStore';

/** Shown while a planet is viewed in another projection. */
export function ProjectionBanner() {
  const { t } = useTranslation();
  const vp = useEditor((s) => s.viewProjection);
  const readOnly = useEditor((s) => s.readOnly);
  const set = useEditor((s) => s.set);
  if (!vp) return null;
  const name = PROJECTIONS.find((p) => p.id === vp.id)?.name ?? vp.id;
  return (
    <div className="projection-banner" role="status">
      <Globe2 size={14} /> <b>{t(name)}</b> <span>{readOnly ? t('Drag to turn, pinch to zoom') : t('View only: drag to look around, Info shows what is there')}</span>
      <button className="btn small" onClick={() => set({ viewProjection: null })}>
        {readOnly ? t('Flat map') : t('Edit map')}
      </button>
    </div>
  );
}
