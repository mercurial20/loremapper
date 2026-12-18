import { Eye, EyeOff, Lock, LockOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { N_ } from '../../i18n/mark';
import { W_ } from '../../i18n/drawn';
import { isLocked, LAYERS, LOCKABLE, SHOWN_BY, withLock } from '../../model/drawn/layers';
import type { DrawnLayer } from '../../model/drawn/types';
import { useDrawn, type DrawnTask } from '../../store/drawn';
import { type Word, useWord } from './toolDefs';

/*
 * A drawn map's layers, as a world's map lists them at the foot of each task
 * (ui/panels/layers/LayersPanel.tsx): an eye to show or hide each, a lock on those a brush or a
 * pen draws on. They bear the world's names; what only a drawn map has bears its own.
 */

const NAMES: Record<DrawnLayer, { name: Word; note: Word }> = {
  fog: { name: { map: N_('Fog of war') }, note: { map: N_('Paintable mask; never deletes what is beneath') } },
  labels: { name: { map: N_('Labels') }, note: { map: N_('Map text') } },
  drawings: { name: { map: N_('Objects') }, note: W_('Drawings: mountains, trees, ruins, ships and pictures of your own') },
  places: { name: W_('Places'), note: W_('Settlements with their streets and houses') },
  roads: { name: { map: N_('Roads') }, note: W_('Roads and routes') },
  rivers: { name: { map: N_('Rivers') }, note: W_('Rivers drawn as lines') },
  borders: { name: { map: N_('Territories') }, note: { map: N_('Realms and their borders') } },
  trees: { name: W_('What grows in biomes'), note: W_('Trees, grass and stones the biomes are sown with') },
  biomes: { name: { map: N_('Biomes') }, note: { map: N_('Painted forests, deserts…') } },
  ground: { name: W_('Land and water'), note: W_('The land, the seas and the lakes painted with the brush') },
};

/** Each task's own layers, as a world's map has them (Display lists all of them). */
export const TASK_LAYERS: Record<DrawnTask, DrawnLayer[] | null> = {
  world: ['ground'],
  relief: ['ground', 'drawings'],
  water: ['rivers', 'ground'],
  climate: ['trees', 'biomes'],
  realms: ['borders', 'roads', 'drawings'],
  places: ['places', 'roads', 'drawings'],
  names: ['labels'],
  show: null,
};

export function Layers({ only }: { only?: DrawnLayer[] }) {
  const { t } = useTranslation();
  const word = useWord();
  const doc = useDrawn((s) => s.doc);
  if (!doc) return null;
  const { apply } = useDrawn.getState();
  const listed = only ? LAYERS.filter((l) => only.includes(l)) : LAYERS;
  return (
    <div className="layers">
      <ul className="layer-list">
        {listed.map((l) => {
          const by = SHOWN_BY[l];
          const shown = by ? doc.view[by] : true;
          const locked = isLocked(doc, l);
          return (
            <li key={l} className={'layer-item' + (shown ? '' : ' off')}>
              <div className="layer-row">
                {by ? (
                  <button className="icon-btn small" onClick={() => apply(t('Layers'), (d) => ({ ...d, view: { ...d.view, [by]: !shown } }))} title={shown ? t('Hide layer') : t('Show layer')}>
                    {shown ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                ) : (
                  // (the ground is the map itself: it is always shown)
                  <span className="icon-btn small" aria-hidden />
                )}
                <span className="layer-name" title={word(NAMES[l].note)}>
                  {word(NAMES[l].name)}
                </span>
                {LOCKABLE.includes(l) && (
                  <button className={'icon-btn small' + (locked ? ' on' : '')} onClick={() => apply(locked ? t('Unlock editing') : t('Lock against edits'), (d) => withLock(d, l, !locked))} title={locked ? t('Unlock editing') : t('Lock against edits')}>
                    {locked ? <Lock size={13} /> : <LockOpen size={13} />}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
