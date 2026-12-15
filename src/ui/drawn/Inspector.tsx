import { Copy, Hammer, LocateFixed, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { formatArea, formatLength } from '../../core/units';
import { changeThing, duplicatePicked, liveThing, removePicked } from '../../editor/drawn/edit';
import { session } from '../../editor/drawn/session';
import { layAnew } from '../../editor/drawn/settle';
import { useSay } from '../../i18n/drawn';
import { alongOf } from '../../model/drawn/lines';
import type { DrawnLabel, DrawnLine, DrawnPlace, Stamp } from '../../model/drawn/types';
import { coreBox } from '../../render/drawn/mass';
import { useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { ColorField, Section, Segmented, Slider, TextField, Toggle } from '../controls/controls';
import { PickedHouses, PickedPlot } from './BuildPanel';
import { ArtGrid } from './common';
import { useArtName, useLooks, usePlaceWords } from './words';

/** What is picked on the map, over the map's right side. Sliders show at once and make one step when let go. */

const deg = (v: number) => `${Math.round((v * 180) / Math.PI)}°`;
const commit = () => useDrawn.getState().commit('');
/** Enter and Esc end the writing of a name, so that the next key is a tool's again. */
const written = (e: KeyboardEvent<HTMLElement>) => {
  if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLElement).blur();
};

function StampForm({ v }: { v: Stamp }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const name = useArtName();
  const role = session.pack.art.roles.get(v.art);
  const n = role?.variants.length ?? 1;
  return (
    <>
      <div className="dm-preview">
        <img src={session.artUrl(v.art, v.variant) ?? ''} alt="" style={{ transform: v.flip ? 'scaleX(-1)' : undefined }} />
        <b>{name(v.art)}</b>
      </div>
      <Slider label={say('Height of the drawing')} value={v.size} min={1} max={2e6} log format={(x) => formatLength(x / 1000, units)} onChange={(size) => liveThing('stamp', v.id, { size })} />
      <Slider label={say('Turned')} value={v.rot ?? 0} min={-Math.PI} max={Math.PI} step={Math.PI / 36} format={deg} onChange={(rot) => liveThing('stamp', v.id, { rot: Math.abs(rot) < 0.01 ? undefined : rot })} />
      <Toggle label={say('Mirrored')} checked={!!v.flip} onChange={(flip) => changeThing('stamp', v.id, { flip })} />
      {n > 1 && (
        <button className="btn small" onClick={() => changeThing('stamp', v.id, { variant: (v.variant % n) + 1 })}>
          <RefreshCw size={13} /> {say('Another drawing')}
        </button>
      )}
    </>
  );
}

function LineForm({ v }: { v: DrawnLine }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const len = alongOf(v)(1) / 1000;
  let area = 0;
  if (v.closed)
    v.pts.forEach(([x, y], i) => {
      const [a, b] = v.pts[(i + 1) % v.pts.length];
      area += (x * b - a * y) / 2e6;
    });
  return (
    <>
      <p className="hint">
        {say('Length {len}', { len: formatLength(len, units) })}
        {v.closed && ` · ${say('area {area}', { area: formatArea(Math.abs(area), units) })}`}
      </p>
      {v.kind !== 'border' && <Slider label={v.kind === 'river' ? say('Width at the mouth') : say('Width')} value={v.width} min={1} max={v.kind === 'river' ? 60000 : 60} log format={(x) => formatLength(x / 1000, units)} onChange={(width) => liveThing('line', v.id, { width })} />}
      <Slider label={say('Winding')} value={v.wind} min={0} max={1.5} step={0.05} format={(x) => `${Math.round(x * 100)}%`} onChange={(wind) => liveThing('line', v.id, { wind })} />
      {v.kind === 'river' && <Toggle label={say('As broad all along')} checked={!!v.even} onChange={(even) => changeThing('line', v.id, { even })} />}
      {v.kind === 'river' && (
        <button className="btn small" onClick={() => changeThing('line', v.id, { pts: [...v.pts].reverse() })}>
          <RefreshCw size={13} /> {say('Let it flow the other way')}
        </button>
      )}
      {v.kind === 'border' && <ColorField label={say('Colour')} value={v.color ?? '#8c2f24'} swatches={['#8c2f24', '#2f5d8c', '#3f7a45', '#8a6a1f', '#6a3d82', '#33312e']} onChange={(color) => changeThing('line', v.id, { color })} />}
      <p className="hint">{say('Drag its points. A double click on the line adds a point, on a point takes it away.')}</p>
    </>
  );
}

function LabelForm({ v }: { v: DrawnLabel }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const looks = useLooks();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // (a new name is typed over at once)
  useEffect(() => {
    if (ref.current?.value === say('New name')) ref.current.select();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [v.id]);
  return (
    <>
      <div onBlur={commit} onKeyDown={written}>
        <TextField ref={ref} label={say('Text')} value={v.text} onChange={(text) => liveThing('label', v.id, { text })} />
      </div>
      <Segmented value={v.look} options={looks} onChange={(look) => changeThing('label', v.id, { look })} />
      <Slider label={say('Height of the letters')} value={v.size} min={0.5} max={1.5e6} log format={(x) => formatLength(x / 1000, units)} onChange={(size) => liveThing('label', v.id, { size })} />
      <Slider label={say('Turned')} value={v.rot} min={-Math.PI / 2} max={Math.PI / 2} step={Math.PI / 90} format={deg} onChange={(rot) => liveThing('label', v.id, { rot })} />
      <Slider label={say('Bent')} value={v.arc} min={-1} max={1} step={0.05} format={(x) => `${Math.round(x * 100)}%`} onChange={(arc) => liveThing('label', v.id, { arc })} />
      <ColorField label={say('Colour')} value={v.color ?? '#3a2717'} swatches={['#3a2717', '#24494b', '#8c2f24', '#2f5d8c', '#f6ecd2']} onChange={(color) => changeThing('label', v.id, { color })} />
    </>
  );
}

const SIGNS = ['village', 'town', 'capital', 'castle', 'fort', 'monastery', 'farm', 'port', 'camp', 'ruins', 'tower', 'lighthouse'];

function PlaceForm({ v }: { v: DrawnPlace }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const name = useArtName();
  const w = usePlaceWords();
  const kind = (v.what === 'town' ? w.sizes.find((o) => o.value === v.size) : w.kinds.find((o) => o.value === v.what))?.label.split(',')[0];
  return (
    <>
      <div onBlur={commit} onKeyDown={written}>
        <TextField label={say('Name')} value={v.name} onChange={(t) => liveThing('place', v.id, { name: t })} />
      </div>
      <p className="hint">
        {kind} · {formatLength(v.w / 1000, units)} × {formatLength(v.h / 1000, units)} · {say('{n} houses', { n: v.buildings.length })}
      </p>
      <div className="btn-row">
        <button
          className="btn small primary"
          onClick={() => {
            useDrawn.getState().setTool('build');
            session.stage?.fly(coreBox(v));
          }}
          title={say('Set down, move, turn and change its houses, walls, gardens and fields one by one')}
        >
          <Hammer size={13} /> {say('Build by hand')}
        </button>
        <button className="btn small" onClick={() => session.stage?.fly(coreBox(v))}>
          <LocateFixed size={13} /> {say('Come near')}
        </button>
      </div>
      <button className="btn small" onClick={() => layAnew(v.id)} title={say('Other plans are shown on the same ground, and what it is may be changed. What stands there now goes only if you build one of them.')}>
        <RefreshCw size={13} /> {say('Lay it out anew…')}
      </button>
      <p className="hint">{say('The sign on the map from afar:')}</p>
      <ArtGrid items={SIGNS.map((id) => ({ id, title: name(id) }))} value={v.symbol ?? null} onPick={(symbol) => changeThing('place', v.id, { symbol: symbol === v.symbol ? undefined : symbol })} />
    </>
  );
}

export function Inspector() {
  const say = useSay();
  const pick = useDrawn((s) => s.pick);
  const doc = useDrawn((s) => s.doc);
  const houses = useDrawn((s) => (s.tool === 'select' ? s.build.picked.length : 0));
  const plot = useDrawn((s) => s.tool === 'select' && !!s.build.plot);
  const close = () => {
    useDrawn.setState({ pick: null });
    useDrawn.getState().setBuild({ picked: [], plot: null });
  };
  const thing = pick && doc ? { stamp: doc.stamps, line: doc.lines, label: doc.labels, place: doc.places }[pick.kind][pick.id] : undefined;
  const title = !pick ? '' : pick.kind === 'stamp' ? say('Drawing') : pick.kind === 'label' ? say('Name') : pick.kind === 'place' ? say('Place') : { river: say('River'), road: say('Road'), border: say('Border') }[doc?.lines[pick.id]?.kind ?? 'river'];
  if (houses || plot)
    return (
      <aside className="right-panel inspector open">
        <div className="right-scroll">
          <Section
            title={plot ? say('Plot') : say('Building')}
            className="selection-section"
            actions={
              <button className="icon-btn small" onClick={close} title={say('Close (Esc)')} aria-label={say('Close (Esc)')}>
                <X size={14} />
              </button>
            }
          >
            {plot ? <PickedPlot /> : <PickedHouses />}
          </Section>
        </div>
      </aside>
    );
  return (
    <aside className={'right-panel inspector' + (thing ? ' open' : '')} aria-hidden={!thing}>
      {thing && pick && (
        // (a slider let go ends its step)
        <div className="right-scroll" onPointerUp={commit} onKeyUp={(e) => (e.target as HTMLElement).matches('input[type=range]') && commit()}>
          <Section
            key={pick.id}
            title={title}
            className="selection-section"
            actions={
              <button className="icon-btn small" onClick={close} title={say('Close (Esc)')} aria-label={say('Close (Esc)')}>
                <X size={14} />
              </button>
            }
          >
            {pick.kind === 'stamp' && <StampForm v={thing as Stamp} />}
            {pick.kind === 'line' && <LineForm v={thing as DrawnLine} />}
            {pick.kind === 'label' && <LabelForm v={thing as DrawnLabel} />}
            {pick.kind === 'place' && <PlaceForm v={thing as DrawnPlace} />}
            <div className="btn-row">
              {pick.kind !== 'place' && (
                <button className="btn small" onClick={duplicatePicked}>
                  <Copy size={13} /> {say('Duplicate')}
                </button>
              )}
              <button className="btn small danger" onClick={removePicked}>
                <Trash2 size={13} /> {say('Delete')}
              </button>
            </div>
          </Section>
        </div>
      )}
    </aside>
  );
}
