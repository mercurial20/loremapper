import { SquareDashed, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setPlaceKind } from '../editor/buildings';
import { editor } from '../editor/Editor';
import { generateVillage } from '../editor/village';
import type { AreaKind } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { PLACE_KINDS } from './placeKinds';

/**
 * Shown over the map while a detail area is being worked in: which one, what it is (a city, a
 * village, a fort, a farm, a battle site, or a place of no kind), and the way out. Being inside
 * a place is a state of its own (its tools shape the place, the view is kept to it), and this is
 * where it is seen and left.
 */
export function PlaceBar() {
  const { t } = useTranslation();
  const id = useEditor((s) => s.insideArea);
  const name = useDoc((s) => (id ? s.doc.areas[id]?.name : undefined));
  const kind = useDoc((s) => (id ? s.doc.areas[id]?.kind : undefined));
  const set = useEditor((s) => s.set);
  if (!id || name === undefined) return null;
  /** A village is generated about the middle of the view, where that lies in the place; about the place's middle otherwise. */
  const generate = () => {
    const a = useDoc.getState().doc.areas[id];
    const cam = editor.renderer?.camera;
    if (!a || !cam) return;
    const inside = cam.x >= a.x && cam.y >= a.y && cam.x <= a.x + a.w && cam.y <= a.y + a.h;
    void generateVillage(id, inside ? [cam.x, cam.y] : [a.x + a.w / 2, a.y + a.h / 2]);
  };
  return (
    <div className="projection-banner place-bar" role="status">
      <SquareDashed size={14} /> <b>{name}</b>
      <select className="place-kind" value={kind ?? 'relief'} onChange={(e) => setPlaceKind(id, e.target.value as AreaKind)} aria-label={t('What this place is')} title={t('What this place is')}>
        {PLACE_KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {t(k.label)}
          </option>
        ))}
      </select>
      {/* (a village can be generated: the other kinds are placed by hand for now) */}
      {(kind === 'village' || kind === 'relief' || kind === undefined) && (
        <button className="btn small" onClick={generate} title={t('A village is made about the middle of the view: a street along level ground, lanes, houses in their yards and fields round them. One step to undo; everything can then be changed by hand.')}>
          <Wand2 size={13} /> {t('Generate a village')}
        </button>
      )}
      <button className="btn small" onClick={() => set({ insideArea: null })} title={t('Leave the area (Esc)')}>
        {t('Leave')}
      </button>
    </div>
  );
}
