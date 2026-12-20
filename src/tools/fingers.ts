/*
 * Fingers on the map of an editor.
 *
 * A mouse has a button for the tool and others for moving the map; a finger has neither. So, on
 * both kinds of map:
 *
 *   one finger    works the tool in hand, as the mouse's main button would
 *   two fingers   move the map and scale it, whatever the tool
 *   a pen         works the tool; once a pen has been used, a finger only moves the map, so the
 *                 hand may rest on the screen while it draws
 *
 * With some tools a finger dragged over the map is not the tool's: Select moves only what is
 * already picked, and a distance is measured by taps. There a tap is the tool's and a drag moves
 * the map, as a hand expects (FingerTarget.drags).
 *
 * A finger's press is not given to the tool at once: two fingers never land together, and the
 * first would leave a dab of paint before the second came. The press waits a moment, or for the
 * finger to move, or to lift (a tap); if the second finger comes first, the tool never hears of
 * it. A press the tool has already begun when the second finger lands is given up.
 *
 * This module knows nothing of either map: what a press does and how the map is moved are told
 * to it (FingerTarget).
 */

export interface FingerTarget {
  /** The tool's press, the pointer's moves while it is held, and its release: what the mouse's main button does. */
  press(e: PointerEvent): void;
  move(e: PointerEvent): void;
  release(e: PointerEvent): void;
  /** Whether a finger dragged from this press works the tool; false: it moves the map, and only a tap there is the tool's. */
  drags(e: PointerEvent): boolean;
  /** A second finger landed while the tool's press was held: the press is over, undone where the tool can undo it. */
  giveUp(e: PointerEvent): void;
  /** The map moved by this many pixels of the screen. */
  pan(dx: number, dy: number): void;
  /** The map scaled by `k` (over 1: nearer) about a point of the canvas. */
  zoom(k: number, sx: number, sy: number): void;
  /** Two fingers are on the map (told as the second lands). */
  two?(): void;
}

/** How long a finger's press waits for a second finger, ms. */
const WAIT_MS = 120;
/** A finger that has moved this far is drawing, not waiting, css pixels. */
const MOVED_PX = 7;

type Mode = 'waiting' | 'tool' | 'view';

export function fingers(canvas: HTMLElement, to: FingerTarget) {
  /** The fingers down, by pointer, where each was last. */
  const down = new Map<number, { x: number; y: number }>();
  let mode: Mode | null = null;
  /** The press not yet given to the tool, and the clock that will give it. */
  let held: PointerEvent | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let penUsed = false;

  /** The first two fingers: how far apart, and the point between them. */
  function span() {
    const [a, b] = [...down.values()];
    return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  }
  let was: ReturnType<typeof span> | null = null;

  /** The waiting press goes to the tool; `tap`: it was let go of where it was made. A drag that is not the tool's moves the map. */
  function begin(tap = false) {
    clearTimeout(timer);
    const e = held;
    if (!e || mode !== 'waiting') return;
    if (!tap && !to.drags(e)) {
      // (still a tap if the finger lifts where it is; a drag once it moves)
      if (!moving) return;
      held = null;
      mode = 'view';
      return;
    }
    held = null;
    mode = 'tool';
    to.press(e);
  }
  /** The waiting finger has moved off its place. */
  let moving = false;

  /** True: the event was a finger's and is dealt with here; false: it is a mouse's or a pen's, for the caller. */
  function pointerDown(e: PointerEvent): boolean {
    if (e.pointerType === 'pen') penUsed = true;
    if (e.pointerType !== 'touch') return false;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size === 1) {
      // (with a pen about, a finger moves the map)
      if (penUsed) mode = 'view';
      else {
        mode = 'waiting';
        held = e;
        moving = false;
        timer = setTimeout(begin, WAIT_MS);
      }
      return true;
    }
    if (mode === 'waiting') {
      clearTimeout(timer);
      held = null;
    } else if (mode === 'tool') to.giveUp(e);
    mode = 'view';
    was = span();
    to.two?.();
    return true;
  }

  function pointerMove(e: PointerEvent): boolean {
    const last = down.get(e.pointerId);
    if (!last) return false;
    if (mode === 'waiting' && held && Math.hypot(e.clientX - held.clientX, e.clientY - held.clientY) >= MOVED_PX) {
      moving = true;
      begin();
    }
    if (mode === 'tool') to.move(e);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode !== 'view') return true;
    if (down.size >= 2) {
      const now = span();
      const r = canvas.getBoundingClientRect();
      if (was) {
        to.pan(now.mx - was.mx, now.my - was.my);
        to.zoom(now.dist / was.dist, now.mx - r.left, now.my - r.top);
      }
      was = now;
    } else to.pan(e.clientX - last.x, e.clientY - last.y);
    return true;
  }

  function pointerUp(e: PointerEvent): boolean {
    if (!down.delete(e.pointerId)) return false;
    // (a tap: pressed and let go of before the wait was over)
    if (mode === 'waiting') begin(true);
    if (mode === 'tool') to.release(e);
    was = down.size >= 2 ? span() : null;
    if (!down.size) mode = null;
    return true;
  }

  return { pointerDown, pointerMove, pointerUp };
}

export type Fingers = ReturnType<typeof fingers>;
