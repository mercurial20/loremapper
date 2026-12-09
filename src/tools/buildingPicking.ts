import { buildingsOf, type Building } from '../model/buildings';
import { track } from '../analytics';
import { whyNot } from '../editor/buildings';
import { mayStand, movePicked, pickedBuildings, type Picked } from '../editor/buildingPick';
import { editor } from '../editor/Editor';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { Gesture, Session } from './session';

/** A press that moves less than this (px) is a click. */
const CLICK_PX = 5;

/**
 * The Building tool, and Select in a detail place, at work on what stands: picking buildings and moving them. A press on a
 * building picks it alone (Shift: adds it to those picked, or takes it out of them), and what was
 * in hand is put down (see EditorState.buildingInHand); held and
 * moved, it is carried, and where several are picked all of them with it, each keeping its
 * place among the rest. Ctrl or Cmd + drag draws a frame: the buildings whose middles lie in it
 * are picked (Shift: added to those picked). One carried takes its place as one placed does
 * (`settled`: drawn to a road or a neighbour); several are carried as they are. What is carried
 * stays where it last could stand; the plots that are a house's own go with it (see
 * patchBuildings). All of one drag is one step of the history.
 */
export function buildingPicking(s: Session, settled: (b: Building, x: number, y: number) => Building) {
  const refOf = (p: Picked) => ({ area: p.area, id: p.b.id });

  /** A press on a building. `toggle`: a click on the one building picked lets go of it (as Select lets go of what it has picked). */
  function press(e: PointerEvent, x: number, y: number, hit: Picked, toggle = false): Gesture {
    const st = useEditor.getState();
    const mine = st.buildingPick.some((r) => r.id === hit.b.id);
    if (e.shiftKey) {
      st.set({ buildingPick: mine ? st.buildingPick.filter((r) => r.id !== hit.b.id) : [...st.buildingPick, refOf(hit)], buildingInHand: false });
      return { kind: 'building' };
    }
    // (what was in hand is put down: the options are now the picked one's, and a click on open ground lets go of it)
    const alone = () => st.set({ buildingPick: [refOf(hit)], buildingInHand: false });
    if (!mine) alone();
    const group = pickedBuildings();
    const off: [number, number] = [x - hit.b.x, y - hit.b.y];
    const key = `move-${hit.b.id}-${Date.now()}`;
    let moved = false;
    return {
      kind: 'building',
      move: (ev, mx, my) => {
        if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
        if (group.length === 1) {
          const to = settled({ ...hit.b, x: mx - off[0], y: my - off[1] }, mx, my);
          if (whyNot(to)) return;
          movePicked([{ ...refOf(hit), x: to.x, y: to.y, rot: to.rot }], key);
        } else {
          const to = group.map((p) => ({ ...refOf(p), x: p.b.x + mx - x, y: p.b.y + my - y }));
          if (mayStand(group.map((p, i) => ({ ...p.b, x: to[i].x, y: to[i].y })))) return;
          movePicked(to, key);
        }
        moved = true;
      },
      end: () => {
        if (moved && group.length > 1) track('building_edit', { action: 'group_move' });
        // (a click on one of several picked: it alone is picked; on the one picked, with Select, it is let go of)
        if (!moved && mine && group.length > 1) alone();
        else if (!moved && mine && toggle) useEditor.getState().set({ buildingPick: [] });
      },
    };
  }

  /** Ctrl or Cmd + drag: a frame is drawn, and the buildings whose middles lie in it are picked. */
  function frame(e: PointerEvent, x: number, y: number): Gesture {
    const kept = e.shiftKey ? useEditor.getState().buildingPick : [];
    return {
      kind: 'marquee',
      move: (_ev, mx, my) => {
        s.overlay().set({ marquee: { x0: x, y0: y, x1: mx, y1: my } });
        editor.requestRender();
      },
      end: () => {
        const m = s.overlay().state.marquee;
        s.overlay().set({ marquee: null });
        editor.requestRender();
        if (!m) return;
        const [x0, x1] = [Math.min(m.x0, m.x1), Math.max(m.x0, m.x1)];
        const [y0, y1] = [Math.min(m.y0, m.y1), Math.max(m.y0, m.y1)];
        const have = new Set(kept.map((r) => r.id));
        const within: Picked[] = [];
        for (const a of Object.values(useDoc.getState().doc.areas))
          for (const b of Object.values(buildingsOf(a))) if (b.x >= x0 && b.x <= x1 && b.y >= y0 && b.y <= y1 && !have.has(b.id)) within.push({ area: a.id, b });
        const pick = [...kept, ...within.map(refOf)];
        useEditor.getState().set({ buildingPick: pick, ...(pick.length ? { buildingInHand: false } : {}) });
        if (pick.length > 1) track('building_edit', { action: 'frame' });
      },
    };
  }

  return { press, frame };
}
