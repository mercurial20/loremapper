import { CloudFog, Copy, Lock, LockOpen, Trash2, Eye, EyeOff, HatGlasses } from 'lucide-react';
import { deleteRefs, duplicateRefs } from '../../../editor/commands';
import { editor } from '../../../editor/Editor';
import { coverWithFog, markThings } from '../../../editor/secrets';
import { THING_KINDS, type Thing, type ThingKind } from '../../../model/secrets';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { useTranslation } from 'react-i18next';

const KEY = { territory: 'territories', path: 'paths', object: 'objects', label: 'labels' } as const;

/**
 * The row of what can be done to the selection: copy, hide, keep from the players, lock, delete.
 * A thing kept secret says so under the row, where it can be covered with fog as well.
 */
export function Actions({ locked, hidden, onLock, onHide }: { locked: boolean; hidden: boolean; onLock: () => void; onHide: () => void }) {
  const { t } = useTranslation();
  const sel = useEditor((s) => s.selection);
  const doc = useDoc((s) => s.doc);
  const things = sel.filter((r): r is Thing => (THING_KINDS as readonly string[]).includes(r.kind));
  const secret = things.length > 0 && things.every((x) => (doc[KEY[x.kind as ThingKind]] as Record<string, { secret?: boolean }>)[x.id]?.secret);
  return (
    <>
      <div className="btn-row">
        <button className="btn" onClick={() => duplicateRefs(sel, 12 / editor.zoom)} title={t('Duplicate (Ctrl+D)')}>
          <Copy size={14} /> {t('Duplicate')}
        </button>
        <button className={'icon-btn' + (hidden ? ' on' : '')} onClick={onHide} title={hidden ? t('Show') : t('Hide')}>
          {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        {things.length > 0 && (
          <button
            className={'icon-btn' + (secret ? ' on' : '')}
            aria-pressed={secret}
            onClick={() => markThings(things, { secret: !secret }, secret ? t('No longer secret') : t('Keep secret'))}
            title={secret ? t('Secret: kept from the players. Click to show it to them again') : t('Keep secret: leave it out of the players’ map')}
          >
            <HatGlasses size={16} />
          </button>
        )}
        <button className={'icon-btn' + (locked ? ' on' : '')} onClick={onLock} title={locked ? t('Unlock') : t('Lock')}>
          {locked ? <Lock size={16} /> : <LockOpen size={16} />}
        </button>
        <button className="icon-btn danger" onClick={() => deleteRefs(sel)} title={t('Delete (Del)')}>
          <Trash2 size={16} />
        </button>
      </div>
      {secret && (
        <div className="secret-note">
          <p>
            <HatGlasses size={14} /> {t('Secret: you see it here, the players’ map leaves it out (Export, Players’ map).')}
          </p>
          <button className="btn" onClick={() => coverWithFog(things)} title={t('Lay fog of war over it, as the Fog brush would: the players’ map shows fog there')}>
            <CloudFog size={14} /> {t('Cover with fog')}
          </button>
        </div>
      )}
    </>
  );
}
