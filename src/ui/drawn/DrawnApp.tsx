import { ChevronDown, CloudFog, Download, Eye, EyeOff, Globe, Globe2, Keyboard, MessageSquarePlus, Sparkles, Maximize, Minus, Plus, Redo2, SlidersHorizontal, Undo2, WandSparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength, KM_PER_MI } from '../../core/units';
import { duplicateBuilt, nudge, removeBuilt, turnInHand } from '../../editor/drawn/build';
import { duplicatePicked, nudgePicked, pickEverything, turnPicked } from '../../editor/drawn/edit';
import { showPlayers } from '../../editor/drawn/fog';
import { session } from '../../editor/drawn/session';
import { giveUp, leavePlace, sketchGround } from '../../editor/drawn/settle';
import { useSay } from '../../i18n/drawn';
import { BIOME_PACK } from '../../model/drawn/biomes';
import { useDrawn, type DrawnTool } from '../../store/drawn';
import { togglePanel, useEditor } from '../../store/editorStore';
import { APP_VERSION } from '../../version';
import { ANNOUNCEMENT, ANNOUNCEMENT_KEY, NEWS_KEY, NEWS_SINCE } from '../../announcement';
import { track } from '../../analytics';
import { getSetting, setSetting } from '../../persistence/db';
import { resizeHand, toolNow } from '../../tools/drawn/tools';
import '../../styles/drawn.css';
import { ErrorBoundary } from '../ErrorBoundary';
import { COMMUNITY_LINKS } from '../../community';
import { GitHubMark, RedditMark } from '../icons';
import { BrandMark, LightsButton, Season } from '../holiday/Lights';
import { LanguageSwitch } from '../LanguageSwitch';
import { SupportButton, SupportCard } from '../support/Support';
import { BarTail } from '../topbar/BarTail';
import { Popover } from '../topbar/Popover';
import { useHeaderFit } from '../topbar/useHeaderFit';
import { UnitsSwitch } from '../UnitsSwitch';
import { deletePicked } from './askDelete';
import { Canvas } from './Canvas';
import { DrawnDialogs } from './Dialogs';
import { Inspector, useInspecting } from './Inspector';
import { MapKeys, type DraftKeys } from '../MapKeys';
import { DRAWN_TOUCH_KEYS } from '../touchKeys';
import { useLightDrawn } from '../useLightEditor';
import { useTouchVisit } from '../touchVisit';
import { PanelToggle } from '../PanelToggle';
import { Panel, Rail } from './Panel';
import { PlaceBar } from './PlaceBar';
import { PlanetView } from './PlanetView';
import { StatusBar } from './StatusBar';
import { OFFERED_TOOLS } from './toolDefs';
import { ViewMenu } from './ViewMenu';

/** The page of a drawn map: the same bars and panels as a world's map has, with what a drawing needs in them. */

/** What a step back or forward is about. */
const said = (what: string, steps: { label: string }[]) => (steps[steps.length - 1]?.label ? `${what}: ${steps[steps.length - 1].label}` : what);

function TopBar() {
  const say = useSay();
  const { t } = useTranslation();
  const header = useHeaderFit();
  const doc = useDrawn((s) => s.doc);
  const past = useDrawn((s) => s.past);
  const future = useDrawn((s) => s.future);
  const saved = useDrawn((s) => s.saved);
  const { set, undo, redo, apply } = useDrawn.getState();
  const players = !!doc?.view.players;
  const newsUnseen = useEditor((s) => s.newsUnseen);
  // (what the bar's middle holds is also offered from the More button, in a window too narrow for the bar: see BarTail)
  const generate = (
    <button className="btn" onClick={() => set({ dialog: 'generate' })} disabled={!doc} title={say('Generate the map anew')}>
      <WandSparkles size={16} /> <span>{say('Generation')}</span>
    </button>
  );
  const fog = (
    <button className={'chip' + (players ? '' : ' on')} onClick={() => showPlayers(!players)} disabled={!doc} title={say('Show content hidden by fog (editor only)')}>
      {players ? <EyeOff size={14} /> : <Eye size={14} />} <CloudFog size={14} /> <span>{players ? say('Player view') : say('See through fog')}</span>
    </button>
  );
  const exportMap = (
    <button className="btn primary" onClick={() => set({ dialog: 'export' })}>
      <Download size={16} /> <span>{say('Export')}</span>
    </button>
  );
  return (
    <header className="topbar" ref={header}>
      <div className="brand">
        <BrandMark />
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
          <span>{say('Maps')}</span> <ChevronDown size={14} />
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
      <div className="tb-group">
        <Popover
          button={(on, toggle) => (
            <button className={'btn' + (on ? ' on' : '')} onClick={toggle} disabled={!doc} title={t('View')}>
              <SlidersHorizontal size={16} /> <span>{t('View')}</span> <ChevronDown size={14} />
            </button>
          )}
        >
          <ViewMenu />
        </Popover>
      </div>
      <div className="tb-mid">
        {generate}
        {fog}
      </div>
      <div className="spacer" />
      <span className="dm-saved">{saved ? say('Saved') : say('Saving…')}</span>
      <BarTail
        extra={
          <>
            {generate}
            {fog}
            {exportMap}
          </>
        }
      >
        <UnitsSwitch />
        <LanguageSwitch />
        <nav className="community-links" aria-label={t('Community')}>
          <a href={COMMUNITY_LINKS.github.href} target="_blank" rel="noopener noreferrer" title={t(COMMUNITY_LINKS.github.title)}>
            <GitHubMark /> <span>{COMMUNITY_LINKS.github.label}</span>
          </a>
          <a className="reddit" href={COMMUNITY_LINKS.reddit.href} target="_blank" rel="noopener noreferrer" title={t(COMMUNITY_LINKS.reddit.title)}>
            <RedditMark /> <span>{COMMUNITY_LINKS.reddit.label}</span>
          </a>
          <a href={COMMUNITY_LINKS.feedback.href} target="_blank" rel="noopener noreferrer" title={t(COMMUNITY_LINKS.feedback.title)} aria-label={t(COMMUNITY_LINKS.feedback.title)}>
            <MessageSquarePlus size={16} />
          </a>
        </nav>
        <SupportButton />
        <LightsButton />
        <div className="tb-tools">
          <button className="icon-btn" onClick={() => set({ dialog: 'settings' })} disabled={!doc} title={t('Map settings')} aria-label={t('Map settings')}>
            <Globe size={18} />
          </button>
          <button className="icon-btn" onClick={() => set({ dialog: 'shortcuts' })} title={t('Keyboard shortcuts (?)')} aria-label={t('Keyboard shortcuts (?)')}>
            <Keyboard size={18} />
          </button>
          <button className={'icon-btn' + (newsUnseen ? ' has-news' : '')} onClick={() => set({ dialog: 'whatsNew' })} title={newsUnseen ? t("What's new: there is news you have not seen") : t("What's new")} aria-label={t("What's new")}>
            <Sparkles size={18} />
          </button>
        </div>
      </BarTail>
      <div className="tb-mid">{exportMap}</div>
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

/** What the keyboard would do with the tool in hand, as buttons on the map of a touch screen. */
function DrawnKeys() {
  const tool = useDrawn((s) => s.tool);
  const line = useDrawn((s) => (s.line?.length ?? 0) > 0);
  const measuring = useDrawn((s) => (s.measure?.length ?? 0) > 0 && !s.measureDone);
  const set = useDrawn.getState().set;
  const draft: DraftKeys | null = line
    ? { finish: () => toolNow().finish?.(), shorten: () => set({ line: useDrawn.getState().line?.slice(0, -1) ?? null }), cancel: () => set({ line: null, frame: null }) }
    : measuring
      ? { finish: () => toolNow().finish?.(), cancel: () => set({ measure: null }) }
      : null;
  return <MapKeys keys={DRAWN_TOUCH_KEYS[tool]} draft={draft} />;
}

const BY_KEY = Object.fromEntries(OFFERED_TOOLS.map((d) => [`Key${d.key}`, d.id])) as Record<string, DrawnTool>;

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** The keys that turn what is picked or in hand, and by how many degrees; with Shift. The same as a world's map has. */
const TURNS: Record<string, [number, number]> = { Comma: [-15, -5], Period: [15, 5], KeyR: [90, -90] };

const turnBy = (e: KeyboardEvent) => (TURNS[e.code][e.shiftKey ? 1 : 0] * Math.PI) / 180;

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
        } else if (e.code === 'KeyA' && s.tool === 'select') {
          // (as on a world's map, with Select in hand)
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
      // (as on a world's map: while a line is drawn, Delete too takes back its last point)
      else if ((e.code === 'Backspace' || e.code === 'Delete') && s.line?.length) s.set({ line: s.line.slice(0, -1) });
      else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (!removeBuilt()) deletePicked();
      } else if (ARROWS[e.code]) {
        // (a building goes by a metre, with Shift by ten; another thing by a point of the screen, or ten; else the map moves)
        const [x, y] = ARROWS[e.code];
        const m = e.shiftKey ? 10 : 1;
        if (!nudge(x * m, y * m) && !nudgePicked(x * m * s.mpp, y * m * s.mpp)) st?.pan(-x * 80, -y * 80);
      } else if (TURNS[e.code] && (builds ? (turnInHand(turnBy(e)), true) : turnPicked(turnBy(e)))) {
        // (R turned what is picked or in hand; with nothing to turn it takes up its tool, as on a world's map)
      } else if (s.tool === 'biome' && /^Digit[1-8]$/.test(e.code)) s.setHand({ biome: BIOME_PACK[Number(e.code[5]) - 1].id });
      else if (e.key === '?' || (e.code === 'Slash' && e.shiftKey)) s.set({ dialog: 'shortcuts' });
      // (as on a world's map: the right panel is tucked away, or brought back)
      else if (e.code === 'Backslash') togglePanel();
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

/**
 * What is new since the user was last here, as a world's map tells it (editor/Editor.ts): a release
 * worth announcing opens its news once, a smaller one puts a dot on the top bar's button.
 */
function useNews() {
  useEffect(() => {
    void (async () => {
      const seen = await getSetting<string | null>(ANNOUNCEMENT_KEY, null);
      // (a first visit, straight to a drawn map: everything is new, there is nothing to announce)
      if (seen === null) {
        void setSetting(ANNOUNCEMENT_KEY, ANNOUNCEMENT);
        void setSetting(NEWS_KEY, NEWS_SINCE);
      } else if (seen !== ANNOUNCEMENT && !useDrawn.getState().dialog) {
        useDrawn.getState().set({ dialog: 'whatsNew' });
        track('whats_new', { action: 'shown' });
      } else if ((await getSetting<string | null>(NEWS_KEY, null)) !== NEWS_SINCE) useEditor.getState().set({ newsUnseen: true });
    })();
  }, []);
}

export default function DrawnApp({ id }: { id: string }) {
  const say = useSay();
  const [missing, setMissing] = useState(false);
  const open = useDrawn((s) => s.panelOpen);
  const inspecting = useInspecting();
  const tucked = useEditor((s) => s.panelHidden);
  const ready = useDrawn((s) => s.packs > 0);
  const planet = useDrawn((s) => s.planet && s.packs > 0);
  const round = useDrawn((s) => s.doc?.kind === 'planet');
  const quiet = useDrawn((s) => s.packs > 0 && !s.dialog && !s.busy) && !missing;
  useKeys();
  useNews();
  useLightDrawn();
  useTouchVisit();
  return (
    <div className={'app drawn' + (inspecting && !tucked ? ' inspecting' : '') + (open && ready ? ' panel-open' : '')}>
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
          {!planet && <DrawnKeys />}
          <Season />
          <SupportCard ready={quiet} />
          <ErrorBoundary label={say('Tools')}>
            <PlaceBar />
          </ErrorBoundary>
          {inspecting && <PanelToggle />}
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
