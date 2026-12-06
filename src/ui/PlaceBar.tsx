import { Check, MapPin, Shuffle, SquareDashed, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setPlaceKind } from '../editor/buildings';
import { buildPreviewed, dropPreview, generateCountry, offerSites, pickSite, previewSettlement } from '../editor/village';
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
  const pick = useEditor((s) => s.sitePick);
  const plan = useEditor((s) => s.planPreview);
  const townSize = useEditor((s) => s.townSize);
  if (!id || name === undefined) return null;
  // (a settlement's site is being chosen: the offers, each with what speaks for it; the map takes the click too)
  if (pick && pick.area === id)
    return (
      <div className="projection-banner place-bar site-pick" role="status">
        <MapPin size={14} /> <b>{pick.what === 'town' ? t('Where is the town to stand?') : t('Where is the village to stand?')}</b>
        {pick.sites.map((site, i) => (
          <button key={i} className={i === 0 ? 'btn small primary' : 'btn small'} onClick={() => void pickSite(site.x, site.y, i)} title={i === 0 ? t('The site the lie of the place suits best') : undefined}>
            {i + 1} · {site.why.map((w) => t(w)).join(', ')}
          </button>
        ))}
        <span className="site-pick-own">{t('or click any place of your own on the map')}</span>
        <button className="btn small" onClick={() => set({ sitePick: null })} title={t('Give up (Esc)')}>
          {t('Cancel')}
        </button>
      </div>
    );
  // (a settlement's plan is shown, nothing built: build it, see another plan of the same site, try another place, or give it up)
  if (plan && plan.area === id)
    return (
      <div className="projection-banner place-bar site-pick" role="status">
        <MapPin size={14} />{' '}
        <b>{plan.what === 'town' ? t('The town as planned: {n} buildings', { n: plan.buildings }) : t('The village as planned: {n} buildings', { n: plan.buildings })}</b>
        <button className="btn small primary" onClick={() => void buildPreviewed()} title={t('Build it as it is planned')}>
          <Check size={13} /> {t('Build')}
        </button>
        <button className="btn small" onClick={() => void previewSettlement(plan.area, plan.what, plan.at, plan.shuffle + 1)} title={t('Another plan for the same site: other streets, another form by chance')}>
          <Shuffle size={13} /> {t('Another plan')}
        </button>
        <button className="btn small" onClick={() => (dropPreview(), void offerSites(plan.area, plan.what))} title={t('Choose another site')}>
          {t('Another place')}
        </button>
        <span className="site-pick-own">{t('or click another place on the map')}</span>
        <button className="btn small" onClick={() => dropPreview()} title={t('Give up (Esc)')}>
          {t('Cancel')}
        </button>
      </div>
    );
  /** A village to be generated in the place: its best sites are offered, and the user chooses one or a place of their own (see editor/village.ts). */
  const generate = () => void offerSites(id, 'village');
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
        <select className="place-kind" value={townSize} onChange={(e) => set({ townSize: e.target.value as 'town' | 'city' | 'metropolis' })} aria-label={t('How large the town is to be')} title={t('How large the town is to be: a market town of some 400 buildings, a city of about a thousand, a great city of two thousand and more. A city wants a place of 4 km and more, a great city 6 km.')}>
          <option value="town">{t('Market town')}</option>
          <option value="city">{t('City')}</option>
          <option value="metropolis">{t('Great city')}</option>
        </select>
      )}
      {(kind === 'city' || kind === 'relief' || kind === undefined) && (
        <button className="btn small" onClick={() => void offerSites(id, 'town')} title={t('A market town is made where the lie of the place suits one best: a market square with its hall, the church and the town hall by it, streets out of it to the roads, some hundreds of houses, close in the middle; and the villages about it are joined to it by road. One step to undo; everything can then be changed by hand.')}>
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
