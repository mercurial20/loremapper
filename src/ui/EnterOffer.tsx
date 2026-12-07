import { LogIn, SquareDashed, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { enterArea } from '../editor/areas';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';

/** How long the way into a place just made is shown, ms. */
const OFFER_MS = 12000;

/**
 * Shown over the map for some seconds after a detail area is made: the way into it, in plain
 * sight. A place is made to be worked in (a settlement generated, its land shaped), and that is
 * done inside it; the button in the list of places was all that led there, and it was not
 * found. The offer goes by itself, at once when the place is entered or removed, and stays
 * while the pointer is on it.
 */
export function EnterOffer() {
  const { t } = useTranslation();
  const id = useEditor((s) => s.enterOffer);
  const inside = useEditor((s) => s.insideArea);
  const set = useEditor((s) => s.set);
  const name = useDoc((s) => (id ? s.doc.areas[id]?.name : undefined));
  // (the place whose offer the pointer is on: it is not taken away from under the hand; another place's offer is not held by it)
  const [heldFor, setHeldFor] = useState<string | null>(null);
  const held = !!id && heldFor === id;
  useEffect(() => {
    if (!id || held) return;
    const timer = setTimeout(() => useEditor.getState().set({ enterOffer: null }), OFFER_MS);
    return () => clearTimeout(timer);
  }, [id, held]);
  if (!id || name === undefined || inside) return null;
  return (
    <div className="projection-banner place-bar enter-offer" role="status" onMouseEnter={() => setHeldFor(id)} onMouseLeave={() => setHeldFor(null)}>
      <SquareDashed size={14} /> <b>{name}</b>
      <span>{t('is made. Enter it to generate a settlement or to shape its land')}</span>
      <button className="btn small primary" onClick={() => enterArea(id, 'offer')} title={t('Work inside the place (a double click on it with Select does the same)')}>
        <LogIn size={13} /> {t('Enter')}
      </button>
      <button className="icon-btn" onClick={() => set({ enterOffer: null })} aria-label={t('Close')} title={t('Close')}>
        <X size={13} />
      </button>
    </div>
  );
}
