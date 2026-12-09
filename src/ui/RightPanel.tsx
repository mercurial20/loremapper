import { X } from 'lucide-react';
import { useDoc } from '../store/docStore';
import { togglePanel, useEditor } from '../store/editorStore';
import { Section } from './controls/controls';
import { clearInspect, useInspectedRegion } from '../editor/geography/inspect';
import { kindLabel } from '../editor/geography/names';
import { LandsList } from './panels/geography/LandsList';
import { RegionInspector } from './panels/geography/RegionInspector';
import { ViewerLayers } from './panels/layers/ViewerLayers';
import { ViewerInfo } from './panels/ViewerInfo';
import { SelectionInspector } from './panels/inspectors/SelectionInspector';
import { BuildingInspector } from './panels/inspectors/BuildingInspector';
import { PickedPlot } from './panels/toolOptions/PlotOptions';
import { LakeControls } from './panels/LakeInspector';
import { selectionTitle } from './panels/selectionTitle';
import { useTranslation } from 'react-i18next';

export function RightPanel() {
  const { t } = useTranslation();
  const sel = useEditor((s) => s.selection);
  const layersOpen = useEditor((s) => s.layersOpen);
  const geoListOpen = useEditor((s) => s.geoListOpen);
  const region = useInspectedRegion();
  const readOnly = useEditor((s) => s.readOnly);
  const set = useEditor((s) => s.set);
  const border = useDoc((s) => sel.length === 1 && sel[0].kind === 'path' && s.doc.paths[sel[0].id]?.kind === 'border');
  const lake = useEditor((s) => s.selectedLake);
  const hidden = useEditor((s) => s.panelHidden);
  // (what stands in a place, picked with Select: buildings, or a plot)
  const houses = useEditor((s) => (s.tool === 'select' ? s.buildingPick.length : 0));
  const plot = useEditor((s) => s.tool === 'select' && !!s.plot);
  const closeRegion = (
    <button className="icon-btn small" onClick={clearInspect} title={t('Close (Esc)')} aria-label={t('Close')}>
      <X size={14} />
    </button>
  );
  // in the viewer the panel only answers a tap, so closing the answer tucks the panel away
  const closeViewer = (
    <button
      className="icon-btn small"
      onClick={() => {
        set({ selection: [] });
        clearInspect();
        togglePanel(false);
      }}
      title={t('Close')}
      aria-label={t('Close')}
    >
      <X size={14} />
    </button>
  );
  if (readOnly)
    return (
      <aside className="right-panel viewer-panel">
        <div className="right-scroll">
          {sel.length > 0 && (
            <Section title={selectionTitle(sel[0]?.kind, sel.length, border)} className="selection-section" actions={closeViewer}>
              <ViewerInfo />
            </Section>
          )}
          {region && sel.length === 0 && (
            <Section title={kindLabel(region.kind)} className="selection-section" actions={closeViewer}>
              <RegionInspector r={region} />
            </Section>
          )}
          <Section title={t('Lands & seas')} open={geoListOpen} onToggle={(v) => set({ geoListOpen: v })}>
            <LandsList />
          </Section>
          <Section title={t('Layers')} open={layersOpen} onToggle={(v) => set({ layersOpen: v })}>
            <ViewerLayers />
          </Section>
        </div>
      </aside>
    );
  // in the editor the panel holds only what is selected; it slides in over the map, which stays
  // where it is, and away again when nothing is selected
  const open = (sel.length > 0 || !!lake || !!region || houses > 0 || plot) && !hidden;
  const letGo = (
    <button className="icon-btn small" onClick={() => set({ buildingPick: [], plot: null })} title={t('Close (Esc)')} aria-label={t('Close')}>
      <X size={14} />
    </button>
  );
  return (
    <aside className={'right-panel inspector' + (open ? ' open' : '')} aria-hidden={!open}>
      {open && (
      <div className="right-scroll">
        {sel.length > 0 && (
          <Section title={selectionTitle(sel[0]?.kind, sel.length, border)} className="selection-section" actions={closeRegion}>
            <SelectionInspector />
          </Section>
        )}
        {houses > 0 && (
          <Section title={houses > 1 ? t('Buildings: {n}', { n: houses }) : t('Building')} className="selection-section" actions={letGo}>
            <BuildingInspector />
          </Section>
        )}
        {plot && (
          <Section title={t('Plot')} className="selection-section" actions={letGo}>
            <PickedPlot where="select" />
          </Section>
        )}
        {lake && sel.length === 0 && (
          <Section title={kindLabel('lake')} className="selection-section" actions={closeRegion}>
            <LakeControls measured={!!region} />
            {region && <RegionInspector r={region} />}
          </Section>
        )}
        {region && !lake && sel.length === 0 && (
          <Section title={kindLabel(region.kind)} className="selection-section" actions={closeRegion}>
            <RegionInspector r={region} />
          </Section>
        )}
      </div>
      )}
    </aside>
  );
}
