import { Check, ChevronLeft, ChevronRight, MapPin, Pencil, Shuffle, Undo2 } from 'lucide-react';
import { anotherPlan, drawnSizeOf, dropOutline, dropPlan, keepPlan, planSketch, sketchGround, sketchKind, turnPlan } from '../../editor/drawn/settle';
import { useSay } from '../../i18n/drawn';
import { DRAWN_ACROSS_M, drawnAny, isMarkKind, type DrawKind } from '../../model/territory';
import { useDrawn } from '../../store/drawn';

/** Over the map while a settlement is generated: its ground being drawn by hand, or its plan being looked at before it is built. */
export function PlaceBar() {
  const say = useSay();
  const sketch = useDrawn((s) => s.sketch);
  const trial = useDrawn((s) => s.trial);
  const wish = useDrawn((s) => s.wish);
  const busy = useDrawn((s) => s.busy);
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
  if (!trial) return null;
  const plan = trial.plans[trial.at];
  return (
    <div className="projection-banner place-bar site-pick" role="status">
      <MapPin size={14} /> <b>{say('{name}, as planned: {n} buildings', { name: plan.place.name, n: plan.place.buildings.length })}</b>
      <button className="btn small primary" disabled={!!busy} onClick={keepPlan} title="Enter">
        <Check size={13} /> {trial.anew ? say('Build in place of the old one') : say('Build')}
      </button>
      <button className="btn small" disabled={!!busy} onClick={() => void anotherPlan()} title={say('Other streets and houses on the same ground. Those you have seen stay at hand.')}>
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
        <Pencil size={13} /> {plan.place.ground ? say('Change the ground') : say('Draw its ground')}
      </button>
      <button className="btn small" onClick={dropPlan} title="Esc">
        {say('Cancel')}
      </button>
      <span className="site-pick-own">{say('or click another place on the map')}</span>
    </div>
  );
}
