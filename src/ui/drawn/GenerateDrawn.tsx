import { Dices } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { mapOf, sketch } from '../../editor/drawn/generate';
import { session } from '../../editor/drawn/session';
import { useSay } from '../../i18n/drawn';
import type { Sketch } from '../../terrain/drawn/sketch';
import type { DrawnDoc } from '../../model/drawn/types';
import { fitted, scaleOf } from '../../terrain/drawn/scale';
import { CLIMATES, SHAPES, type Shape, type ShapeId, type SketchWish } from '../../terrain/drawn/wish';
import { OFFERED, worldOf, type World } from '../../terrain/drawn/worlds';
import { Segmented, Select, Slider, Toggle } from '../controls/controls';
import { PresetGlyph } from '../dialogs/generate/PresetGlyph';
import { Civilization } from './Civilization';
import { Ball } from './Ball';
import { Sample, usePack } from './Sample';

/** What is asked of a map by its maker: not all of it can be had at any size, and realms are told only when they were chosen. */
export type Wished = Omit<SketchWish, 'w' | 'h' | 'round' | 'realms'> & { realms?: number; build: boolean };

/** The sheet it is for, metres; `round`: a planet's. */
export interface SheetSize {
  w: number;
  h: number;
  round: boolean;
}

const anySeed = () => 1 + Math.floor(Math.random() * 99999);
const natural = (w: World) => ({ sea: 0.5, mountains: 0.5, rivers: 0.5, towns: 0.5, ...w.best });

/** What is asked at first: a map like the Earth, or what the open one was asked to be. */
export function firstWish(had?: DrawnDoc['wish']): Wished {
  const plain: Wished = { seed: anySeed(), world: 'earth', names: true, detail: 'near', build: false, ...natural(worldOf('earth')) };
  const of = had as Partial<Wished> | undefined;
  return of && OFFERED.some((w) => w.id === of.world) ? { ...plain, ...of, build: of.detail === 'all' } : plain;
}

/** The same as the generator is asked it, for a sheet of some size. */
export function askedOf({ build: _build, ...wish }: Wished, { round, ...sides }: SheetSize): SketchWish {
  return { ...fitted(wish, scaleOf(sides.w, sides.h, round)), ...sides, ...(round ? { round } : {}) };
}

const shapeById = Object.fromEntries(SHAPES.map((s) => [s.id, s])) as Record<ShapeId, Shape>;

/** How the land lies, each way as a small picture: those that a map of this size can have. */
function ShapeCards({ of, value, onPick }: { of: ShapeId[]; value: ShapeId; onPick: (id: ShapeId) => void }) {
  const say = useSay();
  return (
    <div className="dm-shapes" role="radiogroup" aria-label={say('How the land lies')}>
      {of.map((id) => {
        const s = shapeById[id];
        return (
          <button key={id} role="radio" aria-checked={id === value} className={'preset-card' + (id === value ? ' on' : '')} onClick={() => onPick(id)} title={say(s.about)}>
            <PresetGlyph blobs={s.glyph} />
            <span>{say(s.name)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The worlds to choose of, the land and how much of each thing, and the map that comes of it, painted as it will be. */
export function GenerateDrawn({ wish, sheet, onWish, onMade }: { wish: Wished; sheet: SheetSize; onWish: (w: Wished) => void; onMade: (s: Sketch | null) => void }) {
  const say = useSay();
  usePack();
  const [made, setMade] = useState<{ of: SketchWish; sketch: Sketch } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { w, h, round } = sheet;
  const scale = scaleOf(w, h, round);
  const asked = askedOf(wish, sheet);
  const key = JSON.stringify(asked);
  useEffect(() => {
    let on = true;
    const controller = new AbortController();
    const of = JSON.parse(key) as SketchWish;
    onMade(null);
    const t = setTimeout(() => {
      sketch(of, controller.signal).then(
        (s) => {
          if (!on) return;
          setFailed(null);
          setMade({ of, sketch: s });
          onMade(s);
        },
        (e: unknown) => on && setFailed(e instanceof Error ? e.message : String(e)),
      );
    }, 250);
    return () => {
      on = false;
      controller.abort();
      clearTimeout(t);
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // (each sketch is a map of its own: the painter lets the one before go)
  const doc = useMemo(() => made && mapOf('sample', made.of, made.sketch), [made]);
  const put = (p: Partial<Wished>) => onWish({ ...wish, ...p });
  const world = worldOf(wish.world);
  const amount = (v: number) => (v < 0.02 ? say('none') : v < 0.3 ? say('few') : v < 0.7 ? say('some') : say('many'));
  const tall = Math.max(0.4, Math.min(1.2, h / w));
  const view = { w: 620, h: Math.round(620 * tall) };
  const [ball, setBall] = useState(true);
  const [picture, setPicture] = useState<HTMLCanvasElement | null>(null);
  return (
    <div className="dm-gen">
      <div className="dm-worlds" role="radiogroup" aria-label={say('World')}>
        {OFFERED.map((q) => (
          <button key={q.id} role="radio" aria-checked={q.id === wish.world} className={q.id === wish.world ? 'on' : ''} title={say(q.about)} onClick={() => put({ world: q.id, ...natural(q) })}>
            <i style={{ backgroundImage: `url("${session.textureUrl(q.texture) ?? ''}")` }}>
              {q.art.map((a) => (
                <img key={a} src={session.artUrl(a) ?? undefined} alt="" />
              ))}
            </i>
            <span>{say(q.name)}</span>
          </button>
        ))}
      </div>
      <div className="dm-gen-body">
        <div className={'dm-gen-view' + (made && JSON.stringify(made.of) === key ? '' : ' late')}>
          <div className="dm-gen-picture">
            <Sample doc={doc} {...view} names onPainted={round ? setPicture : undefined} />
            {round && ball && <Ball picture={picture} {...view} style="chronicle" label={say('The map as a planet')} />}
          </div>
          {round && (
            <Segmented
              value={ball ? 'ball' : 'sheet'}
              options={[
                { value: 'ball', label: say('Planet') },
                { value: 'sheet', label: say('Its map') },
              ]}
              onChange={(v) => setBall(v === 'ball')}
            />
          )}
          {made && <p className="hint">{say('{places} settlements · {rivers} rivers · {crossings} crossings', {
            places: made.sketch.places.length, rivers: made.sketch.lines.filter((l) => l.kind === 'river').length, crossings: made.sketch.lines.filter((l) => l.crossing).length,
          })}</p>}
          <p className="hint">{failed ?? say(world.about)}</p>
        </div>
        <div className="dm-gen-how">
          <h4 className="dm-h">{say('How the land lies')}</h4>
          <ShapeCards of={scale.shapes} value={asked.shape} onPick={(shape) => put({ shape })} />
          <p className="hint">{say(shapeById[asked.shape].about)}</p>
          <div className="dm-seed">
            <label className="ctl text">
              <span>{say('Number of the map')}</span>
              <input type="number" min={1} max={999999} value={wish.seed} onChange={(e) => put({ seed: Math.max(0, Math.round(Number(e.target.value)) || 0) })} />
            </label>
            <button className="btn" onClick={() => put({ seed: anySeed() })} title={say('Another map by the same wishes')}>
              <Dices size={15} /> {say('Another')}
            </button>
          </div>
          {!world.patches && <Select label={say('Climate')} value={asked.climate} options={CLIMATES.filter((s) => scale.climates.includes(s.id)).map((s) => ({ value: s.id, label: say(s.name) }))} onChange={(climate) => put({ climate })} />}
          <Slider label={say('Sea')} value={wish.sea} min={0} max={1} step={0.05} format={(v) => (v < 0.35 ? say('less') : v > 0.65 ? say('more') : say('as is'))} onChange={(sea) => put({ sea })} />
          <Slider label={say('Mountains')} value={wish.mountains} min={0} max={1} step={0.05} format={amount} onChange={(mountains) => put({ mountains })} />
          <Slider label={say('Rivers')} value={wish.rivers} min={0} max={1} step={0.05} format={amount} onChange={(rivers) => put({ rivers })} />
          <Slider label={say('Settlements')} value={wish.towns} min={0} max={1} step={0.05} format={amount} onChange={(towns) => put({ towns })} />
          <Slider label={say('Realms')} value={asked.realms} min={0} max={scale.realms[1]} step={1} format={(v) => (v < 2 ? say('none') : String(v))} onChange={(realms) => put({ realms })} />
          <Toggle label={say('Names')} checked={wish.names} onChange={(names) => put({ names })} />
          <Civilization wish={wish} put={put} />
        </div>
      </div>
    </div>
  );
}
