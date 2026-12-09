import { Check, MapPin, Pencil, Shuffle, SquareDashed, Undo2, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { setPlaceKind } from '../editor/buildings';
import { STEADS } from '../editor/steadKinds';
import { track } from '../analytics';
import { buildPreviewed, drawGround, dropOutline, dropPreview, generateCountry, offerSites, pickSite, previewDrawn, previewSettlement } from '../editor/village';
import { formatNumber } from '../i18n';
import { N_ } from '../i18n/mark';
import { DRAWN_ACROSS_M, DRAWN_AREA_M2, drawnAny } from '../model/territory';
import { isStead, type SettlementKind } from '../model/steads';
import { CULTURES, CULTURE_NAMES, FAITHS, FAITH_NAMES, type Culture, type Faith } from '../model/styles';
import type { AreaKind } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { PLACE_KINDS } from './placeKinds';

/** What can be generated in a place: a settlement of a kind (see editor/village.ts), or a town with its villages. */
type Generated = SettlementKind | 'country';
/** They as the list names them, and what the button tells of each (what stands alone tells of itself: see editor/steadKinds.ts). */
const GENERATED: { what: Generated; label: string; title?: string }[] = [
  {
    what: 'village',
    label: N_('Village'),
    title: N_('A village is made where the lie of the place suits one best: on level dry ground with water at hand, apart from the settlements that are there; with its streets, houses, plots and fields. One step to undo; everything can then be changed by hand.'),
  },
  {
    what: 'town',
    label: N_('Town'),
    title: N_('A market town is made where the lie of the place suits one best: a market square with its hall, the church and the town hall by it, streets out of it to the roads, some hundreds of houses, close in the middle; and the villages about it are joined to it by road. One step to undo; everything can then be changed by hand.'),
  },
  {
    what: 'country',
    label: N_('Town and villages'),
    title: N_('A town is made with its country: the town where the place suits one best, villages about it, as many as the place has room for, and roads joining them all. A place of 6 km and more has room for several villages. One step to undo.'),
  },
  { what: 'farm', label: N_('Farm') },
  { what: 'fort', label: N_('Fort') },
  { what: 'castle', label: N_('Castle') },
  { what: 'monastery', label: N_('Monastery') },
  { what: 'camp', label: N_('Two camps') },
];

/**
 * Shown over the map while a detail area is being worked in: which one, what it is (a city, a
 * village, a fort, a farm, a battle site, a castle, a monastery, or a place of no kind), what
 * can be generated in it, and the way out. Being inside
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
  const townFarms = useEditor((s) => s.townFarms);
  const culture = useEditor((s) => s.settleCulture);
  const faith = useEditor((s) => s.settleFaith);
  // (what the user chose to generate, kept while the place and its kind are the same)
  const [chosen, setChosen] = useState<{ area: string; kind: AreaKind | undefined; what: Generated } | null>(null);
  if (!id || name === undefined) return null;
  // (a settlement's ground is being drawn by hand: what the next stroke draws, what is drawn so far, and on to its plan)
  if (pick && pick.area === id && pick.draw) {
    const draw = pick.draw;
    const kinds = [
      { kind: 'built' as const, label: t('Built ground · {n}', { n: draw.built.length }), title: t('The outlines you draw next are where it is built: its streets and houses keep within them, the main street along the middle of each. Several may be drawn: a town on both banks, a village in two ends. None drawn: it stands where the lie of the place suits it.') },
      { kind: 'fields' as const, label: t('Fields · {n}', { n: draw.fields.length }), title: t('The outlines you draw next are where its fields lie: they are filled with ploughed strips, however far from the houses, and a farm of one house may have dozens. None drawn: a round of fields about it, as ever.') },
    ];
    // (a town's parts: its middle, its citadel and its harbour marked by a click, its wall drawn round it; what is not marked it lays out by itself)
    const parts =
      pick.what === 'town'
        ? [
            { kind: 'centre' as const, label: t('Centre'), on: !!draw.centre, title: t('Click where the town’s middle is to be: its market square, the church and the town hall by it. Click again to move it.') },
            { kind: 'citadel' as const, label: t('Citadel'), on: !!draw.citadel, title: t('Click where its castle is to stand: on a height above the town, by its wall, or apart. A lane leads down from its gate to the town. Click again to move it.') },
            { kind: 'harbour' as const, label: t('Harbour'), on: !!draw.harbour, title: t('Click by the water where its harbour is to be: the quays, piers and warehouses are laid along the shore there, and a street goes down to them. Click again to move it.') },
            { kind: 'wall' as const, label: t('Wall'), on: !!draw.wall, title: t('Draw round the town with the button held, where its wall is to go: gates where its streets go through, open along broad water. Draw again to draw it anew.') },
          ]
        : [];
    const has = draw.kind === 'built' || draw.kind === 'fields' ? draw[draw.kind].length > 0 : !!draw[draw.kind];
    return (
      <div className="projection-banner place-bar site-pick" role="status">
        <Pencil size={14} /> <b>{t('Draw its ground:')}</b>
        {kinds.map((k) => (
          <button key={k.kind} className={draw.kind === k.kind ? `btn small primary ground-${k.kind}` : `btn small ground-${k.kind}`} aria-pressed={draw.kind === k.kind} onClick={() => set({ sitePick: { ...pick, draw: { ...draw, kind: k.kind } } })} title={k.title}>
            {k.label}
          </button>
        ))}
        {parts.length > 0 && <span className="place-bar-sep" aria-hidden="true" />}
        {parts.map((k) => (
          <button key={k.kind} className={draw.kind === k.kind ? `btn small primary ground-${k.kind}` : `btn small ground-${k.kind}`} aria-pressed={draw.kind === k.kind} onClick={() => set({ sitePick: { ...pick, draw: { ...draw, kind: k.kind } } })} title={k.title}>
            {k.on && <Check size={12} />} {k.label}
          </button>
        ))}
        <span className="site-pick-own">
          {draw.kind === 'centre' || draw.kind === 'citadel' || draw.kind === 'harbour'
            ? t('click on the map to mark it; what you leave unmarked is laid out by itself')
            : draw.kind === 'wall'
              ? t('draw round the town on the map with the button held, where its wall is to go')
              : t('draw round it on the map with the button held, of any shape and in several parts; what you leave undrawn is laid out by itself')}
        </span>
        <span className="site-pick-own" title={t('Ground drawn larger is no larger a place, only more to fill: a village drawn kilometres wide would be thousands of houses. A larger town may be chosen before drawing.')}>
          {pick.what === 'town' && DRAWN_AREA_M2[townSize]
            ? t('built ground up to {area} km², {km} km across', { area: formatNumber(DRAWN_AREA_M2[townSize]! / 1e6, 0), km: formatNumber(DRAWN_ACROSS_M[townSize] / 1000, 1) })
            : t('built ground up to {km} km across', { km: formatNumber(DRAWN_ACROSS_M[pick.what === 'town' ? townSize : pick.what === 'village' ? 'village' : 'stead'] / 1000, 1) })}
        </span>
        <button className="btn small" disabled={!has} onClick={() => dropOutline()} title={t('Take away the outline drawn last, of the kind chosen; or the wall, or the mark')}>
          <Undo2 size={13} /> {t('Undo outline')}
        </button>
        <button className="btn small primary" disabled={!drawnAny(draw)} onClick={() => void previewDrawn()} title={t('Plan the settlement on the ground drawn: its plan is shown, and nothing is built until you say so')}>
          <Check size={13} /> {t('Show the plan')}
        </button>
        <button className="btn small" onClick={() => drawGround(false)} title={t('Choose one of the offered sites, or a point of your own, and let it be laid out by itself')}>
          {t('Choose a site instead')}
        </button>
        <button className="btn small" onClick={() => set({ sitePick: null })} title={t('Give up (Esc)')}>
          {t('Cancel')}
        </button>
      </div>
    );
  }
  // (a settlement's site is being chosen: the offers, each with what speaks for it; the map takes the click too)
  if (pick && pick.area === id)
    return (
      <div className="projection-banner place-bar site-pick" role="status">
        <MapPin size={14} /> <b>{isStead(pick.what) ? t(STEADS[pick.what].where) : pick.what === 'town' ? t('Where is the town to stand?') : t('Where is the village to stand?')}</b>
        {pick.sites.map((site, i) => (
          <button key={i} className={i === 0 ? 'btn small primary' : 'btn small'} onClick={() => void pickSite(site.x, site.y, i)} title={i === 0 ? t('The site the lie of the place suits best') : undefined}>
            {i + 1} · {site.why.map((w) => t(w)).join(', ')}
          </button>
        ))}
        <span className="site-pick-own">{t('or click any place of your own on the map')}</span>
        <button className="btn small" onClick={() => drawGround(true)} title={t('Draw where it is built and where its fields lie, of any shape: round a hill, along a winding river, in several parts, a farm with dozens of fields. What you do not draw is laid out by itself.')}>
          <Pencil size={13} /> {t('Draw its ground')}
        </button>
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
        <b>{isStead(plan.what) ? t(STEADS[plan.what].planned, { n: plan.buildings }) : plan.what === 'town' ? t('The town as planned: {n} buildings', { n: plan.buildings }) : t('The village as planned: {n} buildings', { n: plan.buildings })}</b>
        <button className="btn small primary" onClick={() => void buildPreviewed()} title={t('Build it as it is planned')}>
          <Check size={13} /> {t('Build')}
        </button>
        <button className="btn small" onClick={() => (track('settlement_plan', { action: 'another_plan' }), void previewSettlement(plan.area, plan.what, plan.at, plan.shuffle + 1, plan.drawn))} title={t('Another plan for the same site: other streets, another form by chance')}>
          <Shuffle size={13} /> {t('Another plan')}
        </button>
        {plan.drawn ? (
          <button className="btn small" onClick={() => (track('settlement_plan', { action: 'another_place' }), dropPreview(), void offerSites(plan.area, plan.what, plan.drawn))} title={t('Back to the drawing: add an outline, take one away, or choose a site instead')}>
            <Pencil size={13} /> {t('Change the ground')}
          </button>
        ) : (
          <button className="btn small" onClick={() => (track('settlement_plan', { action: 'another_place' }), dropPreview(), void offerSites(plan.area, plan.what))} title={t('Choose another site')}>
            {t('Another place')}
          </button>
        )}
        {!plan.drawn?.built.length && <span className="site-pick-own">{t('or click another place on the map')}</span>}
        <button className="btn small" onClick={() => (track('settlement_plan', { action: 'cancel' }), dropPreview())} title={t('Give up (Esc)')}>
          {t('Cancel')}
        </button>
      </div>
    );
  // (what the place is for is offered first: a village in a place of no kind, a town in a city, the camps of two armies on a battle site)
  const own: Generated = kind === 'city' ? 'town' : kind === 'battle' ? 'camp' : kind === 'farm' || kind === 'fort' || kind === 'castle' || kind === 'monastery' ? kind : 'village';
  const what: Generated = chosen && chosen.area === id && chosen.kind === kind ? chosen.what : own;
  const title = what !== 'country' && isStead(what) ? t(STEADS[what].title) : t(GENERATED.find((g) => g.what === what)!.title!);
  /** What is chosen, generated: its best sites are offered, and the user chooses one or a place of their own (see editor/village.ts); a town with its villages is made at once. */
  const generate = () => void (what === 'country' ? generateCountry(id) : offerSites(id, what));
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
      <select className="place-kind" value={what} onChange={(e) => setChosen({ area: id, kind, what: e.target.value as Generated })} aria-label={t('What to generate')} title={t('What to generate in this place: a village, a town, a town with its villages, or what stands alone (a farm, a fort, a castle with its hamlet, a monastery, the camps of two armies)')}>
        {GENERATED.map((g) => (
          <option key={g.what} value={g.what}>
            {t(g.label)}
          </option>
        ))}
      </select>
      {(what === 'town' || what === 'country') && (
        <select className="place-kind" value={townSize} onChange={(e) => set({ townSize: e.target.value as 'town' | 'city' | 'metropolis' })} aria-label={t('How large the town is to be')} title={t('How large the town is to be: a market town of some 400 buildings, a city of about a thousand, a great city of two thousand and more. A city wants a place of 4 km and more, a great city 6 km.')}>
          <option value="town">{t('Market town')}</option>
          <option value="city">{t('City')}</option>
          <option value="metropolis">{t('Great city')}</option>
        </select>
      )}
      {(what === 'town' || what === 'country') && (
        <label className="place-toggle" title={t('With its country: fields as far as a town of its size needs, farmsteads among them, hamlets of its own and a grange of barns by a road out of it. Without: the town alone, its gardens behind its houses, the land about it left as it is.')}>
          <input type="checkbox" checked={townFarms} onChange={(e) => set({ townFarms: e.target.checked })} /> {t('Fields and farms')}
        </label>
      )}
      <select
        className="place-kind"
        value={culture}
        onChange={(e) => set({ settleCulture: e.target.value as Culture | 'auto' })}
        aria-label={t('Whose it is: the people that builds it')}
        title={t('Whose it is, and so how it is built. By its land: as the land about its site makes likeliest (sand: a desert people, steppe: nomads, mountains: highlanders, a dry shore: a warm coast). Or a people of your choice, whatever the land: a temperate country builds in timber, thatch and tile; a desert people in clay, flat roofs about courts, with a covered market and a caravanserai; highlanders in stone under slate, with tower houses; a warm coast in whitewash and red tile; nomads pitch felt tents.')}
      >
        <option value="auto">{t('People: by its land')}</option>
        {CULTURES.map((c) => (
          <option key={c} value={c}>
            {t(CULTURE_NAMES[c])}
          </option>
        ))}
      </select>
      <select
        className="place-kind"
        value={faith}
        onChange={(e) => set({ settleFaith: e.target.value as Faith | 'auto' })}
        aria-label={t('The faith it keeps')}
        title={t('The faith it keeps, and so its house of prayer and which way it lies. By its people: the faith that people mostly keeps. Or a faith of your choice, whoever builds: a church lies east and west, its altar to the east; a mosque turns its prayer hall to the holy city, the same way all over the map, and has its schools; a temple of the old gods opens to the sunrise; those who pray to the open sky raise only a cairn.')}
      >
        <option value="auto">{t('Faith: by its people')}</option>
        {FAITHS.map((f) => (
          <option key={f} value={f}>
            {t(FAITH_NAMES[f])}
          </option>
        ))}
      </select>
      <button className="btn small" onClick={generate} title={title}>
        <Wand2 size={13} /> {t('Generate')}
      </button>
      <button className="btn small" onClick={() => set({ insideArea: null })} title={t('Leave the place (Esc)')}>
        {t('Leave')}
      </button>
    </div>
  );
}
