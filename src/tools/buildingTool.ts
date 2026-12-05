import { nextAreaName, rectAround } from '../model/areas';
import type { Building } from '../model/buildings';
import { createArea } from '../editor/areas';
import { addBuilding, buildingAt, groundOf, pickedBuilding, placeAt, scaleAt, updateBuilding } from '../editor/buildings';
import { editor } from '../editor/Editor';
import { t } from '../i18n';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { Session } from './session';

/** A press that moves less than this (px) is a click. */
const CLICK_PX = 5;
/** The size of the place made for a building placed where there is none, km. */
const NEW_PLACE_KM = 1;

/**
 * The Building tool. A ghost of a building of the shape set in the tool's options follows the
 * pointer; a click places it; a drag draws one instead, its ridge from the press to the release
 * (so its length and its turn are the drag's, its depth and the rest the options'). A click on a
 * building picks it (its shape shows in the options, where it is changed), a drag on one moves
 * it, Delete removes it. A building stands in a detail place: placed where there is none, a place
 * is made about it.
 */
export function buildingTool(s: Session) {
  const layer = () => editor.layers?.buildings ?? null;

  /** The building the pointer would place at a point, of the options' shape. */
  const ghostAt = (x: number, y: number): Building => ({ id: 'ghost', x, y, ...useEditor.getState().buildingShape });

  /** Whether a building may stand as it is: not on ground too steep for it. */
  function ok(b: Building): boolean {
    const place = placeAt(b.x, b.y);
    return !place || !groundOf(place.id, b).steep;
  }

  function showGhost(b: Building | null) {
    layer()?.setDraft(b, b ? ok(b) : true);
  }

  /** The pointer moves with nothing held: the ghost follows it, but over a building, which a click would pick. */
  function hover(x: number, y: number) {
    if (s.tool !== 'building') return;
    showGhost(buildingAt(x, y) ? null : ghostAt(x, y));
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

  function down(e: PointerEvent, x: number, y: number) {
    const st = useEditor.getState();
    const hit = buildingAt(x, y);
    if (hit) {
      // (picked; held and moved, it is carried: all of one drag is one step of the history)
      st.set({ building: { area: hit.area, id: hit.b.id }, buildingShape: { w: hit.b.w, d: hit.b.d, rot: hit.b.rot, storeys: hit.b.storeys, roof: hit.b.roof, cover: hit.b.cover } });
      showGhost(null);
      const off: [number, number] = [x - hit.b.x, y - hit.b.y];
      const key = `move-${hit.b.id}-${Date.now()}`;
      let moved = false;
      s.drag = {
        kind: 'building',
        move: (ev, mx, my) => {
          if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
          moved = true;
          updateBuilding(hit.area, hit.b.id, { x: mx - off[0], y: my - off[1] }, key);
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
        drawn = { ...ghostAt((x + mx) / 2, (y + my) / 2), w: Math.hypot(dx, dy), rot: Math.atan2(dy, dx) };
        showGhost(drawn);
        editor.requestRender();
      },
      end: () => {
        const b = drawn ?? ghostAt(x, y);
        showGhost(null);
        const area = placeFor(b.x, b.y);
        if (!area) return;
        const { id: _ghost, x: bx, y: by, ...shape } = b;
        const id = addBuilding(area, { x: bx, y: by }, shape);
        // (a drawn one's length and turn are the next one's too)
        useEditor.getState().set({ building: { area, id }, buildingShape: { ...st.buildingShape, w: shape.w, rot: shape.rot } });
      },
    };
  }

  /** The building picked is marked on the map; picked no more when the tool is put down or the building goes. */
  function mark() {
    layer()?.setPicked(pickedBuilding()?.b ?? null);
  }
  useEditor.subscribe((st, was) => {
    if (st.building !== was.building) mark();
    if (st.tool !== was.tool && was.tool === 'building') {
      showGhost(null);
      if (st.building) st.set({ building: null });
    }
    // (the options changed: the ghost is of the new shape when the pointer next moves)
  });
  useDoc.subscribe((d, was) => {
    if (d.doc.areas !== was.doc.areas) mark();
  });

  return { hover, down, leave };
}

export type BuildingTool = ReturnType<typeof buildingTool>;
