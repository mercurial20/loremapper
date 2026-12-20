import { FileArchive, Globe2, Image as ImageIcon, LoaderCircle, WandSparkles } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import { exportDrawnFile, worldOverDrawing } from '../../editor/drawn/create';
import { redrawLayer, regenerate } from '../../editor/drawn/generate';
import { makePlace, nameFor } from '../../editor/drawn/settle';
import { session } from '../../editor/drawn/session';
import { downloadBlob, safeFileName } from '../../editor/png';
import { formatNumber } from '../../i18n';
import { useSay, W_ } from '../../i18n/drawn';
import { N_ } from '../../i18n/mark';
import { APP_VERSION } from '../../version';
import { formatLength } from '../../core/units';
import { thingsThat } from '../../model/drawn/seen';
import type { PlaceWish } from '../../model/drawn/types';
import { useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import type { Sketch } from '../../terrain/drawn/sketch';
import { Hint, Segmented, Select, Slider, TextField, Toggle } from '../controls/controls';
import { Modal } from '../dialogs/Modal';
import { ShareDialog } from '../dialogs/ShareDialog';
import { WhatsNewDialog } from '../dialogs/WhatsNewDialog';
import { shouldOfferShare } from '../share';
import { MapSettings } from './MapSettings';
import { BiomeDialog } from './BiomeDialog';
import { Civilization, type Layer } from './Civilization';
import { scaleOf } from '../../terrain/drawn/scale';
import { askedOf, firstWish, GenerateDrawn } from './GenerateDrawn';
import { OFFERED_TOOLS, useWord, type Word } from './toolDefs';
import { usePlaceWords } from './words';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// (what both kinds of maps share draws the worlds' editor in with it: it comes when it is asked for)
const MapsList = lazy(() => import('../dialogs/MapsList').then((m) => ({ default: m.MapsList })));
const NewMapFlow = lazy(() => import('../newMap/NewMapFlow').then((m) => ({ default: m.NewMapFlow })));

/** The widths a picture is offered at, as on a world's map (dialogs/export/ImageExport.tsx). */
const WIDTHS = [1024, 2048, 4096, 8192, 12288];

/**
 * Export, laid out as a world's (dialogs/export/ExportDialog.tsx): a tab for the picture, one for
 * the map's own file, and one of the drawn map's own, a world to trace over it. What is set in a
 * tab stays while the dialog is open.
 */
function ExportDialog({ onClose }: { onClose: () => void }) {
  const say = useSay();
  const { t } = useTranslation();
  const doc = useDrawn((s) => s.doc)!;
  const { notify } = useDrawn.getState();
  const secrets = thingsThat(doc, (v) => v.secret).length;
  const [tab, setTab] = useState<'image' | 'project' | 'world'>('image');
  const [region, setRegion] = useState<'map' | 'view'>('view');
  const [width, setWidth] = useState(4096);
  const [type, setType] = useState<'image/png' | 'image/jpeg'>('image/png');
  const [reader, setReader] = useState<'master' | 'players'>('master');
  const [done, setDone] = useState<number | null>(null);
  const st = session.stage;
  /** What is drawn: the whole sheet, or what is in view of it. */
  const boxOf = () => {
    if (region === 'map' || !st) return { x0: 0, y0: 0, x1: doc.w, y1: doc.h };
    const round = doc.kind === 'planet';
    const a = st.toMap(0, 0);
    const b = st.toMap(st.width, st.height);
    return { ...(round ? { x0: Math.max(a[0], (a[0] + b[0] - doc.w) / 2), x1: Math.min(b[0], (a[0] + b[0] + doc.w) / 2) } : { x0: Math.max(0, a[0]), x1: Math.min(doc.w, b[0]) }), y0: Math.max(0, a[1]), y1: Math.min(doc.h, b[1]) };
  };
  const box = boxOf();
  const tall = (box.y1 - box.y0) / (box.x1 - box.x0 || 1);
  // (a canvas holds no side longer than this)
  const w = Math.round(Math.min(width, tall > 1 ? 16000 / tall : 16000));
  const h = Math.round(w * tall);
  const image = async () => {
    setDone(0);
    try {
      const o = { w, box, type, reader, u: region === 'view' && st ? w / st.width : Math.max(1, w / 1800) };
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
      notify(t('Export failed: {error}', { error: errorText(e) }), 'error');
    } finally {
      setDone(null);
    }
  };
  return (
    <Modal title={t('Export')} onClose={onClose} wide>
      <div className="export-tabs">
        <button className={tab === 'image' ? 'on' : ''} onClick={() => setTab('image')}>
          <ImageIcon size={18} />
          <b>{t('Map image')}</b>
          <small>{say('A flat picture for sharing or printing, PNG or JPEG: it cannot be edited again.')}</small>
        </button>
        <button className={tab === 'project' ? 'on' : ''} onClick={() => setTab('project')}>
          <FileArchive size={18} />
          <b>{t('Editable project')}</b>
          <small>{say('Everything that is drawn, your biomes and pictures. Open it again to go on.')}</small>
        </button>
        <button className={tab === 'world' ? 'on' : ''} onClick={() => setTab('world')}>
          <Globe2 size={18} />
          <b>{say('Into a world')}</b>
          <small>{say('A new world’s map of the same size, this drawing under it to trace from.')}</small>
        </button>
      </div>
      {tab === 'image' && (
        <div className="export-body">
          <Segmented
            label={t('Area')}
            value={region}
            options={[
              { value: 'view', label: t('Current view') },
              { value: 'map', label: doc.kind === 'planet' ? t('Whole planet') : t('Whole map') },
            ]}
            onChange={setRegion}
          />
          <Segmented label={t('Width')} value={String(width)} options={WIDTHS.map((v) => ({ value: String(v), label: `${v}px` }))} onChange={(v) => setWidth(Number(v))} />
          <Segmented
            label={say('Format')}
            value={type}
            options={[
              { value: 'image/png', label: 'PNG' },
              { value: 'image/jpeg', label: 'JPEG' },
            ]}
            onChange={setType}
          />
          <Segmented
            label={t('The map is for')}
            value={reader}
            onChange={setReader}
            options={[
              { value: 'master', label: t('The master (all of it)') },
              { value: 'players', label: t('The players') },
            ]}
          />
          <Hint>
            {reader === 'master'
              ? secrets
                ? t('Master’s map: no fog over it, and its secret things on it ({n}).', { n: secrets })
                : t('Master’s map: the whole map, no fog over it.')
              : secrets
                ? t('Players’ map: fogged areas are covered, and the secret things are left out ({n}).', { n: secrets })
                : t('Players’ map: fogged areas are covered. Nothing on this map is marked secret.')}
          </Hint>
          {doc.underlay && (
            <Toggle
              label={t('Include reference image')}
              checked={doc.underlay.inExport}
              onChange={(inExport) => useDrawn.getState().apply(say('Picture to trace from'), (d) => (d.underlay ? { ...d, underlay: { ...d.underlay, inExport } } : d))}
            />
          )}
          <p className="hint">{t('Output: {w} × {h} px ({mp} MP). Large images are rendered in tiles and may take a moment.', { w: formatNumber(w), h: formatNumber(h), mp: formatNumber((w * h) / 1e6, 1) })}</p>
          <div className="btn-row end">
            <button className="btn primary" disabled={done !== null} onClick={() => void image()}>
              <ImageIcon size={14} /> {done !== null ? say('Drawing… {n}%', { n: Math.round(done * 100) }) : type === 'image/png' ? t('Export PNG') : say('Export JPEG')}
            </button>
          </div>
        </div>
      )}
      {tab === 'project' && (
        <div className="export-body">
          <p className="hint">{t('Your work is already saved automatically in this browser — use this for backups and moving between computers.')}</p>
          <div className="btn-row end">
            <button className="btn primary" onClick={() => void exportDrawnFile().then(() => onClose(), (e) => notify(errorText(e), 'error'))}>
              <FileArchive size={14} /> {t('Export project')}
            </button>
          </div>
        </div>
      )}
      {tab === 'world' && (
        <div className="export-body">
          <p className="hint">{say('Begins a new empty world’s map of the same size, with a picture of this drawing laid under it to trace from. The two maps are not joined.')}</p>
          <div className="btn-row end">
            <button className="btn primary" onClick={() => void worldOverDrawing().catch((e) => notify(errorText(e), 'error'))}>
              <Globe2 size={14} /> {say('A new world over this drawing')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** The keys that are not a tool's, as a world's map lists them (dialogs/ShortcutsDialog.tsx): its words where the key does the same, the drawn map's own where it does more. */
const GENERAL: [Word, Word][] = [
  ['Ctrl/⌘ Z', { map: N_('Undo') }],
  ['Ctrl/⌘ Shift Z · Ctrl Y', { map: N_('Redo') }],
  ['Ctrl/⌘ S', { map: N_('Save now (saving is automatic)') }],
  ['Ctrl/⌘ D', { map: N_('Duplicate selection') }],
  ['Ctrl/⌘ A', W_('With Select: pick everything')],
  ['Ctrl/⌘ 0', { map: N_('Fit whole map') }],
  [{ map: N_('Delete / Backspace') }, { map: N_('Delete selection (or last draft point)') }],
  [{ map: N_('Arrows') }, W_('Move the picked building by a metre, another thing by a point of the screen, with Shift by ten; else the map')],
  ['Esc', { map: N_('Cancel drawing / clear selection') }],
  [{ map: N_('Enter / double-click') }, W_('Finish a line or a measurement')],
  ['[ / ]', { map: N_('Brush radius (or object size)') }],
  [{ map: N_('Alt + wheel') }, { map: N_('Brush radius') }],
  [W_('Shift (painting)'), W_('The brush the other way: water for land, rubbing out for a biome')],
  ['1 – 8', { map: N_('Pick biome while painting') }],
  [W_('Space + drag · middle drag'), { map: N_('Pan') }],
  [{ map: N_('Wheel · pinch') }, { map: N_('Zoom at cursor') }],
  ['+ −', W_('Nearer and farther')],
  [', .', W_('Turn what is in hand or picked by 15°, with Shift by 5°')],
  ['R', W_('Turn it by a quarter, with Shift back')],
  ['F', W_('As a planet, if the map is one')],
  ['\\', { map: N_('Hide or show the right panel') }],
  ['?', { map: N_('This help') }],
];

function Shortcuts({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const word = useWord();
  return (
    <Modal title={t('Keyboard shortcuts')} onClose={onClose} wide footer={<small className="muted">Loremapper v{APP_VERSION} · {t('data is stored locally in this browser')}</small>}>
      <div className="shortcuts">
        <div>
          <h4>{t('Tools')}</h4>
          <dl>
            {OFFERED_TOOLS.map((d) => (
              <div key={d.id}>
                <dt>
                  <kbd>{d.key}</kbd>
                </dt>
                <dd>{word(d.name)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <h4>{t('General')}</h4>
          <dl>
            {GENERAL.map(([k, v], i) => (
              <div key={i}>
                <dt>
                  <kbd>{word(k)}</kbd>
                </dt>
                <dd>{word(v)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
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
  if (dialog === 'shortcuts') return <Shortcuts onClose={close} />;
  if (dialog === 'settings') return <MapSettings onClose={close} />;
  if (dialog === 'share') return <ShareDialog onClose={close} />;
  if (dialog === 'whatsNew') return <WhatsNewDialog drawn={{ close }} />;
  return null;
}

