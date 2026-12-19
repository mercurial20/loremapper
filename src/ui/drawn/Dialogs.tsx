import { Download, Globe2, LoaderCircle, WandSparkles } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import { exportDrawnFile, worldOverDrawing } from '../../editor/drawn/create';
import { redrawLayer, regenerate } from '../../editor/drawn/generate';
import { makePlace, nameFor } from '../../editor/drawn/settle';
import { session } from '../../editor/drawn/session';
import { downloadBlob, safeFileName } from '../../editor/png';
import { useSay } from '../../i18n/drawn';
import { formatLength } from '../../core/units';
import { thingsThat } from '../../model/drawn/seen';
import type { PlaceWish } from '../../model/drawn/types';
import { useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import type { Sketch } from '../../terrain/drawn/sketch';
import { Hint, Segmented, Select, Slider, TextField, Toggle } from '../controls/controls';
import { Modal } from '../dialogs/Modal';
import { ShareDialog } from '../dialogs/ShareDialog';
import { shouldOfferShare } from '../share';
import { BiomeDialog } from './BiomeDialog';
import { Civilization, type Layer } from './Civilization';
import { scaleOf } from '../../terrain/drawn/scale';
import { askedOf, firstWish, GenerateDrawn } from './GenerateDrawn';
import { OFFERED_TOOLS } from './toolDefs';
import { usePlaceWords } from './words';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// (what both kinds of maps share draws the worlds' editor in with it: it comes when it is asked for)
const MapsList = lazy(() => import('../dialogs/MapsList').then((m) => ({ default: m.MapsList })));
const NewMapFlow = lazy(() => import('../newMap/NewMapFlow').then((m) => ({ default: m.NewMapFlow })));

const WIDTHS = ['2048', '4096', '8192'] as const;

function ExportDialog({ onClose }: { onClose: () => void }) {
  const say = useSay();
  const doc = useDrawn((s) => s.doc)!;
  const { notify } = useDrawn.getState();
  const secrets = thingsThat(doc, (v) => v.secret).length;
  const [region, setRegion] = useState<'map' | 'view'>('map');
  const [width, setWidth] = useState<(typeof WIDTHS)[number]>('4096');
  const [type, setType] = useState<'image/png' | 'image/jpeg'>('image/png');
  const [reader, setReader] = useState<'master' | 'players'>(doc.view.players ? 'players' : 'master');
  const [done, setDone] = useState<number | null>(null);
  const image = async () => {
    const st = session.stage!;
    const round = doc.kind === 'planet';
    const a = st.toMap(0, 0);
    const b = st.toMap(st.width, st.height);
    const box = region === 'view' ? { ...(round ? { x0: Math.max(a[0], (a[0] + b[0] - doc.w) / 2), x1: Math.min(b[0], (a[0] + b[0] + doc.w) / 2) } : { x0: Math.max(0, a[0]), x1: Math.min(doc.w, b[0]) }), y0: Math.max(0, a[1]), y1: Math.min(doc.h, b[1]) } : { x0: 0, y0: 0, x1: doc.w, y1: doc.h };
    const tall = (box.y1 - box.y0) / (box.x1 - box.x0);
    // (a canvas holds no side longer than this)
    const w = Math.round(Math.min(Number(width), tall > 1 ? 16000 / tall : 16000));
    setDone(0);
    try {
      const o = { w, box, type, reader, u: region === 'view' ? w / st.width : Math.max(1, w / 1800) };
      // (once to learn which greater drawings it needs, once with them)
      await session.picture({ ...o, w: Math.min(w, 2048), u: (o.u * Math.min(w, 2048)) / w });
      const blob = await session.picture({ ...o, onProgress: setDone });
      if (!blob) throw new Error(say('the picture is too large for this browser'));
      downloadBlob(blob, `${safeFileName(doc.name)}${reader === 'players' ? '-player' : ''}-${w}.${type === 'image/png' ? 'png' : 'jpg'}`);
      track('map_exported', { format: 'image', projection: 'flat', audience: reader, secrets: secrets ? 'some' : 'none' });
      if (shouldOfferShare()) useDrawn.getState().set({ dialog: 'share' });
      else onClose();
    } catch (e) {
      track('operation_failed', { op: 'export' });
      notify(say('Export failed: {error}', { error: errorText(e) }), 'error');
    } finally {
      setDone(null);
    }
  };
  return (
    <Modal title={say('Export')} onClose={onClose}>
      <h4 className="dm-h">{say('Picture')}</h4>
      <Segmented
        value={region}
        options={[
          { value: 'map', label: say('The whole map') },
          { value: 'view', label: say('What is in view') },
        ]}
        onChange={setRegion}
      />
      <div className="grid2">
        <Select label={say('Width, pixels')} value={width} options={WIDTHS.map((v) => ({ value: v, label: v }))} onChange={setWidth} />
        <Select
          label={say('Format')}
          value={type}
          options={[
            { value: 'image/png', label: 'PNG' },
            { value: 'image/jpeg', label: 'JPEG' },
          ]}
          onChange={setType}
        />
      </div>
      <Segmented
        label={say('The map is for')}
        value={reader}
        onChange={setReader}
        options={[
          { value: 'master', label: say('The master (all of it)') },
          { value: 'players', label: say('The players') },
        ]}
      />
      <Hint>
        {reader === 'master'
          ? secrets
            ? say('Master’s map: no fog over it, and its secret things on it ({n}).', { n: secrets })
            : say('Master’s map: the whole map, no fog over it.')
          : secrets
            ? say('Players’ map: fogged areas are covered, and the secret things are left out ({n}).', { n: secrets })
            : say('Players’ map: fogged areas are covered. Nothing on this map is marked secret.')}
      </Hint>
      {doc.underlay && (
        <Toggle
          label={say('With the picture to trace from')}
          checked={doc.underlay.inExport}
          onChange={(inExport) => useDrawn.getState().apply(say('Picture to trace from'), (d) => (d.underlay ? { ...d, underlay: { ...d.underlay, inExport } } : d))}
        />
      )}
      <button className="btn primary" disabled={done !== null} onClick={() => void image()}>
        <Download size={14} /> {done === null ? say('Save the picture') : say('Drawing… {n}%', { n: Math.round(done * 100) })}
      </button>
      <h4 className="dm-h">{say('The map itself')}</h4>
      <p className="hint">{say('One file with all that is drawn, your biomes and pictures: to keep, or to open on another computer.')}</p>
      <button className="btn" onClick={() => void exportDrawnFile().catch((e) => notify(errorText(e), 'error'))}>
        <Download size={14} /> {say('Save the map’s file')}
      </button>
      <h4 className="dm-h">{say('Into a world')}</h4>
      <p className="hint">{say('Begins a new empty world’s map of the same size, with a picture of this drawing laid under it to trace from. The two maps are not joined.')}</p>
      <button className="btn" onClick={() => void worldOverDrawing().catch((e) => notify(errorText(e), 'error'))}>
        <Globe2 size={14} /> {say('A new world over this drawing')}
      </button>
    </Modal>
  );
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const say = useSay();
  const rows: [string, string][] = [
    ...OFFERED_TOOLS.map((d): [string, string] => [d.key, say(d.name)]),
    ['[ ]', say('A smaller or larger brush')],
    ['Shift', say('The brush the other way: water for land, rubbing out for a biome')],
    [say('Space'), say('Move the map with any tool')],
    ['+ −', say('Nearer and farther')],
    ['Ctrl 0', say('The whole map')],
    ['Enter', say('End a line')],
    ['Esc', say('Drop the line, let go of what is picked')],
    ['Shift', say('With Select: pick one more, or draw a frame about several')],
    ['Ctrl A', say('Pick everything')],
    ['Del', say('Delete what is picked')],
    ['Ctrl D', say('A copy of what is picked')],
    [', .', say('Turn what is in hand or picked by 15°, with Shift by 5°')],
    ['R', say('Turn it by a quarter, with Shift back')],
    ['← ↑ → ↓', say('Move the picked building by a metre, another thing by a point of the screen, with Shift by ten; else the map')],
    ['1 … 8', say('With the Biome brush: one of the first eight biomes')],
    ['Alt', say('And the wheel: the size of the brush. While a road is laid: it is drawn to nothing')],
    ['G', say('Realms')],
    ['F', say('As a planet, if the map is one')],
    ['\\', say('Fold the panel')],
    ['Ctrl S', say('Save now')],
    ['Ctrl Z', say('Undo')],
    ['Ctrl Shift Z', say('Redo')],
  ];
  return (
    <Modal title={say('Keys')} onClose={onClose}>
      <dl className="dm-keys">
        {rows.map(([k, v], i) => (
          <div key={i}>
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

/** A frame was laid for a place: its name and what it is for, before it is made. */
function PlaceDialog() {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const box = useDrawn((s) => s.asking);
  const w = usePlaceWords();
  const [what, setWhat] = useState<PlaceWish['what']>('town');
  const [name, setName] = useState(() => nameFor({ what: 'town' }));
  const close = () => useDrawn.setState({ dialog: null, asking: null });
  if (!box) return null;
  const create = () => makePlace(name, box, { what, size: 'town' });
  return (
    <Modal
      title={say('New place')}
      onClose={close}
      footer={
        <div className="btn-row end">
          <button className="btn" onClick={close}>
            {say('Cancel')}
          </button>
          <button className="btn primary" onClick={create}>
            {say('Create place')}
          </button>
        </div>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <TextField label={say('Name')} value={name} onChange={setName} autoFocus />
      </form>
      <Select label={say('What')} value={what} options={w.kinds} onChange={setWhat} />
      <p className="hint">
        {say('Size')}: {formatLength((box.x1 - box.x0) / 1000, units)} × {formatLength((box.y1 - box.y0) / 1000, units)}
      </p>
    </Modal>
  );
}

/** The open map generated anew, in its own size. */
function GenerateDialog({ onClose }: { onClose: () => void }) {
  const say = useSay();
  const doc = useDrawn((s) => s.doc)!;
  const { notify } = useDrawn.getState();
  const sheet = { w: doc.w, h: doc.h, round: doc.kind === 'planet' };
  const [wish, setWish] = useState(() => firstWish(doc.wish));
  const [layer, setLayer] = useState<Layer>('all');
  const partial = Object.values(doc.places).some((p) => p.settlement);
  const put = (patch: Partial<typeof wish>) => setWish({ ...wish, ...patch });
  const [made, setMade] = useState<Sketch | null>(null);
  const [working, setWorking] = useState<[number, number] | null>(null);
  const bare = !doc.ground.length && !doc.cover.length && ![doc.stamps, doc.lines, doc.places, doc.labels].some((t) => Object.keys(t).length);
  const go = async () => {
    setWorking([0, 0]);
    try {
      if (layer !== 'all') {
        const ask = askedOf(wish, sheet);
        if (layer === 'realm') ask.politics = (ask.politics ?? 0) + 1;
        if (layer === 'names') ask.naming = (ask.naming ?? 0) + 1;
        await redrawLayer(layer, ask);
      } else await regenerate({ wish: askedOf(wish, sheet), build: wish.build, made: made ?? undefined, onProgress: (n, of) => setWorking([n, of]) });
      onClose();
    } catch (e) {
      track('operation_failed', { op: 'generate' });
      notify(errorText(e), 'error');
      setWorking(null);
    }
  };
  return (
    <Modal title={say('Generate the map anew')} wide onClose={working ? () => {} : onClose}>
      <div className="dm-new">
        {partial && <Select label={say('Generate again')} value={layer} options={[
          { value: 'all', label: say('Entire map') },
          { value: 'journey', label: say('Roads and crossings') },
          { value: 'realm', label: say('Realms and borders') },
          { value: 'names', label: say('Place and realm names') },
        ]} onChange={(v) => { setLayer(v); setMade(null); setWish(firstWish(doc.wish)); }} />}
        {layer === 'all' ? <GenerateDrawn wish={wish} sheet={sheet} onWish={setWish} onMade={setMade} /> : (
          <div className="dm-gen-how">
            {layer === 'realm' && <Slider label={say('Realms')} min={0} max={scaleOf(sheet.w, sheet.h, sheet.round).realms[1]} value={askedOf(wish, sheet).realms} step={1} onChange={(realms) => put({ realms })} />}
            <Civilization wish={wish} layer={layer} put={put} />
          </div>
        )}
        <div className="new-map-foot">
          <span className="hint">{bare ? '' : layer !== 'all' ? say('Only generated objects in this layer change. Lock any you want to keep.') : say('All that is drawn now gives way to the new map. Undo brings it back.')}</span>
          <button className="btn" onClick={onClose} disabled={!!working}>
            {say('Cancel')}
          </button>
          <button className="btn primary" onClick={() => void go()} disabled={!!working}>
            {working ? <LoaderCircle size={14} className="spin" /> : <WandSparkles size={14} />} {working?.[1] ? say('Building the settlements: {n} of {of}', { n: working[0], of: working[1] }) : say('Generate')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DrawnDialogs({ missing }: { missing: boolean }) {
  const { t } = useTranslation();
  const dialog = useDrawn((s) => s.dialog);
  const { set, notify } = useDrawn.getState();
  const close = () => useDrawn.setState({ dialog: null });
  if (dialog === 'new')
    return (
      <Modal title={t('New map')} wide onClose={close}>
        <Suspense fallback={null}>
          <NewMapFlow onCancel={close} />
        </Suspense>
      </Modal>
    );
  // (the map of this address is gone: what there is is shown)
  if (dialog === 'maps' || missing)
    return (
      <Modal title={t('Your maps')} wide onClose={missing ? () => {} : close}>
        <Suspense fallback={null}>
          <MapsList onNew={() => set({ dialog: 'new' })} onClose={close} onError={(text) => notify(text, 'error')} />
        </Suspense>
      </Modal>
    );
  if (dialog === 'generate') return <GenerateDialog onClose={close} />;
  if (dialog === 'place') return <PlaceDialog />;
  if (dialog === 'export') return <ExportDialog onClose={close} />;
  if (dialog === 'biome') return <BiomeDialog />;
  if (dialog === 'share') return <ShareDialog onClose={close} />;
  if (dialog === 'shortcuts') return <Shortcuts onClose={close} />;
  return null;
}

