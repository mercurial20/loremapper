import { Check, Delete, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { useHeld } from '../store/held';
import type { TouchKey } from './touchKeys';
import { useDevice } from './useDevice';

/*
 * What a keyboard would do, as buttons on the map, on a device that has none (a touch screen):
 * the keys a tool asks to be held, and the keys of a line being drawn. Both kinds of map show
 * them; each tells what its tool in hand needs and what its line's buttons do.
 */

/** A line being drawn or a distance measured: what Enter, Backspace and Esc do to it. */
export interface DraftKeys {
  /** Absent where a tap ends it (a building carried to its new place). */
  finish?(): void;
  /** Take back the last point; absent where there is no such thing (a distance measured). */
  shorten?(): void;
  cancel(): void;
}

/** The keys held: each a button that stays lit until pressed again. */
function HeldKeys({ keys }: { keys: TouchKey[] }) {
  const { t } = useTranslation();
  const held = useHeld();
  return (
    <div className="held-keys" role="group">
      {keys.map((k) => (
        <button key={k.key} className={'chip' + (held[k.key] ? ' on' : '')} aria-pressed={held[k.key]} onClick={() => (held.toggle(k.key), track('touch', { action: 'held_key' }))}>
          {t(k.name)}
        </button>
      ))}
    </div>
  );
}

function DraftBar({ draft }: { draft: DraftKeys }) {
  const { t } = useTranslation();
  return (
    <div className="draft-bar" role="group" onClick={() => track('touch', { action: 'line_button' })}>
      {draft.finish && (
        <button className="btn primary" onClick={draft.finish}>
          <Check size={16} /> {t('Done')}
        </button>
      )}
      {draft.shorten && (
        <button className="btn" onClick={draft.shorten}>
          <Delete size={16} /> {t('Take back a point')}
        </button>
      )}
      <button className="btn" onClick={draft.cancel} aria-label={t('Cancel')} title={t('Cancel')}>
        <X size={16} /> {!draft.finish && t('Cancel')}
      </button>
    </div>
  );
}

/** The buttons over the map's lower edge: the line's while one is drawn, else the tool's held keys. Nothing on a device with a keyboard. */
export function MapKeys({ keys, draft }: { keys?: TouchKey[]; draft: DraftKeys | null }) {
  const { touch } = useDevice();
  if (!touch || (!draft && !keys?.length)) return null;
  return <div className="map-keys">{draft ? <DraftBar draft={draft} /> : <HeldKeys keys={keys!} />}</div>;
}
