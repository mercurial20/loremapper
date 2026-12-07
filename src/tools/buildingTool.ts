import { nextAreaName, rectAround } from '../model/areas';
import { shapeOf, type Building } from '../model/buildings';
import { settleBeside, snapToRoad, type RoadLine } from '../model/buildingRules';
import { createArea } from '../editor/areas';
import { addBuilding, addPlot, buildAlongRoad, buildingAt, pickedBuilding, pickedPlot, placeAt, plotAt, refusalText, roadLines, scaleAt, turnInHand, updateBuilding, updatePlot, whyNot } from '../editor/buildings';
import { planOf } from '../model/plots';
import { editor } from '../editor/Editor';
import { t } from '../i18n';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { Session } from './session';

/** A press that moves less than this (px) is a click. */
const CLICK_PX = 5;
/** The size of the place made for a building placed where there is none, km. */
const NEW_PLACE_KM = 1;
/** The wheel turns what is in hand by this much (radians) for every so much of its travel. */
const WHEEL_TURN = (5 * Math.PI) / 180;
const WHEEL_PER_TURN = 40;

/**
 * The Building tool. A ghost of a building of the shape set in the tool's options follows the
 * pointer; a click places it; a drag draws one instead, its ridge from the press to the release
 * (so its length and its turn are the drag's, its depth and the rest the options'). Near a road
 * the ghost is drawn to the road: it stands beside it, its ridge along it, in a row with the
 * buildings already there (Alt: where the pointer is); Shift + click by a road builds along the
 * whole of it. A building is not placed into another, on a road, or on ground too steep for it:
 * the ghost is marked, and the click says why. A building placed is not picked: the tool is in
 * hand for the next one, and what is set in the options is the next one's. A click on a building
 * picks it (its shape shows in the options, where it is changed, and is the next one's too: one
 * like it is placed by the next click on open ground), a drag on one moves it, Delete removes
 * it, Escape lets go of it. Shift + the wheel turns what is in hand: the building picked, or with
 * none the one about to be placed. A building stands in a detail place: placed where there is
 * none, a place is made about it.
 */
export function buildingTool(s: Session) {
  const layer = () => editor.layers?.buildings ?? null;

  /** A building of the options' shape at a point. */
  const shaped = (x: number, y: number, id = 'ghost'): Building => ({ id, x, y, ...useEditor.getState().buildingShape });

  /**
   * A building put at a point takes its place: near a road it is drawn to the road (beside it on
   * the point's side, its ridge along it) and, where it would stand into a neighbour there, moved
   * along to beside it; elsewhere, or with Alt held, it stays where it is put. `road`: the road
   * it was drawn to.
   */
  function settled(b: Building, x: number, y: number): { b: Building; road: RoadLine | null } {
    if (s.alt) return { b, road: null };
    const sc = scaleAt(y);
    const snap = snapToRoad(b, roadLines(), sc, x, y);
    if (!snap) return { b, road: null };
    return { b: settleBeside(snap.b, snap.road, snap.side, snap.along, sc, (c) => !whyNot(c)) ?? snap.b, road: snap.road };
  }

  /** The building the pointer would place at a point. */
  const ghostAt = (x: number, y: number) => settled(shaped(x, y), x, y);

  function showGhost(b: Building | null) {
    layer()?.setDraft(b, b ? !whyNot(b) : true);
  }

  /** The pointer moves with nothing held: the ghost follows it, but over a building, which a click would pick. */
  function hover(x: number, y: number) {
    if (s.tool !== 'building') return;
    showGhost(useEditor.getState().buildingMode === 'plots' || buildingAt(x, y) ? null : ghostAt(x, y).b);
    editor.requestRender();
  }

  function leave() {
    showGhost(null);
  }

  /** The place a new building at a point stands in: the one there, or one made about the point. */
  function placeFor(x: number, y: number): string | null {
    const have = placeAt(x, y);
    if (have) return have.id;
    const geo = editor.model!.geo;
    const id = createArea(rectAround(geo, x, y, NEW_PLACE_KM, NEW_PLACE_KM), nextAreaName(useDoc.getState().doc.areas, t('Detail area')));
    if (id) useEditor.getState().notify(t('A detail place was made here for the building'));
    return id;
  }

  /** The tool at work on plots: a click picks the plot there (of two, the smaller), held and moved it is carried; on open ground of a place, or anywhere with Alt, a new plot is laid. */
  function plotDown(e: PointerEvent, x: number, y: number) {
    const st = useEditor.getState();
    // (Alt: a new one is laid even where a plot lies, as a garden within a field)
    const hit = e.altKey ? null : plotAt(x, y);
    if (hit) {
      st.set({ plot: { area: hit.area, id: hit.p.id }, plotShape: { w: hit.p.w, d: hit.p.d, rot: hit.p.rot, use: hit.p.use, crop: hit.p.crop } });
      const off: [number, number] = [x - hit.p.x, y - hit.p.y];
      const key = `move-plot-${hit.p.id}-${Date.now()}`;
      let moved = false;
      s.drag = {
        kind: 'building',
        move: (ev, mx, my) => {
          if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
          moved = true;
          updatePlot(hit.area, hit.p.id, { x: mx - off[0], y: my - off[1] }, key);
        },
      };
      return;
    }
    const place = placeAt(x, y);
    if (!place) {
      st.notify(t('A plot is laid in a detail place: make one here first, or set a building down.'), 'error');
      return;
    }
    const id = addPlot(place.id, { x, y }, st.plotShape);
    st.set({ plot: { area: place.id, id } });
  }

  function down(e: PointerEvent, x: number, y: number) {
    const st = useEditor.getState();
    if (st.buildingMode === 'plots') return plotDown(e, x, y);
    const hit = buildingAt(x, y);
    if (hit) {
      // (picked; held and moved, it is carried: all of one drag is one step of the history)
      st.set({ building: { area: hit.area, id: hit.b.id }, buildingShape: shapeOf(hit.b) });
      showGhost(null);
      const off: [number, number] = [x - hit.b.x, y - hit.b.y];
      const key = `move-${hit.b.id}-${Date.now()}`;
      let moved = false;
      s.drag = {
        kind: 'building',
        move: (ev, mx, my) => {
          if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
          moved = true;
          // (carried, it takes its place as a new one does, and stays where it last could stand)
          const to = settled({ ...hit.b, x: mx - off[0], y: my - off[1] }, mx, my).b;
          if (whyNot(to)) return;
          updateBuilding(hit.area, hit.b.id, { x: to.x, y: to.y, rot: to.rot }, key);
        },
      };
      return;
    }
    // (Shift, by a road: the whole road is built along, with buildings of about the options' shape)
    const here = ghostAt(x, y);
    if (e.shiftKey && here.road) {
      const road = here.road;
      s.drag = {
        kind: 'building',
        end: () => {
          const n = buildAlongRoad(road, st.buildingShape);
          st.notify(n ? t('{n} buildings placed along the road', { n }) : t('No room for buildings along this road: it must run in a detail place, over ground that is not too steep.'), n ? undefined : 'error');
        },
      };
      return;
    }
    // (a new one: where the press is, or drawn from the press to the release)
    let drawn: Building | null = null;
    s.drag = {
      kind: 'building',
      move: (ev, mx, my) => {
        if (!drawn && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
        const sc = scaleAt((y + my) / 2);
        const dx = (mx - x) * sc.mx;
        const dy = (my - y) * sc.my;
        drawn = { ...shaped((x + mx) / 2, (y + my) / 2), w: Math.hypot(dx, dy), rot: Math.atan2(dy, dx) };
        showGhost(drawn);
        editor.requestRender();
      },
      end: () => {
        const b = drawn ?? here.b;
        showGhost(null);
        // (not into another building, not on a road, not on ground too steep for it)
        const no = whyNot(b);
        if (no) {
          st.notify(refusalText(no), 'error');
          return;
        }
        const area = placeFor(b.x, b.y);
        if (!area) return;
        const { id: _ghost, x: bx, y: by, ...shape } = b;
        addBuilding(area, { x: bx, y: by }, shape);
        // (none is picked: the next click places the next one, and what is chosen in the options is the next one's.
        // A drawn one's length and turn are the next one's too)
        useEditor.getState().set({ building: null, ...(drawn ? { buildingShape: { ...st.buildingShape, w: shape.w, rot: shape.rot } } : {}) });
      },
    };
  }

  let turned = 0;
  /** The wheel turned with Shift held: what is in hand is turned, a step for every so much of the wheel's travel. */
  function wheel(delta: number) {
    turned += delta;
    const steps = Math.trunc(turned / WHEEL_PER_TURN);
    if (!steps) return;
    turned -= steps * WHEEL_PER_TURN;
    turnInHand(steps * WHEEL_TURN);
  }

  /** The building picked is marked on the map; picked no more when the tool is put down or the building goes. */
  function mark() {
    const plot = useEditor.getState().buildingMode === 'plots' ? pickedPlot() : null;
    layer()?.setPicked(plot ? planOf(plot.p) : (pickedBuilding()?.b ?? null));
  }
  useEditor.subscribe((st, was) => {
    if (st.building !== was.building || st.plot !== was.plot || st.buildingMode !== was.buildingMode) mark();
    // (at work on plots no ghost of a building follows the pointer)
    if (st.buildingMode !== was.buildingMode) showGhost(null);
    if (st.tool !== was.tool && was.tool === 'building') {
      showGhost(null);
      if (st.building) st.set({ building: null });
    }
    // (the shape of the next one changed, in the options or by a turn: its ghost is of the new shape where the pointer is)
    if (st.buildingShape !== was.buildingShape && st.tool === 'building' && s.pointer.inside && !s.drag) hover(s.pointer.x, s.pointer.y);
  });
  useDoc.subscribe((d, was) => {
    if (d.doc.areas !== was.doc.areas) mark();
  });

  return { hover, down, leave, wheel };
}
