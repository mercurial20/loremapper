import { uid } from '../core/math';
import { kindOf, isFenceRun, isWall, type Building } from '../model/buildings';
import { fenceAnchor, fenceReach } from '../model/fences';
import { plotsOf } from '../model/plots';
import { anchorAt, sameAnchor, wallStep, type WallAnchor } from '../model/walls';
import { editor } from '../editor/Editor';
import { allBuildings, changeBuildings, placeAt, refusalText, scaleAt, whyNot } from '../editor/buildings';
import { fenceOfKind, track } from '../analytics';
import { t } from '../i18n';
import { useEditor } from '../store/editorStore';
import { snaps } from './reach';
import type { Gesture, Session } from './session';

/** A press that moves less than this (px) is a click. */
const CLICK_PX = 5;

/**
 * The Building tool with a wall in hand: a wall is laid from corner to corner. The first click
 * sets where it begins; each click after lays the wall on to there, in lengths of wall with, if
 * the options say so, a tower at each corner; a click on a tower or a gatehouse, or by the end
 * of a wall, joins the wall to it (Alt: where the pointer is). A drag lays one run, from the
 * press to the release. The wall is done with a click where it last came to, with Enter or with
 * Escape, and of itself when it comes round to where it began. `show`: the ghost of what the
 * next click would lay. A fence is laid the same way, with no towers: it joins the end of another
 * fence and, if fences are drawn to what is near them (EditorState.snap), takes hold of the corners
 * and sides of houses and yards. `placeFor`: the place a point lies in, made if there is none.
 */
export function wallChain(s: Session, show: (list: Building[] | null, ok: boolean) => void, placeFor: (x: number, y: number) => string | null) {
  /** Where the wall has come to, and where it began; how many corners it has had. */
  let from: WallAnchor | null = null;
  let began: WallAnchor | null = null;
  let corners = 0;

  const shape = () => useEditor.getState().buildingShape;
  function anchor(x: number, y: number): WallAnchor {
    const free: WallAnchor = { x, y, joint: null, end: null };
    const sc = scaleAt(y);
    if (!isFenceRun(shape())) return s.alt ? free : anchorAt(x, y, allBuildings(), sc);
    const on = useEditor.getState().snap.fences;
    if (on && s.alt) return free;
    return fenceAnchor(x, y, allBuildings(), Object.values(plotsOf(placeAt(x, y) ?? undefined)), sc, fenceReach(sc.my / editor.zoom), snaps(on, s.alt));
  }
  const towered = () => useEditor.getState().wallTowers && !isFenceRun(shape());

  /** What a click at an anchor would lay, and why it may not be laid (null: it may). */
  function next(to: WallAnchor) {
    const got = wallStep(from!, to, scaleAt(from!.y), shape(), towered(), corners, () => uid('bld-'));
    if (!got) return null;
    let no: { why: NonNullable<ReturnType<typeof whyNot>>; b: Building } | null = null;
    for (const b of got.made) {
      const why = whyNot(
        b,
        got.made.filter((o) => o !== b),
      );
      if (why) {
        no = { why, b };
        break;
      }
    }
    return { ...got, no };
  }

  /** The pointer moves with a wall in hand: the ghost of what a click would lay. */
  function hover(x: number, y: number) {
    const to = anchor(x, y);
    if (!from) {
      // (not begun: the tower the wall would begin with, where it would stand)
      const towers = towered() && !to.joint && !to.end;
      show(towers ? [{ id: 'ghost', x: to.x, y: to.y, ...kindOf('tower')!.shape, kind: 'tower', rot: shape().rot, cover: shape().cover }] : null, true);
      return;
    }
    const got = next(to);
    show(got ? got.made.map((b, i) => ({ ...b, id: `ghost-${i}` })) : null, !got?.no);
  }

  /** A click: the wall begins there, or is laid on to there. */
  function click(x: number, y: number) {
    const to = anchor(x, y);
    const st = useEditor.getState();
    if (!from) {
      if (!placeFor(to.x, to.y)) return;
      from = began = to;
      corners = 0;
      return;
    }
    const got = next(to);
    // (a click where the wall last came to: it is done)
    if (!got) return done();
    if (got.no) {
      st.notify(refusalText(got.no.why, got.no.b), 'error');
      return;
    }
    if (!placeFor(to.x, to.y) || !got.made.every((b) => placeAt(b.x, b.y))) {
      st.notify(isFenceRun(shape()) ? t('A fence is laid in a detail place: this one would run out of it.') : t('A wall is built in a detail place: this one would run out of it.'), 'error');
      return;
    }
    changeBuildings(isFenceRun(shape()) ? t('Lay a fence') : t('Build a wall'), got.made);
    if (!corners) track('building_edit', isFenceRun(shape()) ? { action: 'fence', fence: fenceOfKind(shape().kind) } : { action: 'wall' });
    corners++;
    // (come round to where it began: done)
    if (began && sameAnchor(to, began, scaleAt(to.y)) && corners > 1) return done();
    from = got.next;
  }

  /** A press: a click there; held and moved, a run is laid from the press to the release. */
  function down(e: PointerEvent, x: number, y: number): Gesture {
    click(x, y);
    let last: [number, number] | null = null;
    return {
      kind: 'building',
      move: (ev, mx, my) => {
        if (!last && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < CLICK_PX) return;
        last = [mx, my];
        hover(mx, my);
      },
      end: () => {
        if (last && from) click(...last);
        if (s.pointer.inside) hover(s.pointer.x, s.pointer.y);
      },
    };
  }

  /** The wall is done: the next click begins another. True: one was being laid. */
  function done(): boolean {
    const was = !!from;
    from = began = null;
    corners = 0;
    show(null, true);
    return was;
  }

  return {
    /** Whether a wall or a fence is in hand: the next building is a length of it. */
    active: () => useEditor.getState().buildingMode === 'buildings' && useEditor.getState().buildingInHand && !useEditor.getState().buildingPick.length && (isWall(shape()) || isFenceRun(shape())),
    /** Whether a wall is being laid: begun and not done. */
    laying: () => !!from,
    /** Whether a click at a point would have a fence take hold of something there, and not begin where the pointer is. */
    takesHold: (x: number, y: number) => {
      const to = anchor(x, y);
      return to.x !== x || to.y !== y;
    },
    hover,
    down,
    done,
  };
}
