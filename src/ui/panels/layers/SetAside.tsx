import { track } from '../../../analytics';
import { ChevronDown, ChevronRight, Eye, EyeOff, HatGlasses } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { goToThing, markThings } from '../../../editor/secrets';
import { pathLayerOf } from '../../../model/layers';
import { setAside, type Thing } from '../../../model/secrets';
import type { MapDocument, SystemLayerId } from '../../../model/types';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';

const layerOf = (doc: MapDocument, x: Thing): SystemLayerId => (x.kind === 'territory' ? 'territories' : x.kind === 'object' ? 'objects' : x.kind === 'label' ? 'labels' : pathLayerOf(doc.paths[x.id].kind));

/**
 * What is put aside on the layers listed: the things hidden from the map, which cannot be clicked
 * there (this list is the way back to them), and the things kept from the players. A name takes
 * the thing up and brings the view to it; the button before it shows it again, or ends the secret.
 */
export function SetAside({ only }: { only?: SystemLayerId[] }) {
  const { t } = useTranslation();
  const doc = useDoc((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const [folded, setFolded] = useState<{ hidden: boolean; secret: boolean }>({ hidden: false, secret: false });
  const here = (x: Thing) => !only || only.includes(layerOf(doc, x));
  const aside = setAside(doc);
  const hidden = aside.hidden.filter(here);
  const secret = aside.secret.filter(here);
  if (!hidden.length && !secret.length) return null;

  const name = (x: Thing): [string, string] => {
    if (x.kind === 'territory') return [doc.territories[x.id].name, t('Territory')];
    if (x.kind === 'object') return [doc.objects[x.id].name, t('Map symbol')];
    if (x.kind === 'label') return [doc.labels[x.id].text, t('Label')];
    const p = doc.paths[x.id];
    return [p.name, p.kind === 'river' ? t('River') : p.kind === 'road' ? t('Road') : t('Border')];
  };
  const rows = (list: Thing[], which: 'hidden' | 'secret') =>
    list.map((x) => {
      const [own, kind] = name(x);
      const picked = selection.some((r) => r.kind === x.kind && r.id === x.id);
      return (
        <li key={x.kind + x.id} className={'layer-item aside' + (picked ? ' active' : '')}>
          <div className="layer-row">
            {which === 'hidden' ? (
              <button className="icon-btn small on" onClick={() => (track('set_aside', { action: 'show' }), markThings([x], { hidden: false }, t('Show')))} title={t('Show on the map again')}>
                <EyeOff size={13} />
              </button>
            ) : (
              <button className="icon-btn small on" onClick={() => markThings([x], { secret: false }, t('No longer secret'))} title={t('No longer secret: the players’ map shows it')}>
                <HatGlasses size={13} />
              </button>
            )}
            <button className="layer-name" onClick={() => (track('set_aside', { action: 'go' }), goToThing(x))} title={t('Select it and go to it')}>
              {own || kind}
              {own && <em>{kind}</em>}
            </button>
          </div>
        </li>
      );
    });
  const head = (which: 'hidden' | 'secret', title: string, n: number, all: React.ReactNode) => (
    <div className="aside-head">
      <button className="aside-fold" onClick={() => setFolded({ ...folded, [which]: !folded[which] })} aria-expanded={!folded[which]}>
        {folded[which] ? <ChevronRight size={13} /> : <ChevronDown size={13} />} {title} <em>{n}</em>
      </button>
      {all}
    </div>
  );
  return (
    <div className="set-aside">
      {hidden.length > 0 && (
        <section>
          {head(
            'hidden',
            t('Hidden'),
            hidden.length,
            <button className="btn small" onClick={() => (track('set_aside', { action: 'show_all' }), markThings(hidden, { hidden: false }, t('Show all')))} title={t('Show every hidden thing on the map again')}>
              <Eye size={13} /> {t('Show all')}
            </button>,
          )}
          {!folded.hidden && <ul className="layer-list aside-list">{rows(hidden, 'hidden')}</ul>}
        </section>
      )}
      {secret.length > 0 && (
        <section>
          {head('secret', t('Secret'), secret.length, null)}
          {!folded.secret && (
            <>
              <ul className="layer-list aside-list">{rows(secret, 'secret')}</ul>
              <small className="aside-note">{t('Kept from the players: left out of the players’ map in Export.')}</small>
            </>
          )}
        </section>
      )}
    </div>
  );
}
