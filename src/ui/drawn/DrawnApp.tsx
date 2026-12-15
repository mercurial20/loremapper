import { ChevronDown, Download, Keyboard, Maximize, Minus, Plus, Redo2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatArea, formatLength, KM_PER_MI } from '../../core/units';
import { duplicateBuilt, nudge, removeBuilt, turnInHand } from '../../editor/drawn/build';
import { duplicatePicked, removePicked } from '../../editor/drawn/edit';
import { session } from '../../editor/drawn/session';
import { dropPlan, sketchGround } from '../../editor/drawn/settle';
import { useSay } from '../../i18n/drawn';
import { DRAWN_STYLES } from '../../render/drawn/styles';
import type { DrawnStyleId } from '../../model/drawn/types';
import { useDrawn, type DrawnTool } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { DRAWN_TOOLS } from '../../tools/drawn/tools';
import '../../styles/drawn.css';
import { ErrorBoundary } from '../ErrorBoundary';
import { CompassRose } from '../icons';
import { LanguageSwitch } from '../LanguageSwitch';
import { useHeaderFit } from '../topbar/useHeaderFit';
import { UnitsSwitch } from '../UnitsSwitch';
import { Canvas } from './Canvas';
import { DrawnDialogs } from './Dialogs';
import { Inspector } from './Inspector';
import { Panel, Rail } from './Panel';
import { PlaceBar } from './PlaceBar';
import { TOOL_DEFS } from './toolDefs';

/** The page of a drawn map: the same bars and panels as a world's map has, with what a drawing needs in them. */

function TopBar() {
  const say = useSay();
  const header = useHeaderFit();
  const doc = useDrawn((s) => s.doc);
  const past = useDrawn((s) => s.past);
  const future = useDrawn((s) => s.future);
  const saved = useDrawn((s) => s.saved);
  const { set, undo, redo, apply } = useDrawn.getState();
  const style = doc?.view.style ?? 'chronicle';
  return (
    <header className="topbar" ref={header}>
      <div className="brand">
        <CompassRose size={26} />
        <span>Loremapper</span>
        <em className="dm-mode" title={say('A prototype: what is drawn is kept, but much may still change')}>
          {say('Drawn map')}
        </em>
      </div>
      <div className="project-name">
        <input
          key={`${doc?.id}:${doc?.name}`}
          defaultValue={doc?.name ?? ''}
          aria-label={say('Name')}
          spellCheck={false}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== doc?.name) apply(say('Name of the map'), (d) => ({ ...d, name }));
            else e.target.value = doc?.name ?? '';
          }}
        />
        <button className="btn ghost" onClick={() => set({ dialog: 'maps' })}>
          {say('Maps')} <ChevronDown size={14} />
        </button>
      </div>
      <div className="tb-group">
        <button className="icon-btn" disabled={!past.length} onClick={undo} title={`${say('Undo')} (Ctrl+Z)`} aria-label={say('Undo')}>
          <Undo2 size={18} />
        </button>
        <button className="icon-btn" disabled={!future.length} onClick={redo} title={`${say('Redo')} (Ctrl+Shift+Z)`} aria-label={say('Redo')}>
          <Redo2 size={18} />
        </button>
      </div>
      <div className="tb-group dm-style">
        <label>
          <span>{say('Style')}</span>
          <select value={style} onChange={(e) => apply(say('Style'), (d) => ({ ...d, view: { ...d.view, style: e.target.value as DrawnStyleId } }))}>
            {Object.values(DRAWN_STYLES).map((s) => (
              <option key={s.id} value={s.id}>
                {say(s.name)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="spacer" />
      <span className="dm-saved">{saved ? say('Saved') : say('Saving…')}</span>
      <UnitsSwitch />
      <LanguageSwitch />
      <div className="tb-tools">
        <button className="icon-btn" onClick={() => set({ dialog: 'shortcuts' })} title={say('Keys')} aria-label={say('Keys')}>
          <Keyboard size={18} />
        </button>
      </div>
      <button className="btn primary" onClick={() => set({ dialog: 'export' })}>
        <Download size={16} /> <span>{say('Export')}</span>
      </button>
    </header>
  );
}

const nice = (v: number) => {
  const p = 10 ** Math.floor(Math.log10(v));
  return [5, 2, 1].map((n) => n * p).find((n) => n <= v) ?? p;
};

function ScaleBar() {
  const mpp = useDrawn((s) => s.mpp);
  const units = useEditor((s) => s.units);
  const m = 140 * mpp;
  const unit = units === 'imperial' ? (m > KM_PER_MI * 1000 ? KM_PER_MI * 1000 : 0.3048) : m >= 1000 ? 1000 : 1;
  const len = nice(m / unit) * unit;
  return (
    <div className="scalebar">
      <div className="scale-ticks" style={{ width: len / mpp }}>
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="scale-label">
        <span>0</span>
        <span>{formatLength(len / 1000, units)}</span>
      </div>
    </div>
  );
}

function StatusBar() {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const { cursor, mpp, doc, tool, measure, line } = useDrawn();
  let way = 0;
  for (let i = 1; i < (measure?.length ?? 0); i++) way += Math.hypot(measure![i][0] - measure![i - 1][0], measure![i][1] - measure![i - 1][1]);
  return (
    <footer className="statusbar">
      {cursor && (
        <span className="sb-item mono">
          {formatLength(cursor[0] / 1000, units)} · {formatLength(cursor[1] / 1000, units)}
        </span>
      )}
      <span className="sb-item">{say(TOOL_DEFS[tool].name)}</span>
      {way > 0 && <span className="sb-item land">{say('Distance {len}', { len: formatLength(way / 1000, units) })}</span>}
      {line && line.length > 0 && <span className="sb-item muted">{say('Enter or a double click ends the line, Esc drops it, Backspace takes back a point')}</span>}
      <span className="spacer" />
      <span className="sb-item mono">1 px ≈ {formatLength(mpp / 1000, units)}</span>
      {doc && (
        <span className="sb-item muted">
          {formatLength(doc.w / 1000, units)} × {formatLength(doc.h / 1000, units)} · {formatArea((doc.w * doc.h) / 1e6, units)}
        </span>
      )}
    </footer>
  );
}

function Notice() {
  const toast = useDrawn((s) => s.toast);
  const busy = useDrawn((s) => s.busy);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => useDrawn.setState({ toast: null }), toast.kind === 'error' ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [toast]);
  if (toast)
    return (
      <div className={'toast ' + toast.kind} role="status" key={toast.id}>
        {toast.text}
      </div>
    );
  return busy ? (
    <div className="toast" role="status">
      {busy}
    </div>
  ) : null;
}

const BY_KEY = Object.fromEntries(Object.values(TOOL_DEFS).map((d) => [`Key${d.key}`, d.id])) as Record<string, DrawnTool>;

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** The keys , and . turn what is picked or in hand by so much. */
const TURNS: Record<string, number> = { Comma: -Math.PI / 36, Period: Math.PI / 36 };

/** The keys, told by their place on the keyboard, so they are the same whatever letters it types. */
function useKeys() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const s = useDrawn.getState();
      const el = e.target as HTMLElement;
      if (s.dialog || (el.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select') ?? false)) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) s.redo();
          else s.undo();
        } else if (e.code === 'KeyY') {
          e.preventDefault();
          s.redo();
        } else if (e.code === 'KeyD') {
          e.preventDefault();
          if (!duplicateBuilt()) duplicatePicked();
        }
        return;
      }
      if (e.altKey) return;
      const st = session.stage;
      const builds = s.tool === 'build' || s.build.picked.length > 0 || !!s.build.plot;
      const size = (k: number) => s.setHand({ brushPx: Math.max(4, Math.min(260, s.hand.brushPx * k)) });
      if (e.code === 'BracketLeft') size(1 / 1.18);
      else if (e.code === 'BracketRight') size(1.18);
      else if (e.code === 'Escape') {
        if (s.before) s.cancel();
        // (one thing at a time: the line being drawn, then the plan or its ground, then what is picked)
        if (s.line || s.frame || s.measure) s.set({ line: null, frame: null, measure: null });
        else if (s.sketch) sketchGround(false);
        else if (s.trial || s.busy) dropPlan();
        else if (!DRAWN_TOOLS[s.tool].escape?.()) s.set({ pick: null });
      } else if (e.code === 'Enter') DRAWN_TOOLS[s.tool].finish?.();
      else if (e.code === 'Backspace' && s.line?.length) s.set({ line: s.line.slice(0, -1) });
      else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (!removeBuilt()) removePicked();
      } else if (ARROWS[e.code]) {
        // (what is picked goes by a metre, with Shift by a tenth; else the map moves)
        const [x, y] = ARROWS[e.code];
        const m = e.shiftKey ? 0.1 : 1;
        if (!nudge(x * m, y * m)) st?.pan(-x * 80, -y * 80);
      } else if (builds && TURNS[e.code]) turnInHand(TURNS[e.code] * (e.shiftKey ? 0.2 : 1));
      else if (builds && e.code === 'KeyR') turnInHand(Math.PI / 2);
      else if (e.code === 'Digit0') st?.fit();
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') st?.zoom(0.6);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') st?.zoom(1.67);
      else if (BY_KEY[e.code]) s.setTool(BY_KEY[e.code]);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}

// (at hand in the browser's console while developing)
if (import.meta.env.DEV) Object.assign(window, { drawn: { session, useDrawn } });

export default function DrawnApp({ id }: { id: string }) {
  const say = useSay();
  const [missing, setMissing] = useState(false);
  const open = useDrawn((s) => s.panelOpen);
  const pick = useDrawn((s) => s.pick);
  const ready = useDrawn((s) => s.packs > 0);
  const built = useDrawn((s) => s.tool === 'select' && (s.build.picked.length > 0 || !!s.build.plot));
  useKeys();
  return (
    <div className={'app drawn' + (pick || built ? ' inspecting' : '')}>
      <ErrorBoundary label={say('Top bar')}>
        <TopBar />
      </ErrorBoundary>
      <div className="workspace">
        <Rail />
        {open && ready && (
          <ErrorBoundary label={say('Tools')}>
            <Panel />
          </ErrorBoundary>
        )}
        <main className="stage">
          <Canvas id={id} onMissing={() => setMissing(true)} />
          <div className="map-chrome scale">
            <ScaleBar />
          </div>
          <div className="dm-zoom">
            <button className="icon-btn" onClick={() => session.stage?.zoom(0.5)} title={say('Nearer')} aria-label={say('Nearer')}>
              <Plus size={17} />
            </button>
            <button className="icon-btn" onClick={() => session.stage?.zoom(2)} title={say('Farther')} aria-label={say('Farther')}>
              <Minus size={17} />
            </button>
            <button className="icon-btn" onClick={() => session.stage?.fit()} title={say('The whole map')} aria-label={say('The whole map')}>
              <Maximize size={16} />
            </button>
          </div>
          <Notice />
          <ErrorBoundary label={say('Tools')}>
            <PlaceBar />
          </ErrorBoundary>
          <ErrorBoundary label={say('Properties')}>
            <Inspector />
          </ErrorBoundary>
        </main>
      </div>
      <ErrorBoundary label={say('Status bar')}>
        <StatusBar />
      </ErrorBoundary>
      <ErrorBoundary label={say('Dialog')}>
        <DrawnDialogs missing={missing} />
      </ErrorBoundary>
    </div>
  );
}
