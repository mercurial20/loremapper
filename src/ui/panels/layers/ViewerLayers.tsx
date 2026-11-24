import { Eye, EyeOff } from 'lucide-react';
import { useDoc } from '../../../store/docStore';
import { useTranslation } from 'react-i18next';
import { SYSTEM } from './systemLayers';

/** The viewer can show and hide the map's layers, nothing more. */
export function ViewerLayers() {
  const { t } = useTranslation();
  const doc = useDoc((s) => s.doc);
  const setSystemLayer = useDoc((s) => s.setSystemLayer);
  return (
    <ul className="layer-list">
      {SYSTEM.map((l) => {
        const st = doc.systemLayers[l.id];
        return (
          <li key={l.id} className={'layer-item' + (st.visible ? '' : ' off')}>
            <div className="layer-row">
              <button className="icon-btn small" onClick={() => setSystemLayer(l.id, { visible: !st.visible })} aria-label={st.visible ? t('Hide {name}', { name: t(l.name) }) : t('Show {name}', { name: t(l.name) })}>
                {st.visible ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
              <span className="layer-name">{t(l.name)}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
