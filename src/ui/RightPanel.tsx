import { X } from 'lucide-react';
import { useDoc } from '../store/docStore';
import { togglePanel, useEditor } from '../store/editorStore';
import { Section } from './controls/controls';
import { clearInspect, kindLabel, useInspectedRegion } from '../editor/geography';
import { LandsList, RegionInspector } from './panels/GeographyPanel';
import { ViewerLayers } from './panels/layers/ViewerLayers';
import { ViewerInfo } from './panels/ViewerInfo';
import { SelectionInspector } from './panels/inspectors/SelectionInspector';
import { LakeControls } from './panels/LakeInspector';
import { selectionTitle } from './panels/selectionTitle';
import { useTranslation } from 'react-i18next';

/** The editor's panel on the right has something to show: a selection, a lake, a land or sea. */
export function useInspecting(): boolean {
  const sel = useEditor((s) => s.selection.length > 0);
  const lake = useEditor((s) => !!s.selectedLake);
  const region = useInspectedRegion();
  return sel || lake || !!region;
}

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
  const open = (sel.length > 0 || !!lake || !!region) && !hidden;
  return (
    <aside className={'right-panel inspector' + (open ? ' open' : '')} aria-hidden={!open}>
      {open && (
      <div className="right-scroll">
        {sel.length > 0 && (
          <Section title={selectionTitle(sel[0]?.kind, sel.length, border)} className="selection-section" actions={closeRegion}>
            <SelectionInspector />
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
