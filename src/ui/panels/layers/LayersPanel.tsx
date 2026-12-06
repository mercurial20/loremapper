import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, LockOpen, Plus, Trash2 } from 'lucide-react';
import { Fragment, useState } from 'react';
import { addObjectLayer, deleteObjectLayer, moveObjectLayer, updateObjectLayer } from '../../../editor/commands';
import type { SystemLayerId } from '../../../model/types';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { useTranslation } from 'react-i18next';
import { ReferenceItem } from './ReferenceItem';
import { SetAside } from './SetAside';
import { SYSTEM } from './systemLayers';

/**
 * The map's layers: all of them, or (`only`) a task's own, with the tracing picture where
 * `reference` asks for it (above the biomes, or last when they are not listed).
 */
export function LayersPanel({ only, reference = !only }: { only?: SystemLayerId[]; reference?: boolean } = {}) {
  const { t } = useTranslation();
  const listed = only ? SYSTEM.filter((l) => only.includes(l.id)) : SYSTEM;
  const refAbove = reference && listed.some((l) => l.id === 'biomes');
  const doc = useDoc((s) => s.doc);
  const setSystemLayer = useDoc((s) => s.setSystemLayer);
  const active = useEditor((s) => s.activeObjectLayer);
  const set = useEditor((s) => s.set);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const counts: Record<string, number> = {};
  for (const o of Object.values(doc.objects)) counts[o.layerId] = (counts[o.layerId] ?? 0) + 1;

  return (
    <div className="layers">
      <ul className="layer-list">
        {listed.map((l) => {
          const st = doc.systemLayers[l.id];
          return (
            <Fragment key={l.id}>
            {/* the tracing picture is drawn just above the terrain and its biomes */}
            {l.id === 'biomes' && refAbove && <ReferenceItem />}
            <li className={'layer-item' + (st.visible ? '' : ' off')}>
              <div className="layer-row">
                <button className="icon-btn small" onClick={() => setSystemLayer(l.id, { visible: !st.visible })} title={st.visible ? t('Hide layer') : t('Show layer')}>
                  {st.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <button className="layer-name" onClick={() => setExpanded(expanded === l.id ? null : l.id)} title={t(l.note)}>
                  {t(l.name)}
                  {l.id === 'objects' && <em>{Object.keys(doc.objects).length}</em>}
                </button>
                {l.lockable && (
                  <button className={'icon-btn small' + (st.locked ? ' on' : '')} onClick={() => setSystemLayer(l.id, { locked: !st.locked })} title={st.locked ? t('Unlock editing') : t('Lock against edits')}>
                    {st.locked ? <Lock size={13} /> : <LockOpen size={13} />}
                  </button>
                )}
              </div>
              {expanded === l.id && (
                <div className="layer-detail">
                  <label>
                    {t('Opacity')}
                    <input type="range" min={0} max={1} step={0.01} value={st.opacity} onChange={(e) => setSystemLayer(l.id, { opacity: parseFloat(e.target.value) })} />
                    <output>{Math.round(st.opacity * 100)}%</output>
                  </label>
                  <small>{t(l.note)}</small>
                </div>
              )}
              {l.id === 'objects' && (
                <ul className="sub-layers">
                  {doc.objectLayers
                    .map((ol, i) => ({ ol, i }))
                    .reverse()
                    .map(({ ol, i }) => (
                      <li key={ol.id} className={'layer-item sub' + (ol.visible ? '' : ' off') + (active === ol.id ? ' active' : '')}>
                        <div className="layer-row">
                          <button className="icon-btn small" onClick={() => updateObjectLayer(ol.id, { visible: !ol.visible })} title={ol.visible ? t('Hide') : t('Show')}>
                            {ol.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                          </button>
                          {renaming === ol.id ? (
                            <input
                              className="layer-rename"
                              autoFocus
                              defaultValue={ol.name}
                              onBlur={(e) => {
                                if (e.target.value.trim()) updateObjectLayer(ol.id, { name: e.target.value.trim() });
                                setRenaming(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                if (e.key === 'Escape') setRenaming(null);
                              }}
                            />
                          ) : (
                            <button
                              className="layer-name"
                              onClick={() => set({ activeObjectLayer: ol.id })}
                              onDoubleClick={() => setRenaming(ol.id)}
                              title={t('Click: place new objects here · Double-click: rename')}
                            >
                              {t(ol.name)}
                              <em>{counts[ol.id] ?? 0}</em>
                            </button>
                          )}
                          <button className="icon-btn small" disabled={i === doc.objectLayers.length - 1} onClick={() => moveObjectLayer(ol.id, 1)} title={t('Move up')}>
                            <ChevronUp size={13} />
                          </button>
                          <button className="icon-btn small" disabled={i === 0} onClick={() => moveObjectLayer(ol.id, -1)} title={t('Move down')}>
                            <ChevronDown size={13} />
                          </button>
                          <button className={'icon-btn small' + (ol.locked ? ' on' : '')} onClick={() => updateObjectLayer(ol.id, { locked: !ol.locked })} title={ol.locked ? t('Unlock') : t('Lock')}>
                            {ol.locked ? <Lock size={13} /> : <LockOpen size={13} />}
                          </button>
                          <button
                            className="icon-btn small danger"
                            disabled={doc.objectLayers.length <= 1}
                            onClick={() => {
                              if (confirm(t('Delete layer “{name}”? Its {n} objects move to another layer.', { name: t(ol.name), n: counts[ol.id] ?? 0 }))) deleteObjectLayer(ol.id);
                            }}
                            title={t('Delete layer')}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        {active === ol.id && (
                          <div className="layer-detail">
                            <label>
                              {t('Opacity')}
                              <input type="range" min={0} max={1} step={0.01} value={ol.opacity} onChange={(e) => updateObjectLayer(ol.id, { opacity: parseFloat(e.target.value) }, 'layer-op-' + ol.id)} />
                              <output>{Math.round(ol.opacity * 100)}%</output>
                            </label>
                          </div>
                        )}
                      </li>
                    ))}
                  <li>
                    <button className="btn small add-layer" onClick={() => addObjectLayer(`Layer ${doc.objectLayers.length + 1}`)}>
                      <Plus size={13} /> {t('New object layer')}
                    </button>
                  </li>
                </ul>
              )}
            </li>
            </Fragment>
          );
        })}
        {reference && !refAbove && <ReferenceItem />}
      </ul>
      <SetAside only={only} />
    </div>
  );
}
