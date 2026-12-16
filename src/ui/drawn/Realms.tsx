import { track } from '../../analytics';
import { countSecret } from '../../editor/drawn/counted';
import { Eye } from 'lucide-react';
import { formatArea } from '../../core/units';
import { areaOf, pickAll } from '../../editor/drawn/edit';
import { showPlayers } from '../../editor/drawn/fog';
import { session } from '../../editor/drawn/session';
import { useSay } from '../../i18n/drawn';
import { thingsThat } from '../../model/drawn/seen';
import { boxOf, type Kept } from '../../model/drawn/types';
import { useDrawn, type Pick } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { Hint, Toggle } from '../controls/controls';
import { Part } from './common';
import { useThingName } from './words';

/** The realms of the map: each a border that comes back to where it began. */
export function RealmList() {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const lines = useDrawn((s) => s.doc?.lines);
  const pick = useDrawn((s) => s.pick);
  const realms = Object.values(lines ?? {})
    .filter((l) => l.kind === 'border' && l.closed)
    .map((l) => ({ l, area: areaOf(l.pts) }))
    .sort((a, b) => b.area - a.area);
  const name = useThingName();
  return (
    <Part title={`${say('Realms on the map')} · ${realms.length}`}>
      {realms.length ? (
        <ul className="dm-list">
          {realms.map(({ l, area }) => (
            <li key={l.id}>
              <div>
                <button
                  className={'dm-row' + (pick?.id === l.id ? ' on' : '')}
                  onClick={() => {
                    useDrawn.getState().setTool('select');
                    pickAll([{ kind: 'line', id: l.id }]);
                    session.stage?.fly(boxOf(l.pts));
                  }}
                >
                  <b>
                    <i className="dm-swatch" style={{ background: l.color ?? '#8c2f24' }} /> {name({ kind: 'line', id: l.id })}
                  </b>
                  <small>{formatArea(area / 1e6, units)}</small>
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Hint>{say('Draw a border round a land, back to where it began: what it holds is a realm, with a name and a colour of its own.')}</Hint>
      )}
    </Part>
  );
}

/** What is not shown to everyone: things hidden, to be shown again, and what is kept from the players. */
export function PutAway() {
  const say = useSay();
  const doc = useDrawn((s) => s.doc)!;
  const { apply } = useDrawn.getState();
  const name = useThingName();
  const hidden = thingsThat(doc, (v) => v.hidden);
  const secret = thingsThat(doc, (v) => v.secret);
  const without = (list: Pick[], key: 'hidden' | 'secret', label: string, all = false) => {
    if (key === 'secret') countSecret(doc, list, false);
    else track('set_aside', { action: all ? 'show_all' : 'show' });
    apply(label, (d) => {
      const tables = { stamp: 'stamps', line: 'lines', label: 'labels', place: 'places' } as const;
      const out = { ...d };
      for (const p of list) {
        const t = tables[p.kind];
        const rows = { ...out[t] } as Record<string, Kept>;
        rows[p.id] = { ...rows[p.id], [key]: undefined };
        Object.assign(out, { [t]: rows });
      }
      return out;
    });
  };
  const rows = (list: Pick[], key: 'hidden' | 'secret', label: string) => (
    <ul className="dm-list">
      {list.slice(0, 60).map((p) => (
        <li key={p.id}>
          <div>
            <button
              className="dm-row"
              onClick={() => {
                track('set_aside', { action: 'go' });
                useDrawn.getState().setTool('select');
                pickAll([p]);
              }}
            >
              <b>{name(p)}</b>
            </button>
            <button className="icon-btn small" onClick={() => without([p], key, label)} title={label} aria-label={label}>
              <Eye size={14} />
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      {hidden.length > 0 && (
        <Part
          title={`${say('Hidden')} · ${hidden.length}`}
          action={
            <button className="btn small" onClick={() => without(hidden, 'hidden', say('Show all'), true)}>
              {say('Show all')}
            </button>
          }
        >
          {rows(hidden, 'hidden', say('Show again'))}
        </Part>
      )}
      <Part title={`${say('Secrets')} · ${secret.length}`}>
        <Toggle label={say('As the players see it')} checked={doc.view.players} onChange={showPlayers} hint={say('Without what is secret, and with fog that is not seen through')} />
        {secret.length ? rows(secret, 'secret', say('No longer a secret')) : <Hint>{say('Anything picked can be marked as a secret with the mask button. The players’ view and its picture leave it out.')}</Hint>}
      </Part>
    </>
  );
}
