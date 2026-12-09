import { Copy, RefreshCw, Replace, Stamp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../../analytics';
import { groundOf, nameSettlement } from '../../../editor/buildings';
import { duplicatePicked, patchPicked, pickedBuildings, removePicked, type Picked } from '../../../editor/buildingPick';
import { rebuildSettlement, removeSettlement, wholeOf } from '../../../editor/settlements';
import { kindOf, shapeOf, type BuildingShape } from '../../../model/buildings';
import { namesOf } from '../../../model/settlements';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Hint } from '../../controls/controls';
import { BuildingPack } from '../toolOptions/BuildingPack';
import { BuildingShapeFolds } from '../toolOptions/BuildingShapeFolds';

/** The buildings picked (with the Building tool or Select), followed as the document changes: all of them, and the first, whose shape is shown. */
export function usePicked(): { all: Picked[]; mine: Picked | null; many: boolean } {
  useEditor((s) => s.buildingPick);
  useDoc((s) => s.doc.areas);
  const all = useEditor.getState().buildingPick.length ? pickedBuildings() : [];
  return { all, mine: all[0] ?? null, many: all.length > 1 };
}

/** A kind of the pack given to the buildings picked: its own size, storeys, roof and figure; the turn and the tone stay. */
export function retypePicked(cur: BuildingShape, id: string) {
  const k = kindOf(id);
  if (k) patchPicked({ ...k.shape, figure: k.shape.figure, rot: cur.rot, tone: cur.tone, kind: id === 'house' ? undefined : id }, 'kind');
}

/**
 * The head of the buildings picked, in the Building tool's options or in Select's panel: what is
 * done with them (one like it taken in hand, made another kind, copied beside, taken away), the
 * settlement one is of as a whole, and the settlement's name where it is its chief building.
 * `where`: in which; `retype`, `onRetype`: whether their kind is being changed, by the pack shown
 * below. With Select, one like it is taken in hand with the Building tool.
 */
export function PickedHead({ where, retype, onRetype }: { where: 'tool' | 'select'; retype: boolean; onRetype: (on: boolean) => void }) {
  const { t } = useTranslation();
  const { all, mine, many } = usePicked();
  const set = useEditor((s) => s.set);
  if (!mine) return null;
  const whole = !many ? wholeOf(mine.area, mine.b.id) : null;
  const ownName = namesOf(useDoc.getState().doc.areas[mine.area])[mine.b.id];
  const more = () => {
    set({ buildingShape: shapeOf(mine.b), buildingPick: [], buildingInHand: true, buildingMode: 'buildings' });
    if (where === 'select') useEditor.getState().setTool('building');
  };
  return (
    <>
      <Hint>
        {many
          ? t('{n} buildings picked: what you set here changes them all. Drag one to move them, the arrow keys move them by a metre. A click on open ground or Esc lets go of them.', { n: all.length })
          : where === 'tool'
            ? t('The picked building: what you set here changes it alone. Drag it to move it. A click on open ground or Esc lets go of it; a building chosen below is taken in hand to place.')
            : t('The picked building: what you set here changes it alone. Drag it to move it; Delete removes it. A click on it again, on open ground, or Esc lets go of it.')}
      </Hint>
      <div className="btn-row">
        {!many && (
          <button type="button" className="btn small" title={where === 'tool' ? t('Take one like it in hand, and place as many as you like') : t('Take one like it in hand with the Building tool, and place as many as you like')} onClick={more}>
            <Stamp size={13} /> {t('Place more like it')}
          </button>
        )}
        <button type="button" className={retype ? 'btn small primary' : 'btn small'} aria-pressed={retype} title={t('Make it another kind: choose the kind in the pack below')} onClick={() => onRetype(!retype)}>
          <Replace size={13} /> {t('Change its kind')}
        </button>
        <button type="button" className="btn small" title={t('A copy beside what is picked, picked in its stead: drag it to where it is wanted (Ctrl/Cmd + D)')} onClick={() => !duplicatePicked() && useEditor.getState().notify(t('No room beside them for a copy: move them, or clear the ground on one side.'), 'error')}>
          <Copy size={13} /> {t('Copy beside')}
        </button>
        <button type="button" className="btn small danger" onClick={() => removePicked()}>
          <Trash2 size={13} /> {many ? t('Remove {n} buildings', { n: all.length }) : t('Remove the building')}
        </button>
      </div>
      {/* (the settlement the building is of, as a whole: taken away or made anew at a stroke) */}
      {whole && whole.buildings.length >= 3 && (
        <div className="field settlement-whole">
          <span>{t('Its settlement: {n} buildings', { n: whole.buildings.length })}</span>
          <div className="row">
            <button type="button" className="btn small" onClick={() => (track('settlement_changed', { action: 'rebuild' }), void rebuildSettlement(whole))} title={t('The settlement is taken away and another is planned where it stood: its plan is shown, to build or to give up (undo brings the old one back)')}>
              <RefreshCw size={13} /> {t('Build anew')}
            </button>
            <button type="button" className="btn small danger" onClick={() => confirm(t('Remove this settlement: its {n} buildings, their plots, its fields and its streets? One step of undo brings it back.', { n: whole.buildings.length })) && (track('settlement_changed', { action: 'remove' }), removeSettlement(whole))} title={t('Take the whole settlement away')}>
              <Trash2 size={13} /> {t('Remove settlement')}
            </button>
          </div>
        </div>
      )}
      {/* (a settlement named by this building, its chief one: the name its mark on the map bears) */}
      {!many && ownName !== undefined && (
        <label className="field">
          <span>{t('Settlement name')}</span>
          <input type="text" value={ownName} onChange={(e) => nameSettlement(mine.area, mine.b.id, e.target.value)} />
        </label>
      )}
      {retype && <Hint>{t('Choose its new kind below.')}</Hint>}
    </>
  );
}

/**
 * The buildings Select has picked, in its panel: what is done with them, the pack when their kind
 * is being changed, and their shape, changed as it is set (with several picked, the first one's
 * shown and what is set set for all).
 */
export function BuildingInspector() {
  const { mine, many } = usePicked();
  // (asked for the building picked then: another picked is not changed by it)
  const [retypeFor, setRetypeFor] = useState<string | null>(null);
  if (!mine) return null;
  const retype = retypeFor === mine.b.id;
  const ground = !many ? groundOf(mine.area, mine.b) : null;
  return (
    <>
      <PickedHead where="select" retype={retype} onRetype={(on) => setRetypeFor(on ? mine.b.id : null)} />
      {retype && (
        <BuildingPack
          marked={mine.b.kind ?? 'house'}
          onChoose={(id) => {
            retypePicked(mine.b, id);
            setRetypeFor(null);
          }}
        />
      )}
      <BuildingShapeFolds cur={mine.b} change={patchPicked} ground={ground} />
    </>
  );
}
