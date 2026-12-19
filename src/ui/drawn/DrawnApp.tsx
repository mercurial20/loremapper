import { ChevronDown, CloudFog, Download, Eye, EyeOff, Globe2, Keyboard, Maximize, Minus, Plus, Redo2, Undo2, WandSparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatArea, formatLength, KM_PER_MI } from '../../core/units';
import { duplicateBuilt, nudge, removeBuilt, turnInHand } from '../../editor/drawn/build';
import { duplicatePicked, nudgePicked, pickEverything, removePicked, turnPicked } from '../../editor/drawn/edit';
import { showPlayers } from '../../editor/drawn/fog';
import { session } from '../../editor/drawn/session';
import { giveUp, leavePlace, sketchGround } from '../../editor/drawn/settle';
import { useSay } from '../../i18n/drawn';
import { fogAt } from '../../model/drawn/fog';
import { BIOME_PACK } from '../../model/drawn/biomes';
import { DRAWN_STYLES } from '../../render/drawn/styles';
import type { DrawnStyleId } from '../../model/drawn/types';
import { useDrawn, type DrawnTool } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { APP_VERSION } from '../../version';
import { resizeHand, toolNow } from '../../tools/drawn/tools';
import '../../styles/drawn.css';
import { ErrorBoundary } from '../ErrorBoundary';
import { CompassRose } from '../icons';
import { LanguageSwitch } from '../LanguageSwitch';
import { SupportButton, SupportCard } from '../support/Support';
import { useHeaderFit } from '../topbar/useHeaderFit';
import { UnitsSwitch } from '../UnitsSwitch';
import { Canvas } from './Canvas';
import { DrawnDialogs } from './Dialogs';
import { Inspector } from './Inspector';
import { Panel, Rail } from './Panel';
import { PlaceBar } from './PlaceBar';
import { PlanetView } from './PlanetView';
import { OFFERED_TOOLS, TOOL_DEFS } from './toolDefs';

/** The page of a drawn map: the same bars and panels as a world's map has, with what a drawing needs in them. */

/** What a step back or forward is about. */
const said = (what: string, steps: { label: string }[]) => (steps[steps.length - 1]?.label ? `${what}: ${steps[steps.length - 1].label}` : what);

function TopBar() {
  const say = useSay();
  const header = useHeaderFit();
  const doc = useDrawn((s) => s.doc);
  const past = useDrawn((s) => s.past);
  const future = useDrawn((s) => s.future);
  const saved = useDrawn((s) => s.saved);
  const { set, undo, redo, apply } = useDrawn.getState();
  const style = doc?.view.style ?? 'chronicle';
  const players = !!doc?.view.players;
  return (
    <header className="topbar" ref={header}>
      <div className="brand">
        <CompassRose size={26} />
        <span>Loremapper</span>
        <em className="stage" title={`v${APP_VERSION}`}>
          alpha
        </em>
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
        <button className="icon-btn" disabled={!past.length} onClick={undo} title={`${said(say('Undo'), past)} (Ctrl+Z)`} aria-label={say('Undo')}>
          <Undo2 size={18} />
        </button>
        <button className="icon-btn" disabled={!future.length} onClick={redo} title={`${said(say('Redo'), future)} (Ctrl+Shift+Z)`} aria-label={say('Redo')}>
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
      <button className="btn" onClick={() => set({ dialog: 'generate' })} disabled={!doc} title={say('Generate the map anew')}>
        <WandSparkles size={16} /> <span>{say('Generation')}</span>
      </button>
      <button className={'chip' + (players ? '' : ' on')} onClick={() => showPlayers(!players)} disabled={!doc} title={say('Show content hidden by fog (editor only)')}>
        {players ? <EyeOff size={14} /> : <Eye size={14} />} <CloudFog size={14} /> <span>{players ? say('Player view') : say('See through fog')}</span>
      </button>
      <div className="spacer" />
      <span className="dm-saved">{saved ? say('Saved') : say('Saving…')}</span>
      <UnitsSwitch />
      <LanguageSwitch />
      <SupportButton />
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
  const fog = doc && cursor ? fogAt(doc, ...cursor) : 0;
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
      {fog > 0.02 && <span className="sb-item">{say('Fog {n}%', { n: Math.round(fog * 100) })}</span>}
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

const BY_KEY = Object.fromEntries(OFFERED_TOOLS.map((d) => [`Key${d.key}`, d.id])) as Record<string, DrawnTool>;

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** The keys that turn what is picked or in hand, and by how many degrees; with Shift. The same as a world's map has. */
const TURNS: Record<string, [number, number]> = { Comma: [-15, -5], Period: [15, 5], KeyR: [90, -90] };

/** The keys, told by their place on the keyboard, so they are the same whatever letters it types. */
function useKeys() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const s = useDrawn.getState();
      const el = e.target as HTMLElement;
      if (s.dialog) return;
      if (s.planet) {
        if (e.code === 'Escape' || e.code === 'KeyF') s.set({ planet: false });
        return;
      }
      if (el.matches?.('input:not([type=range]):not([type=checkbox]),textarea,select')) {
        // (Esc is for what is in the hand even while a field of the panel still has the keys)
        if (e.code !== 'Escape') return;
        el.blur();
        if (!s.build.inHand && !s.build.plotInHand && !s.before) return;
      }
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
        } else if (e.code === 'KeyS') {
          e.preventDefault();
          void session.save(true);
        } else if (e.code === 'KeyA') {
          e.preventDefault();
          pickEverything();
        } else if (e.code === 'Digit0') {
          e.preventDefault();
          session.stage?.fit();
        }
        return;
      }
      if (e.altKey) return;
      const st = session.stage;
      const builds = s.tool === 'build' || s.build.picked.length > 0 || !!s.build.plot;
      if (e.code === 'BracketLeft') resizeHand(1 / 1.18);
      else if (e.code === 'BracketRight') resizeHand(1.18);
      else if (e.code === 'Escape') {
        if (s.before) s.cancel();
        // (one thing at a time: the line being drawn, then the plan or its ground, then what is picked)
        if (s.line || s.frame || s.measure) s.set({ line: null, frame: null, measure: null });
        else if (s.sketch) sketchGround(false);
        else if (s.trial || s.sites || s.busy) giveUp();
        else if (!toolNow().escape?.()) {
          if (s.pick) s.set({ pick: null, group: null });
          else if (s.inside) leavePlace();
        }
      } else if (e.code === 'Enter') toolNow().finish?.();
      else if (e.code === 'Backspace' && s.line?.length) s.set({ line: s.line.slice(0, -1) });
      else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (!removeBuilt()) removePicked();
      } else if (ARROWS[e.code]) {
        // (a building goes by a metre, with Shift by ten; another thing by a point of the screen, or ten; else the map moves)
        const [x, y] = ARROWS[e.code];
        const m = e.shiftKey ? 10 : 1;
        if (!nudge(x * m, y * m) && !nudgePicked(x * m * s.mpp, y * m * s.mpp)) st?.pan(-x * 80, -y * 80);
      } else if (TURNS[e.code]) {
        const by = (TURNS[e.code][e.shiftKey ? 1 : 0] * Math.PI) / 180;
        if (builds) turnInHand(by);
        else if (!turnPicked(by)) return;
      } else if (s.tool === 'biome' && /^Digit[1-8]$/.test(e.code)) s.setHand({ biome: BIOME_PACK[Number(e.code[5]) - 1].id });
      else if (e.key === '?') s.set({ dialog: 'shortcuts' });
      else if (e.code === 'Backslash') s.set({ panelOpen: !s.panelOpen });
      else if (e.code === 'KeyG') {
        if (s.task === 'realms') s.set({ panelOpen: true });
        else s.setTask('realms');
      }
      else if (e.code === 'Digit0') st?.fit();
      else if (e.code === 'KeyF' && s.doc?.kind === 'planet') session.showPlanet();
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
  const region = useDrawn((s) => s.region);
  const ready = useDrawn((s) => s.packs > 0);
  const planet = useDrawn((s) => s.planet && s.packs > 0);
  const round = useDrawn((s) => s.doc?.kind === 'planet');
  const built = useDrawn((s) => s.tool === 'select' && (s.build.picked.length > 0 || !!s.build.plot));
  const quiet = useDrawn((s) => s.packs > 0 && !s.dialog && !s.busy) && !missing;
  useKeys();
  return (
    <div className={'app drawn' + (pick || region || built ? ' inspecting' : '')}>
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
            {round && (
              <button className="icon-btn" onClick={() => session.showPlanet()} title={`${say('As a planet')} (F)`} aria-label={say('As a planet')}>
                <Globe2 size={16} />
              </button>
            )}
          </div>
          <Notice />
          <SupportCard ready={quiet} />
          <ErrorBoundary label={say('Tools')}>
            <PlaceBar />
          </ErrorBoundary>
          <ErrorBoundary label={say('Properties')}>
            <Inspector />
          </ErrorBoundary>
          {planet && (
            <ErrorBoundary label={say('Planet')}>
              <PlanetView />
            </ErrorBoundary>
          )}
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
