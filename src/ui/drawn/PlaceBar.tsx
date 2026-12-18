import { Check, ChevronLeft, ChevronRight, House, LogIn, LogOut, MapPin, Pencil, Shuffle, SquareDashed, Undo2, Wand2, X } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { anotherPlan, askFor, drawnSizeOf, dropOutline, enterPlace, giveUp, keepPlan, leavePlace, offerSites, planSketch, sketchGround, sketchKind, tryAt, turnPlan } from '../../editor/drawn/settle';
import { useSay, W_ } from '../../i18n/drawn';
import { isOf } from '../../model/drawn/places';
import type { PlaceWish } from '../../model/drawn/types';
import { isEncampment } from '../../model/steads';
import { CAMP_DEFAULTS, type CampOptions } from '../../model/villageStreets';
import { DRAWN_ACROSS_M, drawnAny, isMarkKind, type DrawKind } from '../../model/territory';
import { useDrawn, type SiteWhy } from '../../store/drawn';
import { usePlaceWords } from './words';

const WHY: Record<SiteWhy, string> = {
  shore: W_('by the water'),
  river: W_('by the river'),
  near: W_('water a walk off'),
  dry: W_('far from water'),
  road: W_('on the road'),
  forest: W_('in the forest'),
  steppe: W_('on the steppe'),
  farm: W_('on fertile land'),
  grass: W_('on open grass'),
};

/** A place was just made: the way into it, in plain sight for a while. */
function EnterOffer({ id }: { id: string }) {
  const say = useSay();
  const name = useDrawn((s) => s.doc?.places[id]?.name);
  const set = useDrawn((s) => s.set);
  useEffect(() => {
    const t = setTimeout(() => set({ offer: null }), 15000);
    return () => clearTimeout(t);
  }, [set]);
  if (name === undefined) return null;
  return (
    <div className="projection-banner place-bar enter-offer" role="status">
      <SquareDashed size={14} /> <b>{name}</b>
      <span>{say('is made. Enter it to generate a settlement or to build by hand')}</span>
      <button className="btn small primary" onClick={() => enterPlace(id, 'offer')} title={say('A double click on it with Select does the same')}>
        <LogIn size={13} /> {say('Enter')}
      </button>
      <button className="icon-btn" onClick={() => set({ offer: null })} aria-label={say('Close')} title={say('Close')}>
        <X size={13} />
      </button>
    </div>
  );
}

/** What may be asked to be generated: a settlement of a kind, or a town with its villages, as a world's map offers them. */
type Generated = PlaceWish['what'] | 'country';

/**
 * Inside a place: which one, and all that a settlement in it may be asked to be, as a world's map
 * has it over the map (ui/PlaceBar.tsx): what, how large, its fields, its streets, its walls, its
 * people and faith; then generate it, its buildings by hand, and the way out.
 */
function InPlace({ id }: { id: string }) {
  const { t } = useTranslation();
  const say = useSay();
  const name = useDrawn((s) => s.doc?.places[id]?.name);
  const settled = useDrawn((s) => !!s.doc?.places[id]?.settled.length);
  const wish = useDrawn((s) => s.wish);
  const busy = useDrawn((s) => s.busy);
  const tool = useDrawn((s) => s.tool);
  const setTool = useDrawn((s) => s.setTool);
  const w = usePlaceWords();
  const what: Generated = wish.what === 'town' && wish.villages ? 'country' : wish.what;
  const city = wish.what === 'town';
  const mobile = isEncampment(wish.what);
  const camp = wish.camp ?? CAMP_DEFAULTS;
  const changeCamp = (patch: Partial<CampOptions>) => askFor({ camp: { ...camp, ...patch } });
  const generated = [...w.kinds.slice(0, 2), { value: 'country' as const, label: t('Town and villages') }, ...w.kinds.slice(2)];
  const choose = (v: Generated) => askFor(v === 'country' ? { what: 'town', villages: true } : v === 'town' ? { what: 'town', villages: false } : { what: v });
  return (
    <div className="projection-banner place-bar" role="status">
      <SquareDashed size={14} /> <b>{name}</b>
      <select className="place-kind" value={what} onChange={(e) => choose(e.target.value as Generated)} aria-label={t('What to generate')} title={t('Choose a permanent settlement, a mobile camp or a standalone building complex.')}>
        {generated.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      {city && (
        <select className="place-kind" value={wish.size} onChange={(e) => askFor({ size: e.target.value as PlaceWish['size'] })} aria-label={t('How large the town is to be')} title={t('How large the town is to be: a market town of some 400 buildings, a city of about a thousand, a great city of two thousand and more. A city wants a place of 4 km and more, a great city 6 km.')}>
          {w.sizes.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      )}
      {city && (
        <label className="place-toggle" title={t('With its country: fields as far as a town of its size needs, farmsteads among them, hamlets of its own and a grange of barns by a road out of it. Without: the town alone, its gardens behind its houses, the land about it left as it is.')}>
          <input type="checkbox" checked={wish.farms} onChange={(e) => askFor({ farms: e.target.checked })} /> {t('Fields and farms')}
        </label>
      )}
      {(city || wish.what === 'village') && (
        <select className="place-kind" aria-label={t('Street layout')} value={wish.form} onChange={(e) => askFor({ form: e.target.value as PlaceWish['form'] })}>
          {w.forms[city ? 'town' : 'village'].map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      )}
      {city && (
        <select className="place-kind" aria-label={t('Walls')} value={wish.walls} onChange={(e) => askFor({ walls: e.target.value as PlaceWish['walls'] })}>
          {w.walls.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      )}
      {city && wish.culture === 'nomad' && (
        <label className="place-toggle">
          <input type="checkbox" checked={!!wish.outskirts} onChange={(e) => askFor({ outskirts: e.target.checked })} />
          {t('Seasonal camp outside town')}
        </label>
      )}
      {mobile ? (
        <>
          <select className="place-kind" aria-label={t('Camp size')} value={wish.size} onChange={(e) => askFor({ size: e.target.value as PlaceWish['size'] })}>
            <option value="town">{t('Small camp')}</option>
            <option value="city">{t('Medium camp')}</option>
            <option value="metropolis">{t('Large camp')}</option>
          </select>
          <select className="place-kind" aria-label={t('Family spacing')} value={camp.density} onChange={(e) => changeCamp({ density: e.target.value as CampOptions['density'] })}>
            <option value="loose">{t('Spacious')}</option>
            <option value="usual">{t('Regular spacing')}</option>
            <option value="close">{t('Close together')}</option>
          </select>
          <label className="place-toggle">
            <input type="checkbox" checked={camp.pens} onChange={(e) => changeCamp({ pens: e.target.checked })} />
            {t('Livestock pens')}
          </label>
          <label className="place-toggle">
            <input type="checkbox" checked={camp.market} onChange={(e) => changeCamp({ market: e.target.checked })} />
            {t('Trading stalls')}
          </label>
        </>
      ) : (
        <select className="place-kind" value={wish.culture} onChange={(e) => askFor({ culture: e.target.value as PlaceWish['culture'] })} aria-label={t('Whose it is: the people that builds it')}>
          {w.cultures.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      )}
      <select className="place-kind" value={wish.faith} onChange={(e) => askFor({ faith: e.target.value as PlaceWish['faith'] })} aria-label={t('The faith it keeps')}>
        {w.faiths.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      <button className="btn small primary" disabled={!!busy} onClick={() => void offerSites()} title={say('Sites for it are offered, then its plan is shown; nothing is built until you say so')}>
        <Wand2 size={13} /> {settled ? say('Generate one more') : t('Generate')}
      </button>
      <button className={'btn small' + (tool === 'build' ? ' primary' : '')} aria-pressed={tool === 'build'} onClick={() => setTool(tool === 'build' ? 'select' : 'build')} title={say('Set down, move, turn and change its houses, walls, gardens and fields one by one')}>
        <House size={13} /> {t('Building')}
      </button>
      <button className="btn small" onClick={leavePlace} title={t('Leave the place (Esc)')}>
        <LogOut size={13} /> {t('Leave')}
      </button>
    </div>
  );
}

/** Over the map while a settlement is generated: its ground being drawn by hand, or its plan being looked at before it is built. */
export function PlaceBar() {
  const say = useSay();
  const sketch = useDrawn((s) => s.sketch);
  const trial = useDrawn((s) => s.trial);
  const wish = useDrawn((s) => s.wish);
  const busy = useDrawn((s) => s.busy);
  const sites = useDrawn((s) => s.sites);
  const inside = useDrawn((s) => s.inside);
  const offer = useDrawn((s) => s.offer);
  if (sketch) {
    const kinds: { kind: DrawKind; label: string; on: boolean; title: string }[] = [
      { kind: 'built', label: say('Built ground · {n}', { n: sketch.built.length }), on: false, title: say('Draw round where its houses and streets are to be. Several parts may be drawn: a town on both banks.') },
      { kind: 'fields', label: say('Fields · {n}', { n: sketch.fields.length }), on: false, title: say('Draw round where its fields lie. None drawn: a round of fields about it.') },
      ...(wish.what === 'town'
        ? ([
            { kind: 'centre', label: say('Centre'), on: !!sketch.centre, title: say('Click where its market square is to be.') },
            { kind: 'citadel', label: say('Citadel'), on: !!sketch.citadel, title: say('Click where its castle is to stand.') },
            { kind: 'harbour', label: say('Harbour'), on: !!sketch.harbour, title: say('Click by the water where its quays are to be.') },
            { kind: 'wall', label: say('Wall'), on: !!sketch.wall, title: say('Draw round the town where its wall is to go: gates are made where streets go through.') },
          ] as const)
        : []),
    ];
    const has = sketch.kind === 'built' || sketch.kind === 'fields' ? sketch[sketch.kind].length > 0 : !!sketch[sketch.kind];
    return (
      <div className="projection-banner place-bar site-pick" role="status">
        <Pencil size={14} /> <b>{say('Draw its ground:')}</b>
        {kinds.map((k) => (
          <button key={k.kind} className={`btn small ground-${k.kind}` + (sketch.kind === k.kind ? ' primary' : '')} aria-pressed={sketch.kind === k.kind} onClick={() => sketchKind(k.kind)} title={k.title}>
            {k.on && <Check size={12} />} {k.label}
          </button>
        ))}
        <span className="site-pick-own">{isMarkKind(sketch.kind) ? say('click on the map to mark it') : say('draw round it with the button held, up to {km} km across; what is not drawn is laid out by itself', { km: DRAWN_ACROSS_M[drawnSizeOf(wish)] / 1000 })}</span>
        <button className="btn small" disabled={!has} onClick={dropOutline}>
          <Undo2 size={13} /> {say('Take back')}
        </button>
        <button className="btn small primary" disabled={!drawnAny(sketch) || !!busy} onClick={planSketch} title="Enter">
          <Check size={13} /> {say('Show the plan')}
        </button>
        <button className="btn small" onClick={() => sketchGround(false)}>
          {say('Cancel')}
        </button>
      </div>
    );
  }
  if (sites)
    return (
      <div className="projection-banner place-bar site-pick" role="status">
        <MapPin size={14} /> <b>{say('Where is it to stand?')}</b>
        {!sites.length && <span>{say('no good site was found')}</span>}
        {sites.map((o, i) => (
          <button key={i} className={'btn small' + (i ? '' : ' primary')} disabled={!!busy} onClick={() => tryAt(o.at)}>
            {i + 1} · {o.why.map((k) => say(WHY[k])).join(', ')}
          </button>
        ))}
        <span className="site-pick-own">{say('or click any place of your own on the map')}</span>
        <button className="btn small" onClick={() => sketchGround(true)} title={say('Draw by hand where it is built, where its fields, its middle, its harbour and its wall are')}>
          <Pencil size={13} /> {say('Draw its ground')}
        </button>
        <button className="btn small" onClick={giveUp} title="Esc">
          {say('Cancel')}
        </button>
      </div>
    );
  if (!trial) return inside ? <InPlace id={inside} /> : offer ? <EnterOffer key={offer} id={offer} /> : null;
  const plan = trial.plans[trial.at];
  return (
    <div className="projection-banner place-bar site-pick" role="status">
      <MapPin size={14} /> <b>{say('{name}, as planned: {n} buildings', { name: plan.place.name, n: plan.place.buildings.filter(isOf(plan.one.id)).length })}</b>
      <button className="btn small primary" disabled={!!busy} onClick={keepPlan} title="Enter">
        <Check size={13} /> {trial.anew ? say('Build in place of the old one') : say('Build')}
      </button>
      <button className="btn small" disabled={!!busy} onClick={anotherPlan} title={say('Other streets and houses on the same ground. Those you have seen stay at hand.')}>
        <Shuffle size={13} /> {say('Another plan')}
      </button>
      {trial.plans.length > 1 && (
        <span className="dm-turn">
          <button className="icon-btn small" disabled={!trial.at} onClick={() => turnPlan(-1)} aria-label={say('The plan before')} title={say('The plan before')}>
            <ChevronLeft size={14} />
          </button>
          {trial.at + 1} / {trial.plans.length}
          <button className="icon-btn small" disabled={trial.at === trial.plans.length - 1} onClick={() => turnPlan(1)} aria-label={say('The next plan')} title={say('The next plan')}>
            <ChevronRight size={14} />
          </button>
        </span>
      )}
      <button className="btn small" onClick={() => sketchGround(true)} title={say('Draw by hand where it is built, where its fields, its middle, its harbour and its wall are')}>
        <Pencil size={13} /> {plan.one.ground ? say('Change the ground') : say('Draw its ground')}
      </button>
      {!plan.one.ground && (
        <button className="btn small" disabled={!!busy} onClick={() => void offerSites('another_place')} title={say('Choose another site')}>
          {say('Another place')}
        </button>
      )}
      <button className="btn small" onClick={giveUp} title="Esc">
        {say('Cancel')}
      </button>
      <span className="site-pick-own">{say('or click another place on the map')}</span>
    </div>
  );
}
