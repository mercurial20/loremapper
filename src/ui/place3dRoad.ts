import { editor } from '../editor/Editor';
import { drawRoad, roadThrough } from '../editor/fieldRoads';
import { roadSnapAt } from '../model/roadSnap';
import type { Vec2 } from '../model/types';
import type { PlaceRenderer3D } from '../render/place3d/PlaceRenderer3D';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { snaps } from '../tools/reach';

/*
 * A road laid in a place's 3D view, with the Road tool in hand.
 *
 * It is the road the tool draws on the map (editor/fieldRoads.ts: drawRoad), with the tool's own
 * settings: its line and width, a curve through the points or straight from corner to corner, of
 * the kind of the road it is begun on. Here it is laid by clicks on the ground, in the place or
 * beyond it: each click puts a point, on a road near it if roads are drawn to roads (Alt: the
 * other way); the road is shown as it will lie, on to the pointer; Enter, a double click or a
 * right click ends it, Backspace takes its last point away, Esc gives it up.
 *
 * What the map's tool has and this has not: a road drawn freehand in one stroke (a drag here turns
 * the camera), and the guides that lead a straight road square to its neighbours.
 */

export interface Place3DRoadController {
  /** Whether the Road tool is in hand in the 3D view. */
  active(): boolean;
  /** Whether a road is being laid: points have been put. */
  laying(): boolean;
  /** The pointer moved over the view: the road is shown on to it. */
  hover(sx: number, sy: number, viewW: number, viewH: number, alt: boolean): void;
  /** The same again where the pointer was (Alt pressed or let go, the tool's settings changed). */
  refresh(alt?: boolean): void;
  /** A click: a point of the road put there; on the last point again, the road ended. */
  click(sx: number, sy: number, viewW: number, viewH: number, alt: boolean): void;
  /** The road ended and put on the map, if it has two points. True if one was being laid. */
  finish(): boolean;
  /** Its last point taken away. True if one was being laid. */
  back(): boolean;
  /** The road given up. True if one was being laid. */
  cancel(): boolean;
  /** The pointer left the view: the road is shown as far as its last point. */
  leave(): void;
}

/** How near the pointer is to a road for a point to be put on it: this share of the way from the eye to the ground there, between these metres. */
const SNAP_SHARE = 0.015;
const SNAP_MIN_M = 3;
const SNAP_MAX_M = 80;

export function createPlace3DRoad(getRenderer: () => PlaceRenderer3D | null): Place3DRoadController {
  let points: Vec2[] = [];
  /** For each point, the road it was put on (none: put freely). */
  let on: (string | null)[] = [];
  let lastPtr: { sx: number; sy: number; viewW: number; viewH: number; alt: boolean } | null = null;

  const active = (): boolean => {
    const st = useEditor.getState();
    return !st.readOnly && st.placeView3D && st.tool === 'road';
  };

  /** Where a point put under the pointer stands: on the ground there, or on a road near it. `reachM`: how near counts as there. */
  function pointAt(renderer: PlaceRenderer3D, sx: number, sy: number, viewW: number, viewH: number, alt: boolean): { at: Vec2; on: string | null; reachM: number } | null {
    const geo = editor.model?.geo;
    const hit = renderer.camera.raycastTerrain(sx, sy, viewW, viewH);
    if (!geo || !hit) return null;
    const sc = renderer.scene;
    const inPlace = Math.abs(hit[0]) <= sc.halfW && Math.abs(hit[2]) <= sc.halfD;
    const [wx, wy] = inPlace ? sc.toWorld(hit[0], hit[2]) : sc.toWorldFar(hit[0], hit[2]);
    // (on a map that goes around, the copy of the point nearest to the place, so the road's points lie in one run)
    const near = (x: number) => sc.centerX + geo.deltaX(sc.centerX, x);
    const eye = renderer.camera.eye;
    const reachM = Math.min(SNAP_MAX_M, Math.max(SNAP_MIN_M, Math.hypot(hit[0] - eye[0], hit[1] - eye[1], hit[2] - eye[2]) * SNAP_SHARE));
    const st = useEditor.getState();
    const doc = useDoc.getState().doc;
    if (snaps(st.snap.roads, alt) && doc.systemLayers.roads.visible) {
      // (the lines are those the view lays its roads by)
      const snap = roadSnapAt(Object.values(doc.paths), [wx, wy], reachM / sc.scale.mx, Math.max(8, sc.scale.mx / 4), undefined, (ref, x) => ref + geo.deltaX(ref, x));
      if (snap) return { at: [near(snap.at[0]), snap.at[1]], on: snap.id, reachM };
    }
    return { at: [near(wx), wy], on: null, reachM };
  }

  /** The road shown: through its points and on to `to` (none: as far as its last point). */
  function show(to: { at: Vec2; on: string | null } | null) {
    const renderer = getRenderer();
    if (!renderer) return;
    const pts = to ? [...points, to.at] : points;
    renderer.setRoadDraft(roadThrough(pts, to ? [...on, to.on] : on));
  }

  function clear() {
    points = [];
    on = [];
    getRenderer()?.setRoadDraft(null);
  }

  function hover(sx: number, sy: number, viewW: number, viewH: number, alt: boolean) {
    lastPtr = { sx, sy, viewW, viewH, alt };
    const renderer = getRenderer();
    if (!renderer || !active()) return;
    show(points.length ? pointAt(renderer, sx, sy, viewW, viewH, alt) : null);
  }

  function finish(): boolean {
    if (!points.length) return false;
    const pts = points;
    const put = on;
    clear();
    if (pts.length >= 2) drawRoad(pts, put, '3d');
    return true;
  }

  return {
    active,
    laying: () => points.length > 0,
    hover,
    refresh(alt) {
      if (!active()) return clear();
      if (lastPtr) hover(lastPtr.sx, lastPtr.sy, lastPtr.viewW, lastPtr.viewH, alt ?? lastPtr.alt);
    },
    click(sx, sy, viewW, viewH, alt) {
      const renderer = getRenderer();
      if (!renderer || !active()) return;
      const p = pointAt(renderer, sx, sy, viewW, viewH, alt);
      if (!p) return;
      const last = points[points.length - 1];
      const sc = renderer.scene.scale;
      // (a click on the last point again, as the second of a double click is: the road ends there)
      if (last && Math.hypot((p.at[0] - last[0]) * sc.mx, (p.at[1] - last[1]) * sc.my) < p.reachM * 0.5) {
        finish();
        return;
      }
      points = [...points, p.at];
      on = [...on, p.on];
      hover(sx, sy, viewW, viewH, alt);
    },
    finish,
    back() {
      if (!points.length) return false;
      points = points.slice(0, -1);
      on = on.slice(0, -1);
      if (lastPtr && points.length) hover(lastPtr.sx, lastPtr.sy, lastPtr.viewW, lastPtr.viewH, lastPtr.alt);
      else show(null);
      return true;
    },
    cancel() {
      if (!points.length) return false;
      clear();
      return true;
    },
    leave() {
      lastPtr = null;
      if (points.length) show(null);
    },
  };
}
