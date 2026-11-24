import { Copy, Trash2 } from 'lucide-react';
import { combineRealm, deleteRefs, duplicateRefs, separatePieces } from '../../../editor/commands';
import { editor } from '../../../editor/Editor';
import { type Territory, type Vec2 } from '../../../model/types';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Hint } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { LabelInspector } from './LabelInspector';
import { MultiObjectInspector, ObjectInspector } from './ObjectInspector';
import { PathInspector } from './PathInspector';
import { PeakInspector } from './PeakInspector';
import { TerritoryInspector } from './TerritoryInspector';

/** Area inside an outline, in cells (to tell the larger of two). */
function outlineArea(pts: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return Math.abs(a) / 2;
}

export function SelectionInspector() {
  const { t } = useTranslation();
  const sel = useEditor((s) => s.selection);
  const doc = useDoc((s) => s.doc);
  if (!sel.length) return null;
  if (sel.length > 1) {
    const objIds = sel.filter((r) => r.kind === 'object').map((r) => r.id);
    if (objIds.length === sel.length) return <MultiObjectInspector ids={objIds} />;
    // territories alone: they can be the pieces of one realm
    const terrs = sel.every((r) => r.kind === 'territory') ? sel.map((r) => doc.territories[r.id]).filter((x): x is Territory => !!x) : [];
    const oneRealm = terrs.length > 1 && !!terrs[0].realm && terrs.every((x) => x.realm === terrs[0].realm);
    return (
      <>
        <Hint>{t('Items selected: {n}. Drag to move them together.', { n: sel.length })}</Hint>
        {terrs.length > 1 && (
          <div className="btn-row">
            {!oneRealm && (
              <button
                className="btn"
                title={t('The pieces take the name, colours and border of the largest one')}
                onClick={() => combineRealm(terrs.map((x) => x.id), terrs.reduce((a, b) => (outlineArea(b.points) > outlineArea(a.points) ? b : a)).id)}
              >
                {t('Combine into one realm')}
              </button>
            )}
            {terrs.some((x) => x.realm) && (
              <button className="btn" onClick={() => separatePieces(terrs.map((x) => x.id))}>
                {t('Separate from realm')}
              </button>
            )}
          </div>
        )}
        <div className="btn-row">
          <button className="btn" onClick={() => duplicateRefs(sel, 12 / editor.zoom)}>
            <Copy size={14} /> {t('Duplicate')}
          </button>
          <button className="btn danger" onClick={() => deleteRefs(sel)}>
            <Trash2 size={14} /> {t('Delete')}
          </button>
        </div>
      </>
    );
  }
  const r = sel[0];
  if (r.kind === 'object' && doc.objects[r.id]) return <ObjectInspector o={doc.objects[r.id]} />;
  if (r.kind === 'path' && doc.paths[r.id]) return <PathInspector p={doc.paths[r.id]} />;
  if (r.kind === 'territory' && doc.territories[r.id]) return <TerritoryInspector t={doc.territories[r.id]} />;
  if (r.kind === 'label' && doc.labels[r.id]) return <LabelInspector l={doc.labels[r.id]} />;
  if (r.kind === 'peak') return <PeakInspector id={r.id} />;
  return null;
}
