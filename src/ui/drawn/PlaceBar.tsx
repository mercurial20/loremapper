import { Check, ChevronLeft, ChevronRight, House, LogIn, LogOut, MapPin, Pencil, Shuffle, SquareDashed, Undo2, Wand2, X } from 'lucide-react';
import { useEffect } from 'react';
import { anotherPlan, askFor, drawnSizeOf, dropOutline, enterPlace, giveUp, keepPlan, leavePlace, offerSites, planSketch, sketchGround, sketchKind, tryAt, turnPlan } from '../../editor/drawn/settle';
import { useSay, W_ } from '../../i18n/drawn';
import { isOf } from '../../model/drawn/places';
import type { PlaceWish } from '../../model/drawn/types';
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

/** Inside a place: which one, what is to stand in it, and the way out. The rest of what may be asked is in the panel. */
function InPlace({ id }: { id: string }) {
  const say = useSay();
  const name = useDrawn((s) => s.doc?.places[id]?.name);
  const settled = useDrawn((s) => !!s.doc?.places[id]?.settled.length);
  const wish = useDrawn((s) => s.wish);
  const busy = useDrawn((s) => s.busy);
  const tool = useDrawn((s) => s.tool);
  const setTool = useDrawn((s) => s.setTool);
  const w = usePlaceWords();
  return (
    <div className="projection-banner place-bar" role="status">
      <SquareDashed size={14} /> <b>{name}</b>
      <select className="place-kind" value={wish.what} onChange={(e) => askFor({ what: e.target.value as PlaceWish['what'] })} aria-label={say('What')} title={say('What')}>
        {w.kinds.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      {wish.what === 'town' && (
        <select className="place-kind" value={wish.size} onChange={(e) => askFor({ size: e.target.value as PlaceWish['size'] })} aria-label={say('Size')} title={say('Size')}>
          {w.sizes.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      )}
      <button className="btn small primary" disabled={!!busy} onClick={() => void offerSites()} title={say('Sites for it are offered, then its plan is shown; nothing is built until you say so')}>
        <Wand2 size={13} /> {settled ? say('Generate one more') : say('Generate')}
      </button>
      <button className={'btn small' + (tool === 'build' ? ' primary' : '')} aria-pressed={tool === 'build'} onClick={() => setTool(tool === 'build' ? 'select' : 'build')} title={say('Set down, move, turn and change its houses, walls, gardens and fields one by one')}>
        <House size={13} /> {say('Buildings')}
      </button>
      <button className="btn small" onClick={leavePlace} title="Esc">
        <LogOut size={13} /> {say('Leave')}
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
