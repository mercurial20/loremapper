import { track } from '../../analytics';
import { Castle, Copy, RefreshCw, Replace, Stamp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { duplicateBuilt, patchPicked, patchPlot, pickedBuildings, pickedPlot, removeBuilt } from '../../editor/drawn/build';
import { liveThing } from '../../editor/drawn/edit';
import { enterPlace, layAnew, removeSettled } from '../../editor/drawn/settle';
import { useSay } from '../../i18n/drawn';
import { isOf } from '../../model/drawn/places';
import { isFence, isFenceGate, isWall, retyped, shapeOf } from '../../model/buildings';
import { useDrawn } from '../../store/drawn';
import { setSnap, useEditor } from '../../store/editorStore';
import { takeKind } from '../../tools/drawn/build';
import { Hint, Segmented, TextField, Toggle } from '../controls/controls';
import { drawnThumb } from './buildingThumb';
import { BuildingPack } from '../panels/toolOptions/BuildingPack';
import { BuildingShapeFolds } from '../panels/toolOptions/BuildingShapeFolds';
import { PLOT_USES, PlotShapeFields } from '../panels/toolOptions/PlotOptions';
import { FenceOptions, PlotSnap } from '../panels/toolOptions/SnapToggles';

/** The Build tool's panel, and what Select shows of a house or a plot it has picked: the pack of buildings and their settings are the world's maps' own. */

/** The settlement what is picked stands in, to be picked itself. */
/**
 * The settlement a picked building is of, as a whole, as on a world's map
 * (panels/inspectors/BuildingInspector.tsx): made anew or taken away at a stroke, and its name.
 */
function ItsSettlement({ place, building }: { place: string; building: string }) {
  const { t } = useTranslation();
  const p = useDrawn((s) => s.doc?.places[place]);
  const one = p?.settled.find((s) => isOf(s.id)({ id: building }));
  if (!p || !one) return null;
  const count = p.buildings.filter(isOf(one.id)).length;
  if (count < 3) return null;
  const anew = () => {
    if (useDrawn.getState().inside !== p.id) enterPlace(p.id, 'panel');
    layAnew(one.id);
  };
  return (
    <>
      <div className="field settlement-whole">
        <span>{t('Its settlement: {n} buildings', { n: count })}</span>
        <div className="row">
          <button type="button" className="btn small" onClick={anew} title={t('The settlement is taken away and another is planned where it stood: its plan is shown, to build or to give up (undo brings the old one back)')}>
            <RefreshCw size={13} /> {t('Build anew')}
          </button>
          <button type="button" className="btn small danger" onClick={() => confirm(t('Remove this settlement: its {n} buildings, their plots, its fields and its streets? One step of undo brings it back.', { n: count })) && removeSettled(p.id, one.id)} title={t('Take the whole settlement away')}>
            <Trash2 size={13} /> {t('Remove settlement')}
          </button>
        </div>
      </div>
      <TextField label={t('Settlement name')} value={p.name} onChange={(name) => liveThing('place', p.id, { name })} />
    </>
  );
}

function ItsPlace({ id }: { id: string }) {
  const name = useDrawn((s) => s.doc?.places[id]?.name);
  if (!name) return null;
  const open = () => {
    const s = useDrawn.getState();
    s.setTool('select');
    s.setBuild({ picked: [], plot: null });
    s.set({ pick: { kind: 'place', id } });
  };
  return (
    <button className="btn small" onClick={open}>
      <Castle size={13} /> {name}
    </button>
  );
}

export function PickedHouses() {
  const { t } = useTranslation();
  const say = useSay();
  useDrawn((s) => s.build.picked);
  useDrawn((s) => s.doc?.places);
  const style = useDrawn((s) => s.doc!.view.style);
  const setBuild = useDrawn((s) => s.setBuild);
  const [retypeFor, setRetypeFor] = useState<string | null>(null);
  const all = pickedBuildings();
  const mine = all[0];
  if (!mine) return null;
  const many = all.length > 1;
  const retype = retypeFor === mine.b.id;
  const more = () => {
    useDrawn.getState().setTool('build');
    setBuild({ mode: 'houses', shape: shapeOf(mine.b), picked: [], plot: null, inHand: true });
  };
  return (
    <>
      <Hint>{many ? say('{n} buildings are picked: what you set here changes them all. Drag one of them to move them.', { n: all.length }) : say('What you set here changes this building. Drag it to move it; Shift and the wheel turn it.')}</Hint>
      <div className="btn-row">
        {!many && (
          <button className="btn small" onClick={more}>
            <Stamp size={13} /> {t('Place more like it')}
          </button>
        )}
        <button className={'btn small' + (retype ? ' primary' : '')} aria-pressed={retype} onClick={() => setRetypeFor(retype ? null : mine.b.id)}>
          <Replace size={13} /> {t('Change its kind')}
        </button>
        <button className="btn small" onClick={duplicateBuilt} title="Ctrl+D">
          <Copy size={13} /> {say('Copy beside')}
        </button>
        <button className="btn small danger" onClick={removeBuilt}>
          <Trash2 size={13} /> {many ? t('Remove {n} buildings', { n: all.length }) : t('Remove the building')}
        </button>
        <ItsPlace id={mine.place} />
      </div>
      {!many && <ItsSettlement place={mine.place} building={mine.b.id} />}
      {retype && (
        <BuildingPack
          thumb={(id, size) => drawnThumb(id, size, style)}
          marked={mine.b.kind ?? 'house'}
          onChoose={(id) => {
            const patch = retyped(mine.b, id);
            if (patch) patchPicked(patch, 'kind');
            setRetypeFor(null);
          }}
        />
      )}
      <BuildingShapeFolds cur={mine.b} change={patchPicked} ground={null} />
    </>
  );
}

export function PickedPlot() {
  const say = useSay();
  useDrawn((s) => s.build.plot);
  useDrawn((s) => s.doc?.places);
  const setBuild = useDrawn((s) => s.setBuild);
  const mine = pickedPlot();
  if (!mine) return null;
  const { id: _id, x: _x, y: _y, house: _house, set: _set, ...shape } = mine.p;
  return (
    <>
      <Hint>{say('What you set here changes this plot. Drag it to move it.')}</Hint>
      <div className="btn-row">
        <button
          className="btn small"
          onClick={() => {
            useDrawn.getState().setTool('build');
            setBuild({ mode: 'plots', plotShape: shape, plot: null, picked: [], plotInHand: true });
          }}
        >
          <Stamp size={13} /> {say('More like it')}
        </button>
        <button className="btn small danger" onClick={removeBuilt}>
          <Trash2 size={13} /> {say('Delete')}
        </button>
        <ItsPlace id={mine.place} />
      </div>
      <PlotShapeFields cur={mine.p} change={(patch, key) => patchPlot({ place: mine.place, id: mine.p.id }, patch, `plot-${mine.p.id}-${key}`)} />
    </>
  );
}

export function BuildOptions() {
  const say = useSay();
  const { t } = useTranslation();
  const h = useDrawn((s) => s.build);
  const snap = useEditor((s) => s.snap);
  const style = useDrawn((s) => s.doc!.view.style);
  const setBuild = useDrawn((s) => s.setBuild);
  const modes = (
    <Segmented<'houses' | 'plots'>
      label={t('Work on')}
      value={h.mode}
      options={[
        { value: 'houses', label: t('Buildings') },
        { value: 'plots', label: t('Plots'), title: t('The ground about the buildings: gardens, yards, pens, fields, squares') },
      ]}
      onChange={(mode) => setBuild({ mode, picked: [], plot: null, inHand: false, plotInHand: false, ghost: null })}
    />
  );
  if (h.mode === 'plots')
    return (
      <>
        {modes}
        {h.plot ? (
          <PickedPlot />
        ) : (
          <>
            <Hint>{h.plotInHand ? say('In hand: each click lays one like this, until you press Esc.') : say('Choose what to lay, or click a plot on the map to change it.')}</Hint>
            <div className="chip-row" role="listbox" aria-label={say('Gardens and fields')}>
              {PLOT_USES.map((u) => {
                const on = h.plotInHand && h.plotShape.use === u.value;
                return (
                  <button key={u.value} type="button" role="option" aria-selected={on} className={'chip' + (on ? ' on' : '')} onClick={() => setBuild({ plotShape: { ...h.plotShape, use: u.value, ...(u.value === 'strip' && h.plotShape.use !== 'strip' ? { w: 24, d: 120 } : {}) }, plotInHand: true })}>
                    {t(u.label)}
                  </button>
                );
              })}
            </div>
            {h.plotInHand && <PlotShapeFields cur={h.plotShape} uses={false} change={(patch) => setBuild({ plotShape: { ...h.plotShape, ...patch } })} />}
          </>
        )}
        <PlotSnap on={snap.plots} change={(v) => setSnap('plots', v)} />
      </>
    );
  const fence = !h.picked.length && h.inHand && isFence(h.shape);
  return (
    <>
      {modes}
      {h.picked.length ? <PickedHouses /> : !fence && <Hint>{h.inHand ? say('In hand: each click sets one down, until you press Esc. Drawn out with the button held it is as long as the stroke; with Shift a row is built along a road.') : say('Choose a building to set it down, or click one on the map to change it. Ctrl and a stroke pick all within a frame.')}</Hint>}
      {!h.picked.length && h.inHand && isWall(h.shape) && (
        <>
          <Hint>{say('A wall is laid corner by corner: click where it begins, then each corner. A click on a tower or the end of a wall joins it. Click the last corner again, or press Enter, to end it.')}</Hint>
          <Toggle label={say('A tower at each corner')} checked={h.towers} onChange={(towers) => setBuild({ towers })} />
        </>
      )}
      {fence && <FenceOptions gate={isFenceGate(h.shape)} on={snap.fences} change={(v) => setSnap('fences', v)} />}
      <BuildingPack thumb={(id, size) => drawnThumb(id, size, style)} marked={h.inHand ? (h.shape.kind ?? 'house') : null} onChoose={takeKind} />
      {!fence && <Toggle
        label={t('Snap to roads and neighbours')}
        checked={snap.buildings}
        onChange={(v) => {
          track('snap_switched', { what: 'buildings', to: v ? 'on' : 'off' });
          setSnap('buildings', v);
        }}
        hint={snap.buildings ? t('By a road a building stands in a row along it, near another wall to wall with it; Alt: exactly where you put it') : t('A building stands exactly where you put it; Alt: by a road in a row along it, near another wall to wall with it')} />}
      {(!fence || isFenceGate(h.shape)) && !h.picked.length && h.inHand && <BuildingShapeFolds cur={h.shape} change={(patch) => setBuild({ shape: { ...h.shape, ...patch } })} ground={null} />}
    </>
  );
}
