import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/**
 * The button in a panel's head that folds the panel away. It is there only where the panel lies
 * over the map (a window too narrow for both, see device.css): beside the map a panel is folded
 * by its task's button, and has no need of one of its own.
 */
export function PanelFold({ onFold }: { onFold: () => void }) {
  const { t } = useTranslation();
  return (
    <button className="icon-btn small panel-fold" onClick={onFold} title={t('Fold the panel away')} aria-label={t('Fold the panel away')}>
      <ChevronDown size={16} />
    </button>
  );
}
