import { SquareDashed } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';

/**
 * Shown over the map while a detail area is being worked in: which one, and the way out. Being
 * inside a place is a state of its own (its tools shape the place, the view is kept to it), and
 * this is where it is seen and left.
 */
export function PlaceBar() {
  const { t } = useTranslation();
  const id = useEditor((s) => s.insideArea);
  const name = useDoc((s) => (id ? s.doc.areas[id]?.name : undefined));
  const set = useEditor((s) => s.set);
  if (!id || name === undefined) return null;
  return (
    <div className="projection-banner place-bar" role="status">
      <SquareDashed size={14} /> <b>{name}</b> <span>{t('You are inside this place')}</span>
      <button className="btn small" onClick={() => set({ insideArea: null })} title={t('Leave the area (Esc)')}>
        {t('Leave')}
      </button>
    </div>
  );
}
