import { SquareDashed, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setPlaceKind } from '../editor/buildings';
import { generateCountry, generateTown, generateVillage } from '../editor/village';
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
  /** A village generated in the place: where it stands is chosen from the lie of the land (see editor/village.ts). */
  const generate = () => void generateVillage(id);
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
      {/* (a village and a town can be generated: the other kinds are placed by hand for now) */}
      {(kind === 'village' || kind === 'relief' || kind === undefined) && (
        <button className="btn small" onClick={generate} title={t('A village is made where the lie of the place suits one best: on level dry ground with water at hand, apart from the settlements that are there; with its streets, houses, plots and fields. One step to undo; everything can then be changed by hand.')}>
          <Wand2 size={13} /> {t('Generate a village')}
        </button>
      )}
      {(kind === 'city' || kind === 'relief' || kind === undefined) && (
        <button className="btn small" onClick={() => void generateTown(id)} title={t('A market town is made where the lie of the place suits one best: a market square with its hall, the church and the town hall by it, streets out of it to the roads, some hundreds of houses, close in the middle; and the villages about it are joined to it by road. One step to undo; everything can then be changed by hand.')}>
          <Wand2 size={13} /> {t('Generate a town')}
        </button>
      )}
      {(kind === 'city' || kind === 'relief' || kind === undefined) && (
        <button className="btn small" onClick={() => void generateCountry(id)} title={t('A town is made with its country: the town where the place suits one best, villages about it, as many as the place has room for, and roads joining them all. A place of 6 km and more has room for several villages. One step to undo.')}>
          <Wand2 size={13} /> {t('Town and villages')}
        </button>
      )}
      <button className="btn small" onClick={() => set({ insideArea: null })} title={t('Leave the area (Esc)')}>
        {t('Leave')}
      </button>
    </div>
  );
}
