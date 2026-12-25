import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { groundOf } from '../../../editor/buildings';
import { patchPicked } from '../../../editor/buildingPick';
import { isFence, isFenceGate, isWall, kindOf, type BuildingShape } from '../../../model/buildings';
import { setSnap, useEditor } from '../../../store/editorStore';
import { track } from '../../../analytics';
import { Fold, Hint, Segmented, Toggle } from '../../controls/controls';
import { DressInHand } from '../../holiday/Dress';
import { toolDef } from '../../toolDefs';
import { PickedHead, retypePicked, usePicked } from '../inspectors/BuildingInspector';
import { BuildingPack } from './BuildingPack';
import { BuildingShapeFolds } from './BuildingShapeFolds';
import { PlotOptions } from './PlotOptions';
import { FenceOptions } from './SnapToggles';

/**
 * The Building tool's settings: the shape of a building (its length along the ridge, its depth,
 * its turn, its storeys, its roof and what covers it). With a building picked they are that
 * building's, changed as they are set, and the ground under it is told: how far it drops across
 * the plan, and whether that is too steep for a house without a terrace. With several picked
 * they show the first one's, and what is set is set for them all: a block of houses is roofed
 * anew at a stroke. A kind chosen in the pack is taken in hand to place, and what is picked is
 * let go of: it is made another kind only when that is asked (Change its kind). With a building
 * in hand they are the shape it is placed with; with nothing in hand the pack alone is shown (see
 * EditorState.buildingInHand). What is picked is shown and changed as Select's panel shows it
 * (see BuildingInspector.tsx).
 *
 * The panel has one scroll, its own, and the settings fit a screen: of the pack's seventy-odd
 * kinds one group is shown at a time (the group of the kind in hand, or the one turned to), with
 * a search by name and the kinds lately chosen above it; the shape's settings are folded into
 * three lines that tell what they are set to; the tool's help is folded at the foot.
 */
export function BuildingOptions() {
  const { t } = useTranslation();
  const shape = useEditor((s) => s.buildingShape);
  const mode = useEditor((s) => s.buildingMode);
  const inHand = useEditor((s) => s.buildingInHand);
  const wallTowers = useEditor((s) => s.wallTowers);
  const snap = useEditor((s) => s.snap.buildings);
  const snapFences = useEditor((s) => s.snap.fences);
  const set = useEditor((s) => s.set);
  const { mine, many } = usePicked();
  const cur: BuildingShape = mine ? mine.b : shape;
  // (with one picked, what is set is set for it alone: the next one in hand is not changed by it)
  const change = (patch: Partial<BuildingShape>, key: string) => {
    if (mine) patchPicked(patch, key);
    else set({ buildingShape: { ...shape, ...patch } });
  };
  // (the pack, with one picked, makes it another kind only when asked: else a kind chosen there is taken in hand, and what is picked let go of)
  // (asked for the building picked then: another picked is not changed by it)
  const [retypeFor, setRetypeFor] = useState<string | null>(null);
  const retype = !!mine && retypeFor === mine.b.id;
  const ground = mine && !many ? groundOf(mine.area, mine.b) : null;
  const choose = (id: string) => {
    const k = kindOf(id);
    if (!k) return;
    if (mine && retype) {
      retypePicked(cur, id);
      setRetypeFor(null);
      return;
    }
    // (a kind is placed with its own shape: its size, storeys, roof and figure; the turn stays)
    set({ buildingShape: { ...shape, ...k.shape, figure: k.shape.figure, rot: cur.rot, tone: cur.tone, kind: id === 'house' ? undefined : id }, buildingPick: [], buildingInHand: true });
  };
  const help = (
    <Fold id="building-help" title={t('How to use')}>
      <Hint>{t(toolDef('building').help)}</Hint>
      <Hint>{t('To turn it: Shift + mouse wheel, the , and . keys (with Shift: finer), R for a quarter turn.')}</Hint>
    </Fold>
  );
  const modes = (
    <Segmented<'buildings' | 'plots'>
      label={t('Work on')}
      value={mode}
      options={[
        { value: 'buildings', label: t('Buildings') },
        { value: 'plots', label: t('Plots'), title: t('The ground about the buildings: gardens, yards, pens, fields, squares') },
      ]}
      onChange={(v) => set({ buildingMode: v, buildingPick: [], plot: null })}
    />
  );
  if (mode === 'plots')
    return (
      <>
        {modes}
        <PlotOptions />
        {help}
      </>
    );
  return (
    <>
      {modes}
      {mine ? (
        <PickedHead where="tool" retype={retype} onRetype={(on) => setRetypeFor(on ? mine.b.id : null)} />
      ) : inHand && isFence(cur) ? null : (
        <Hint>{inHand ? t('In hand: each click on open ground places one like this, until you press Esc. A click on a building picks it.') : t('Nothing in hand: choose a building below to place it, or click one on the map to pick it.')}</Hint>
      )}
      {/* (a wall in hand: it is laid from corner to corner, see buildingWall.ts) */}
      {!mine && inHand && isWall(cur) && (
        <>
          <Hint>{t('A wall is laid from corner to corner: click where it begins, then each corner in turn. Click a tower, a gatehouse or the end of a wall to join the wall to it. Click the last corner again, or press Enter or Esc, to end it.')}</Hint>
          <Toggle label={t('A tower at each corner')} checked={wallTowers} onChange={(v) => set({ wallTowers: v })} />
        </>
      )}
      {!mine && inHand && <DressInHand shape={cur} change={(patch) => change(patch, 'dress')} />}
      {!mine && inHand && isFence(cur) && <FenceOptions gate={isFenceGate(cur)} on={snapFences} change={(v) => setSnap('fences', v)} />}
      {/* (the pack: the kind in hand, or the picked one's, is marked; with nothing in hand none) */}
      <BuildingPack marked={mine || inHand ? (cur.kind ?? 'house') : null} onChoose={choose} />
      {/* (a fence is as long as it is laid, and is drawn to what its own switch says) */}
      {isFence(cur) && (mine || (inHand && isFenceGate(cur))) && <BuildingShapeFolds cur={cur} change={change} ground={null} />}
      {!isFence(cur) && (mine || inHand) && (
        <>
          <Toggle
            label={t('Snap to roads and neighbours')}
            hint={snap ? t('By a road a building stands in a row along it, near another wall to wall with it; Alt: exactly where you put it') : t('A building stands exactly where you put it; Alt: by a road in a row along it, near another wall to wall with it')}
            checked={snap}
            onChange={(v) => {
              setSnap('buildings', v);
              track('snap_switched', { what: 'buildings', to: v ? 'on' : 'off' });
            }}
          />
          <BuildingShapeFolds cur={cur} change={change} ground={ground} />
        </>
      )}
      {help}
    </>
  );
}
