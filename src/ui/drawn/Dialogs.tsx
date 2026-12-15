import { Download, Globe2, Plus, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { goToDrawn, goToWorlds } from '../../editor/drawn/address';
import { exportDrawnFile, importDrawnFile, worldOverDrawing } from '../../editor/drawn/create';
import { session } from '../../editor/drawn/session';
import { downloadBlob, safeFileName } from '../../editor/png';
import { useSay } from '../../i18n/drawn';
import { getLocale } from '../../i18n';
import { setSetting } from '../../persistence/db';
import { listProjects, type ProjectSummary } from '../../persistence/projects';
import { useDrawn } from '../../store/drawn';
import { Segmented, Select, Toggle } from '../controls/controls';
import { Modal } from '../dialogs/Modal';
import { BiomeDialog } from './BiomeDialog';
import { FileButton } from './common';
import { DrawnMapCards, Thumb } from './MapCards';
import { NewDrawn } from './NewDrawn';
import { TOOL_DEFS } from './toolDefs';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** All maps, of both kinds: the drawn ones and the worlds. */
function MapsDialog({ onClose }: { onClose?: () => void }) {
  const say = useSay();
  const { set, notify } = useDrawn.getState();
  const current = useDrawn((s) => s.doc?.id);
  const [worlds, setWorlds] = useState<ProjectSummary[]>([]);
  useEffect(() => {
    void session.save(true);
    void listProjects().then(setWorlds);
  }, []);
  return (
    <Modal title={say('Your maps')} onClose={onClose ?? (() => {})} wide>
      <div className="projects-head">
        <button className="btn primary" onClick={() => set({ dialog: 'new' })}>
          <Plus size={14} /> {say('New drawn map')}
        </button>
        <button className="btn" onClick={goToWorlds}>
          <Globe2 size={14} /> {say('To the worlds')}
        </button>
        <FileButton className="btn" accept=".loredraw,application/zip" onFile={(f) => void importDrawnFile(f).then(goToDrawn, (e) => notify(errorText(e), 'error'))}>
          <Upload size={14} /> {say('Open a file…')}
        </FileButton>
      </div>
      <div className="project-grid">
        <DrawnMapCards current={current} onGone={() => location.reload()} />
        {worlds.map((p) => (
          <div key={p.id} className="project-card">
            <button
              className="project-thumb"
              title={say('Open')}
              onClick={async () => {
                await session.save();
                await setSetting('lastProject', p.id);
                goToWorlds();
              }}
            >
              <Thumb blob={p.thumbnail} />
              <span className="dm-badge world">{say('World')}</span>
            </button>
            <div className="project-info">
              <b>{p.name}</b>
              <small>{new Date(p.updatedAt).toLocaleString(getLocale())}</small>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

const WIDTHS = ['2048', '4096', '8192'] as const;

function ExportDialog({ onClose }: { onClose: () => void }) {
  const say = useSay();
  const doc = useDrawn((s) => s.doc)!;
  const { notify } = useDrawn.getState();
  const [region, setRegion] = useState<'map' | 'view'>('map');
  const [width, setWidth] = useState<(typeof WIDTHS)[number]>('4096');
  const [type, setType] = useState<'image/png' | 'image/jpeg'>('image/png');
  const [done, setDone] = useState<number | null>(null);
  const image = async () => {
    const st = session.stage!;
    const a = st.toMap(0, 0);
    const b = st.toMap(st.width, st.height);
    const box = region === 'view' ? { x0: Math.max(0, a[0]), y0: Math.max(0, a[1]), x1: Math.min(doc.w, b[0]), y1: Math.min(doc.h, b[1]) } : { x0: 0, y0: 0, x1: doc.w, y1: doc.h };
    const tall = (box.y1 - box.y0) / (box.x1 - box.x0);
    // (a canvas holds no side longer than this)
    const w = Math.round(Math.min(Number(width), tall > 1 ? 16000 / tall : 16000));
    setDone(0);
    try {
      const o = { w, box, type, u: region === 'view' ? w / st.width : Math.max(1, w / 1800) };
      // (once to learn which greater drawings it needs, once with them)
      await session.picture({ ...o, w: Math.min(w, 2048), u: (o.u * Math.min(w, 2048)) / w });
      const blob = await session.picture({ ...o, onProgress: setDone });
      if (!blob) throw new Error(say('the picture is too large for this browser'));
      downloadBlob(blob, `${safeFileName(doc.name)}-${w}.${type === 'image/png' ? 'png' : 'jpg'}`);
      onClose();
    } catch (e) {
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
    ...Object.values(TOOL_DEFS).map((d): [string, string] => [d.key, say(d.name)]),
    ['[ ]', say('A smaller or larger brush')],
    ['Shift', say('The brush the other way: water for land, rubbing out for a biome')],
    [say('Space'), say('Move the map with any tool')],
    ['+ −', say('Nearer and farther')],
    ['0', say('The whole map')],
    ['Enter', say('End a line')],
    ['Esc', say('Drop the line, let go of what is picked')],
    ['Del', say('Delete what is picked')],
    ['Ctrl D', say('A copy of what is picked')],
    [', .', say('Turn the building in hand or picked, R by a quarter')],
    ['← ↑ → ↓', say('Move the picked building by a metre, with Shift by a tenth; else the map')],
    ['Ctrl Z', say('Undo')],
    ['Ctrl Shift Z', say('Redo')],
  ];
  return (
    <Modal title={say('Keys')} onClose={onClose}>
      <dl className="dm-keys">
        {rows.map(([k, v]) => (
          <div key={k}>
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

export function DrawnDialogs({ missing }: { missing: boolean }) {
  const say = useSay();
  const dialog = useDrawn((s) => s.dialog);
  const close = () => useDrawn.setState({ dialog: null });
  if (dialog === 'new')
    return (
      <Modal title={say('New drawn map')} onClose={close}>
        <NewDrawn />
      </Modal>
    );
  // (the map of this address is gone: what there is is shown)
  if (dialog === 'maps' || missing) return <MapsDialog onClose={missing ? undefined : close} />;
  if (dialog === 'export') return <ExportDialog onClose={close} />;
  if (dialog === 'biome') return <BiomeDialog />;
  if (dialog === 'shortcuts') return <Shortcuts onClose={close} />;
  return null;
}

