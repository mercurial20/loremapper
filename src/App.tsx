import { useTranslation } from 'react-i18next';
import { STYLE_PRESETS } from './render/styles';
import { useDoc } from './store/docStore';
import { useEditor } from './store/editorStore';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { CompassRose } from './ui/icons';
import { MapKeys, type DraftKeys } from './ui/MapKeys';
import { MapView } from './ui/MapView';
import { MiniGlobe } from './ui/MiniGlobe';
import { OnlineCount } from './ui/OnlineCount';
import { DressNews } from './ui/holiday/Dress';
import { Gift } from './ui/holiday/Gift';
import { Season } from './ui/holiday/Lights';
import { useHoliday } from './store/holiday';
import { WelcomeScreen } from './ui/newMap/WelcomeScreen';
import { AssetPanel } from './ui/panels/assets/AssetPanel';
import { RightPanel } from './ui/RightPanel';
import { useInspecting } from './ui/useInspecting';
import { ScaleBar } from './ui/ScaleBar';
import { StatusBar } from './ui/StatusBar';
import { TaskPanel, TaskRail } from './ui/TaskPanel';
import { TopBar } from './ui/topbar/TopBar';
import { Busy } from './ui/Busy';
import { PanelToggle } from './ui/PanelToggle';
import { EnterOffer } from './ui/EnterOffer';
import { PlaceBar } from './ui/PlaceBar';
import { PlaceView3D } from './ui/PlaceView3D';
import { ProjectionBanner } from './ui/ProjectionBanner';
import { SupportCard } from './ui/support/Support';
import { Toast } from './ui/Toast';
import { WORLD_TOUCH_KEYS } from './ui/touchKeys';
import { useLightWorld } from './ui/useLightEditor';
import { useTouchVisit } from './ui/touchVisit';
import { tools } from './tools/ToolController';
import { ViewerNotice } from './ui/ViewerNotice';
import { Welcome } from './ui/Welcome';
import { Dialogs } from './ui/dialogs/Dialogs';

/** What the keyboard would do with the tool in hand, as buttons on the map of a touch screen. */
function WorldKeys() {
  const tool = useEditor((s) => s.tool);
  const drafting = useEditor((s) => s.drafting);
  const draft: DraftKeys | null = drafting && { finish: tools.draft.finish, shorten: drafting === 'line' ? tools.draft.shorten : undefined, cancel: tools.draft.cancel };
  return <MapKeys keys={WORLD_TOUCH_KEYS[tool]} draft={draft} />;
}

/** The page: the bars, the tools, the map and what lies over it, the panels, the dialog. */
export default function App() {
  const assetPanelOpen = useEditor((s) => s.assetPanelOpen);
  const welcome = useEditor((s) => s.welcome);
  const readOnly = useEditor((s) => s.readOnly);
  // the whole tree re-renders when the language changes, so texts formatted outside React (units, notices) follow too
  const { t } = useTranslation();
  const panelHidden = useEditor((s) => s.panelHidden);
  const taskPanelOpen = useEditor((s) => s.taskPanelOpen);
  // the editor's inspector lies over the map; what sits at the map's right edge makes room for it
  const hasInspector = useInspecting();
  const inspecting = hasInspector && !readOnly && !panelHidden;
  const quiet = useEditor((s) => !s.busy && !s.dialog && !s.welcome);
  const projected = useEditor((s) => s.viewProjection !== null);
  // (one card at a time: on the day a symbol is given away, nobody is asked for support)
  const giftDay = useHoliday((s) => s.gift);
  const place3D = useEditor((s) => s.placeView3D && s.insideArea !== null);
  const style = useDoc((s) => s.doc.view.style);
  const preset = STYLE_PRESETS[style] ?? STYLE_PRESETS.parchment;
  useLightWorld();
  useTouchVisit();
  return (
    <div className={'app' + (readOnly ? ' viewer' : '') + (panelHidden ? ' panel-hidden' : '') + (inspecting ? ' inspecting' : '') + (projected ? ' projected' : '') + (place3D ? ' place-3d' : '') + ((taskPanelOpen || assetPanelOpen) && !readOnly ? ' panel-open' : '')}>
      <ErrorBoundary label={t('Top bar')}>
        <TopBar />
      </ErrorBoundary>
      <div className="workspace">
        {!readOnly && <TaskRail />}
        {!readOnly && taskPanelOpen && (
          <ErrorBoundary label={t('Tools')}>
            <TaskPanel />
          </ErrorBoundary>
        )}
        {assetPanelOpen && !readOnly && (
          <ErrorBoundary label={t('Asset library')}>
            <AssetPanel />
          </ErrorBoundary>
        )}
        <main className="stage" data-style={style}>
          <MapView />
          {place3D && (
            <ErrorBoundary label={t('3D view')}>
              <PlaceView3D />
            </ErrorBoundary>
          )}
          <div className="vignette" style={{ background: preset.vignette }} />
          <div className="map-chrome compass">
            <CompassRose size={70} />
          </div>
          <div className="map-chrome scale">
            <ScaleBar />
          </div>
          {(readOnly || hasInspector) && <PanelToggle />}
          <ProjectionBanner />
          <PlaceBar />
          <EnterOffer />
          <MiniGlobe />
          <Toast />
          {!readOnly && !place3D && <WorldKeys />}
          <OnlineCount />
          <Season />
          {!readOnly && <Gift ready={quiet && !place3D} />}
          {!readOnly && <DressNews ready={quiet && !place3D} />}
          {!readOnly && <SupportCard ready={quiet && !giftDay} />}
          {readOnly ? <ViewerNotice /> : <Welcome />}
          <Busy />
          {!readOnly && (
            <ErrorBoundary label={t('Inspector')}>
              <RightPanel />
            </ErrorBoundary>
          )}
        </main>
        {readOnly && !panelHidden && (
          <ErrorBoundary label={t('Inspector')}>
            <RightPanel />
          </ErrorBoundary>
        )}
      </div>
      <ErrorBoundary label={t('Status bar')}>
        <StatusBar />
      </ErrorBoundary>
      <ErrorBoundary label={t('Dialog')}>
        <Dialogs />
      </ErrorBoundary>
      {welcome && (
        <ErrorBoundary label={t('Welcome')}>
          <WelcomeScreen viewer={readOnly} />
        </ErrorBoundary>
      )}
    </div>
  );
}
