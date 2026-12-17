import { nextAreaName, rectAround } from '../model/areas';
import { uid } from '../core/math';
import { isFenceGate, isGatehouse, isFenceRun, isWallJoint, type Building } from '../model/buildings';
import { nearestOnRoad, settleBeside, snapBeside, snapToRoad, type RoadLine } from '../model/buildingRules';
import { astrideRoad, cutWall, ontoWall, partedBy, setsInto } from '../model/walls';
import { track } from '../analytics';
import { createArea } from '../editor/areas';
import { addBuilding, addPlot, allBuildings, buildAlongRoad, buildingAt, changeBuildings, placeAt, placeBuildings, plotAt, refusalText, roadLines, rowBeside, scaleAt, updatePlot, whyNot } from '../editor/buildings';
import { pickedBuildings, pickedPlot, turnInHand } from '../editor/buildingPick';
import { planOf, type Plot } from '../model/plots';
import type { Plan } from '../model/plotSnap';
import { editor } from '../editor/Editor';
import { fittedPlot } from '../editor/plotFit';
import { t } from '../i18n';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { buildingPicking } from './buildingPicking';
import { wallChain } from './buildingWall';
import { BUILDING_PICK_PX, snaps } from './reach';
import type { Gesture, Session } from './session';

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
 * buildings already there; away from a road it is drawn to a neighbour it comes near: turned as
 * the neighbour is, wall to wall with it and in line with its front (Alt: where the pointer is,
 * as it is turned). Shift + click by a road builds along the whole of it; Shift + drag along a
 * road builds a row on the pointer's side of the stretch dragged over. A tower or a gatehouse is
 * drawn onto a wall under the pointer and, placed, is set into it: the wall is parted about it (a
 * gate into a fence likewise).
 * A gatehouse is drawn astride a road. With a wall in hand a wall is laid from corner to corner
 * (see buildingWall.ts). A building is not placed into another, on a road, or on ground too
 * steep for it: the ghost is marked, and the click says why. The tool is in one of three states.
 * A building in hand (a kind chosen in the options' pack): its ghost follows the pointer, a click
 * places it, and it stays in hand for the next one. One picked or several (a click on a building,
 * Shift + click, a frame drawn with Ctrl or Cmd + drag): the options are theirs and change them, a
 * drag moves them, Delete removes them (see buildingPicking.ts); a click on open ground, or
 * Escape, lets go of them and places nothing. Nothing in hand (after a pick is let go of or taken
 * away, or Escape with a building in hand): a click picks what it is on and does nothing else, so
 * a stray click places nothing. Shift + the wheel turns what is in
 * hand: what is picked, or with none the one about to be placed. A building stands in a detail place: placed where there is
 * none, a place is made about it.
 */
export function buildingTool(s: Session) {
  const layer = () => editor.layers?.buildings ?? null;

  /** A building of the options' shape at a point. */
  const shaped = (x: number, y: number, id = 'ghost'): Building => ({ id, x, y, ...useEditor.getState().buildingShape });

  /** A building as it stands if it may stand so, else as it stood before. */
  const ifFree = (to: Building | null, was: Building): Building => (to && !whyNot(to) ? to : was);

  /**
   * A building put at a point takes its place (with Alt held it stays where it is put). A tower
   * or a gatehouse about to be placed (`fresh`) is drawn onto the wall under the point, to be set
   * into it (`into`: the lengths of wall it then parts); a gatehouse, astride the road there.
   * Near a road a building is drawn to the road (beside it on the point's side, its ridge along
   * it; `road`: that road) and, where it would stand into a neighbour there, moved along to
   * beside it, wall to wall where it comes near one. Elsewhere it is drawn to a neighbour it
   * comes near (see snapBeside). With the switch off (EditorState.snap) it is drawn to neither,
   * but a tower or a gatehouse is still set into a wall; Alt held then draws it to them. A fence's
   * gate is set into a fence, or astride a road, as a gatehouse is.
   */
  function settled(b: Building, x: number, y: number, fresh = true): { b: Building; road: RoadLine | null; into: Building[] } {
    const gate = isFenceGate(b);
    const on = useEditor.getState().snap[gate ? 'fences' : 'buildings'];
    // (a length of fence carried by hand stays where it is put)
    if ((on && s.alt) || isFenceRun(b)) return { b, road: null, into: [] };
    const sc = scaleAt(y);
    if (fresh && (gate || isWallJoint(b))) {
      const on = ontoWall(b, allBuildings(), sc, x, y);
      if (on) return { b: on, road: null, into: partedBy(on, allBuildings(), sc) };
    }
    if (gate || isGatehouse(b)) {
      const on = astrideRoad(b, roadLines(), sc, x, y);
      if (on) return { b: on, road: null, into: [] };
    }
    if (gate || !snaps(on, s.alt)) return { b, road: null, into: [] };
    const snap = snapToRoad(b, roadLines(), sc, x, y);
    if (snap) {
      const row = settleBeside(snap.b, snap.road, snap.side, snap.along, sc, (c) => !whyNot(c)) ?? snap.b;
      return { b: ifFree(snapBeside(row, allBuildings(), sc, false), row), road: snap.road, into: [] };
    }
    return { b: ifFree(snapBeside(b, allBuildings(), sc), b), road: null, into: [] };
  }

  /** The building the pointer would place at a point. */
  const ghostAt = (x: number, y: number) => settled(shaped(x, y), x, y);

  /** The ghost of what is about to be placed: a building (`into`: the walls it is to part, not in its way), or several at a stroke, told whether they may stand. */
  function showGhost(b: Building | null, into: Building[] = []) {
    layer()?.setDraft(b, b ? !whyNot(b, [], undefined, new Set(into.map((w) => w.id))) : true);
  }
  function showGhosts(list: Building[] | null, ok: boolean) {
    layer()?.setDraft(list, ok);
    editor.requestRender();
  }

  /** The place a new building at a point stands in: the one there, or one made about the point. */
  function placeFor(x: number, y: number): string | null {
    const have = placeAt(x, y);
    if (have) return have.id;
    const geo = editor.model!.geo;
    const id = createArea(rectAround(geo, x, y, NEW_PLACE_KM, NEW_PLACE_KM), nextAreaName(useDoc.getState().doc.areas, t('Place')));
    if (id) useEditor.getState().notify(t('A detail place was made here for the building'));
    return id;
  }

  const wall = wallChain(s, showGhosts, placeFor);
  // (one carried takes its place as one placed does, but is not set into a wall it is carried over)
  const picking = buildingPicking(s, (b, x, y) => settled(b, x, y, false).b);
  /** With a wall in hand the pointer lays wall, but over a length of wall with none being laid: that is picked, as any building is. A tower or a gatehouse under it is what the wall is joined to; a fence, what is under it that it takes hold of. */
  const laysWall = (x: number, y: number): boolean => {
    if (!wall.active()) return false;
    const hit = buildingAt(x, y);
    return !hit || wall.laying() || (isFenceRun(useEditor.getState().buildingShape) ? wall.takesHold(x, y) : isWallJoint(hit.b));
  };

  /**
   * The building a click at a point would pick: the one under it. But with a tower or a gatehouse
   * in hand a length of wall under the pointer is not picked: the click sets the tower into it
   * (Alt: it is picked, as anything is).
   */
  function pickAt(x: number, y: number) {
    // (the one under the pointer, else the one nearest it within a few pixels)
    const hit = buildingAt(x, y) ?? buildingAt(x, y, (BUILDING_PICK_PX / editor.zoom) * scaleAt(y).my);
    return hit && !s.alt && setsInto(useEditor.getState().buildingShape, hit.b) ? null : hit;
  }

  /** The pointer moves with nothing held: the ghost follows it, but over a building, which a click would pick. */
  function hover(x: number, y: number) {
    if (s.tool !== 'building') return;
    if (laysWall(x, y)) return wall.hover(x, y);
    const st = useEditor.getState();
    // (at work on plots, the plot in hand: its outline where a click would lay it)
    if (st.buildingMode === 'plots') {
      layer()?.setPlanDraft(plotGhostAt(x, y, s.alt));
      editor.requestRender();
      return;
    }
    // (no ghost over a building, or with nothing in hand, or one picked: a click then picks or lets go)
    const ghost = !st.buildingInHand || st.buildingPick.length || pickAt(x, y) ? null : ghostAt(x, y);
    showGhost(ghost?.b ?? null, ghost?.into);
    editor.requestRender();
  }

  function leave() {
    showGhost(null);
    layer()?.setPlanDraft(null);
  }

  /** The plot a click at a point would pick: the one under it (of two, the smaller). */
  const plotPickAt = (x: number, y: number) => plotAt(x, y);

  /** A press on a plot: it is picked alone, and what was in hand is put down; held and moved, it is carried. `toggle`: a click on the plot picked lets go of it (as Select lets go of what it has picked). */
  function plotPress(e: PointerEvent, x: number, y: number, hit: { area: string; p: Plot }, toggle = false): Gesture {
    const st = useEditor.getState();
    const mine = st.plot?.id === hit.p.id;
    st.set({ plot: { area: hit.area, id: hit.p.id }, plotInHand: false });
    const off: [number, number] = [x - hit.p.x, y - hit.p.y];
    const key = `move-plot-${hit.p.id}-${Date.now()}`;
    let moved = false;
    return {
      kind: 'building',
      move: (ev, mx, my) => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
        moved = true;
        const { x: px, y: py, rot } = laidPlot({ ...hit.p, x: mx - off[0], y: my - off[1] }, hit.p.id);
        updatePlot(hit.area, hit.p.id, { x: px, y: py, rot }, key);
      },
      end: () => {
        if (!moved && mine && toggle) useEditor.getState().set({ plot: null });
      },
    };
  }

  /** A plot where it would lie: drawn to the house, the plot or the road it comes near, if plots are (EditorState.snap; Alt: the other way). */
  const laidPlot = <T extends Plan>(p: T, but?: string): T => (snaps(useEditor.getState().snap.plots, s.alt) ? fittedPlot(p, but) : p);

  /** The plot in hand at a point: its ghost, where a click would lay it (none: nothing in hand, or it would not be laid there). */
  function plotGhostAt(x: number, y: number, over: boolean): Building | null {
    const st = useEditor.getState();
    if (!st.plotInHand || st.plot || !placeAt(x, y) || (!over && plotPickAt(x, y))) return null;
    return planOf({ id: 'ghost', ...laidPlot({ x, y, ...st.plotShape }) });
  }

  /**
   * The tool at work on plots, in the three states the buildings have (see EditorState.plotInHand).
   * A click on a plot picks it (of two, the smaller), held and moved it is carried. With one
   * picked a click on open ground lets go of it; with a plot in hand it lays one there, in a place
   * (Alt: even over another plot, as a garden within a field), and it stays in hand; with nothing
   * in hand it does nothing. One laid or carried is drawn to what it comes near (see laidPlot).
   */
  function plotDown(e: PointerEvent, x: number, y: number) {
    const st = useEditor.getState();
    const hit = e.altKey && st.plotInHand && !st.plot ? null : plotPickAt(x, y);
    if (hit) {
      s.drag = plotPress(e, x, y, hit);
      return;
    }
    if (st.plot) {
      st.set({ plot: null });
      return;
    }
    if (!st.plotInHand) return;
    const place = placeAt(x, y);
    if (!place) {
      st.notify(t('A plot is laid in a detail place: make one here first, or set a building down.'), 'error');
      return;
    }
    const { x: px, y: py, ...shape } = laidPlot({ x, y, ...st.plotShape });
    addPlot(place.id, { x: px, y: py }, shape);
    track('building_edit', { action: 'plot' });
  }

  function down(e: PointerEvent, x: number, y: number) {
    const st = useEditor.getState();
    if (st.buildingMode === 'plots') return plotDown(e, x, y);
    // (Ctrl or Cmd: a frame is drawn about the buildings to pick)
    if (e.ctrlKey || e.metaKey) {
      showGhost(null);
      s.drag = picking.frame(e, x, y);
      return;
    }
    if (laysWall(x, y)) {
      s.drag = wall.down(e, x, y);
      return;
    }
    const hit = pickAt(x, y);
    if (hit) {
      showGhost(null);
      s.drag = picking.press(e, x, y, hit);
      return;
    }
    // (one picked or several: a click on open ground lets go of them, and places nothing; with nothing in hand, nothing is placed)
    if (st.buildingPick.length) {
      st.set({ buildingPick: [] });
      return;
    }
    if (!st.buildingInHand) return;
    // (Shift, by a road: a click builds along the whole road, with buildings of about the options' shape; a drag along it,
    // a row on the pointer's side of the stretch dragged over, shown as it is drawn out)
    const here = ghostAt(x, y);
    if (e.shiftKey && here.road) {
      const road = here.road;
      const sc = scaleAt(y);
      const began = nearestOnRoad(road, sc, x, y)!.along;
      let row: Building[] | null = null;
      s.drag = {
        kind: 'building',
        move: (ev, mx, my) => {
          if (!row && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
          const now = nearestOnRoad(road, sc, mx, my);
          if (!now) return;
          row = rowBeside(road, st.buildingShape, { from: Math.min(began, now.along), to: Math.max(began, now.along), side: now.side });
          showGhosts(row, true);
        },
        end: () => {
          showGhost(null);
          const none = t('No room for buildings along this road: it must run in a detail place, over ground that is not too steep.');
          if (!row) {
            const n = buildAlongRoad(road, st.buildingShape);
            st.notify(n ? t('{n} buildings placed along the road', { n }) : none, n ? undefined : 'error');
            return;
          }
          if (!row.length) return st.notify(none, 'error');
          // (the row as it was shown, each house given an id of its own)
          placeBuildings(t('Build along a road'), row.map((b) => ({ ...b, id: uid('bld-') })));
          track('building_edit', { action: 'row' });
          st.notify(t('{n} buildings placed along the road', { n: row.length }));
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
        // (a tower or a gatehouse set into a wall: the wall is parted about it)
        const into = drawn ? [] : here.into;
        showGhost(null);
        // (not into another building, not on a road, not on ground too steep for it)
        const no = whyNot(b, [], undefined, new Set(into.map((w) => w.id)));
        if (no) {
          st.notify(refusalText(no, b), 'error');
          return;
        }
        const area = placeFor(b.x, b.y);
        if (!area) return;
        const { id: _ghost, x: bx, y: by, ...shape } = b;
        if (into.length) {
          const sc = scaleAt(by);
          const joint: Building = { ...b, id: uid('bld-') };
          changeBuildings(isFenceGate(b) ? t('Set a gate') : t('Set into a wall'), [joint, ...into.flatMap((w) => cutWall(w, joint, sc, () => uid('bld-')))], into);
          if (!isFenceGate(b)) track('building_edit', { action: 'joint' });
        } else addBuilding(area, { x: bx, y: by }, shape);
        if (isFenceGate(b)) track('building_edit', { action: 'gate' });
        // (none is picked: it stays in hand, the next click places the next one, and what is chosen in the options is the
        // next one's. A drawn one's length and turn are the next one's too)
        useEditor.getState().set({ buildingPick: [], buildingInHand: true, ...(drawn ? { buildingShape: { ...st.buildingShape, w: shape.w, rot: shape.rot } } : {}) });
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

  /** What is picked is marked on the map, with this tool or with Select; picked no more when another tool is taken up or the building goes. */
  function mark() {
    const plot = pickedPlot();
    layer()?.setPicked(plot ? [planOf(plot.p)] : pickedBuildings().map((p) => p.b));
  }
  useEditor.subscribe((st, was) => {
    if (st.buildingPick !== was.buildingPick || st.plot !== was.plot) mark();
    // (at work on plots no ghost of a building follows the pointer, nor of a plot on buildings)
    if (st.buildingMode !== was.buildingMode) {
      showGhost(null);
      layer()?.setPlanDraft(null);
    }
    if (st.tool !== was.tool && was.tool === 'building') {
      showGhost(null);
      layer()?.setPlanDraft(null);
    }
    // (a wall being laid is done when the wall is put down: another kind taken up, the plots, another tool)
    if (wall.laying() && (st.tool !== 'building' || !wall.active())) wall.done();
    // (the shape of the next one changed, in the options or by a turn: its ghost is of the new shape where the pointer is)
    if ((st.buildingShape !== was.buildingShape || st.buildingInHand !== was.buildingInHand || st.buildingPick !== was.buildingPick || st.plotShape !== was.plotShape || st.plotInHand !== was.plotInHand || st.plot !== was.plot || st.snap !== was.snap) && st.tool === 'building' && s.pointer.inside && !s.drag) hover(s.pointer.x, s.pointer.y);
  });
  useDoc.subscribe((d, was) => {
    if (d.doc.areas !== was.doc.areas) mark();
  });

  /** Escape and Enter with a wall being laid: the wall is done. True: one was. */
  const endWall = (): boolean => wall.done();

  return { hover, down, leave, wheel, endWall, pickAt, press: picking.press, frame: picking.frame, plotPickAt, plotPress };
}

export type BuildingTool = ReturnType<typeof buildingTool>;
