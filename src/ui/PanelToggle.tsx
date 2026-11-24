import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { togglePanel, useEditor } from '../store/editorStore';

/** The button at the map's edge that tucks the right panel away, or brings it back. */
export function PanelToggle() {
  const { t } = useTranslation();
  const hidden = useEditor((s) => s.panelHidden);
  return (
    <button className="panel-toggle" onClick={() => togglePanel()} title={hidden ? t('Show the panel ({key})', { key: '\\' }) : t('Hide the panel for more map ({key})', { key: '\\' })} aria-label={hidden ? t('Show the panel') : t('Hide the panel')} aria-pressed={!hidden}>
      {hidden ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
    </button>
  );
}
