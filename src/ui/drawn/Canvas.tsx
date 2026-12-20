import { useEffect, useRef } from 'react';
import { track } from '../../analytics';
import { countTool } from '../../editor/drawn/counted';
import { session } from '../../editor/drawn/session';
import { goesRound, nearestTurn, onSheet } from '../../model/drawn/around';
import { useDrawn, type DrawnTool } from '../../store/drawn';
import { useHeld } from '../../store/held';
import type { At } from '../../tools/drawn/tool';
import { fingers } from '../../tools/fingers';
import { resizeHand, toolNow } from '../../tools/drawn/tools';

const CURSOR: Partial<Record<DrawnTool, string>> = { select: 'default', pan: 'grab' };

/** The map itself, and the pointer over it: the tool in hand, or the map moved with the middle button or Space. */
export function Canvas({ id, onMissing }: { id: string; onMissing: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tool = useDrawn((s) => s.tool);
  const look = useDrawn((s) => s.look);
  useEffect(() => {
    const el = ref.current!;
    void session.open(id, el).then((ok) => !ok && onMissing());
    let moving: { x: number; y: number } | null = null;
    let drawing = false;
    let space = false;
    /** East of where the pointer was told to be last. */
    let before: number | undefined;
    const at = (e: MouseEvent): At => {
      const r = el.getBoundingClientRect();
      const sx = e.clientX - r.left;
      const sy = e.clientY - r.top;
      let [x, y] = session.stage?.toMap(sx, sy) ?? [0, 0];
      const { doc, line } = useDrawn.getState();
      if (doc && goesRound(doc)) {
        // (a stroke or a line that goes over a planet's edge goes on from where it was; all else is told as the sheet has it)
        const last = drawing ? before : line?.[line.length - 1]?.[0];
        x = last === undefined ? onSheet(doc, x) : nearestTurn(doc, x, last);
        before = x;
      }
      // (on a touch screen the keys are buttons on the map: see store/held.ts)
      const held = useHeld.getState();
      return { x, y, sx, sy, shift: e.shiftKey || held.shift, alt: e.altKey || held.alt, ctrl: e.ctrlKey || e.metaKey || held.ctrl };
    };
    const down = (e: PointerEvent) => {
      const st = session.stage;
      if (!st || !useDrawn.getState().doc) return;
      (document.activeElement as HTMLElement | null)?.blur?.();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // (a pointer the browser has already let go of cannot be held: its moves still come while it is over the map)
      }
      // (a finger's press is the tool's only once it is plain that it is not the first of two: see tools/fingers.ts)
      if (touch.pointerDown(e)) return;
      if (e.button === 1 || e.button === 2 || space) {
        moving = { x: e.clientX, y: e.clientY };
        el.style.cursor = 'grabbing';
        return;
      }
      if (e.button) return;
      pressed(e);
    };
    /** The main press, as a mouse makes it: the tool in hand begins what it does. */
    const pressed = (e: PointerEvent) => {
      const st = session.stage;
      if (!st) return;
      drawing = true;
      countTool(useDrawn.getState().tool);
      toolNow().down?.(at(e), st);
    };
    const move = (e: PointerEvent) => {
      if (!session.stage) return;
      if (touch.pointerMove(e)) return;
      moved(e);
    };
    const moved = (e: PointerEvent) => {
      const st = session.stage;
      if (!st) return;
      const a = at(e);
      st.pointer = [a.sx, a.sy];
      st.invalidate();
      useDrawn.setState({ cursor: [a.x, a.y] });
      if (moving) {
        st.pan(e.clientX - moving.x, e.clientY - moving.y);
        moving = { x: e.clientX, y: e.clientY };
      } else if (drawing) {
        // (every place the pointer passed, not only the last: a quick stroke stays round)
        const all = e.getCoalescedEvents?.() ?? [];
        const t = toolNow();
        for (const q of all.length > 1 ? all : [e]) t.drag?.(at(q), st);
      } else if (e.pointerType !== 'touch') toolNow().hover?.(a, st);
    };
    const up = (e: PointerEvent) => {
      if (touch.pointerUp(e)) return;
      released(e);
    };
    const released = (e: PointerEvent) => {
      const st = session.stage;
      if (moving) {
        moving = null;
        el.style.cursor = '';
        return;
      }
      if (!drawing || !st) return;
      drawing = false;
      toolNow().up?.(at(e), st);
    };
    const touch = fingers(el, {
      drags: (e) => (session.stage ? (toolNow().holds?.(at(e), session.stage) ?? true) : true),
      press: pressed,
      move: moved,
      // (a finger lifted is nowhere: no line runs on to where it was, no brush stands there)
      release(e) {
        released(e);
        leave();
      },
      // (a second finger: the map is moved and scaled, and what the first began is dropped)
      giveUp() {
        if (drawing) useDrawn.getState().cancel();
        drawing = false;
      },
      pan: (dx, dy) => session.stage?.pan(dx, dy),
      zoom: (k, sx, sy) => session.stage?.zoom(1 / k, sx, sy, false),
      two: () => track('touch', { action: 'two_fingers' }),
    });
    const leave = () => {
      if (!session.stage) return;
      session.stage.pointer = null;
      toolNow().leave?.();
      session.stage.invalidate();
      useDrawn.setState({ cursor: null });
    };
    const twice = (e: MouseEvent) => session.stage && toolNow().twice?.(at(e), session.stage);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // (with Shift it turns what is in hand; the system may tell such a wheel as one that goes sideways)
      if (e.shiftKey && toolNow().wheel?.(e.deltaY || e.deltaX)) return;
      if (e.altKey && resizeHand(Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * 0.003))) return;
      const r = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 30 : 1;
      // (a pinch on a trackpad comes as a wheel with Ctrl, in small steps)
      const k = Math.exp(Math.max(-240, Math.min(240, e.deltaY * unit)) * (e.ctrlKey ? 0.011 : 0.0022));
      session.stage?.zoom(k, e.clientX - r.left, e.clientY - r.top, !e.ctrlKey);
    };
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement)?.closest?.('input,textarea,select,button')) return;
      e.preventDefault();
      space = e.type === 'keydown';
      el.style.cursor = space ? 'grab' : '';
    };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('dblclick', twice);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('contextmenu', menu);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('dblclick', twice);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', menu);
      session.close();
    };
    // (the map is opened once; another map is another page)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return (
    <div className="map-host">
      <canvas ref={ref} style={{ cursor: look ?? CURSOR[tool] ?? 'crosshair', touchAction: 'none' }} />
    </div>
  );
}
