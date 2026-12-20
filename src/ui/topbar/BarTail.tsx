import { Ellipsis } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover } from './Popover';

/**
 * The top bar's far end: what is needed now and then (units, language, the community's links, the
 * map's settings). While the bar has room it is in the bar; in a window too narrow for it the same
 * things drop from one button, and in a phone's the bar's middle (`extra`) goes there with them.
 * Which of the two is shown is the stylesheet's doing (device.css), by how far the bar had to be
 * narrowed (useHeaderFit).
 */
export function BarTail({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="tb-tail">{children}</div>
      <div className="tb-more">
        <Popover
          align="right"
          closeOnPick
          button={(open, toggle) => (
            <button className={'icon-btn' + (open ? ' on' : '')} onClick={toggle} title={t('More')} aria-label={t('More')} aria-expanded={open}>
              <Ellipsis size={18} />
            </button>
          )}
        >
          <div className="tb-more-list">
            {extra && <div className="tb-more-row extra">{extra}</div>}
            <div className="tb-more-row">{children}</div>
          </div>
        </Popover>
      </div>
    </>
  );
}
