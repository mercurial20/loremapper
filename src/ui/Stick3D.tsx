import { ChevronDown, ChevronUp } from 'lucide-react';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';

/*
 * The stick of a place's 3D view: what the keys W A S D do, for a thumb.
 *
 * It holds the view's own keys down for as long as the thumb leans that way (PlaceRenderer3D reads
 * them each frame), so walking and flying are the keyboard's, not a second way of moving: forward,
 * back, left and right, two at once on a diagonal, and the faster pace (Shift) when the stick is
 * pushed to its edge. A flight has two more buttons, up and down (Space and C).
 */

/** Where the stick's top comes to rest, css pixels from its middle. */
const REACH = 38;
/** Leaning less than this far is standing still. */
const DEAD = 12;
/** Pushed this far out, the pace is the faster one. */
const FAST = REACH * 0.92;

const WAYS = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft'] as const;

/** The pointer stays the element's while it is down, wherever the thumb slides. */
function capture(e: ReactPointerEvent<HTMLElement>) {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    // (a pointer the browser has already let go of cannot be held: its moves still come while it is over the stick)
  }
}

/** The keys a lean of the stick holds down. */
export function keysOfLean(dx: number, dy: number): string[] {
  const far = Math.hypot(dx, dy);
  if (far < DEAD) return [];
  const keys: string[] = [];
  // (a way is held when the lean has more than a third of itself in it: so the diagonals are wide enough to find)
  if (dy < -far * 0.38) keys.push('KeyW');
  if (dy > far * 0.38) keys.push('KeyS');
  if (dx < -far * 0.38) keys.push('KeyA');
  if (dx > far * 0.38) keys.push('KeyD');
  if (far >= FAST) keys.push('ShiftLeft');
  return keys;
}

export function Stick3D({ setKey, fly }: { setKey(code: string, down: boolean): void; fly: boolean }) {
  const { t } = useTranslation();
  const top = useRef<HTMLSpanElement>(null);
  const from = useRef<{ id: number; x: number; y: number } | null>(null);

  const hold = (keys: string[]) => {
    for (const k of WAYS) setKey(k, keys.includes(k));
  };
  const lean = (dx: number, dy: number) => {
    const far = Math.hypot(dx, dy);
    const k = far > REACH ? REACH / far : 1;
    if (top.current) top.current.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    hold(keysOfLean(dx * k, dy * k));
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    capture(e);
    track('touch', { action: 'stick' });
    const r = e.currentTarget.getBoundingClientRect();
    from.current = { id: e.pointerId, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    lean(e.clientX - from.current.x, e.clientY - from.current.y);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (from.current?.id === e.pointerId) lean(e.clientX - from.current.x, e.clientY - from.current.y);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (from.current?.id !== e.pointerId) return;
    from.current = null;
    lean(0, 0);
  };
  // (the view closed with the thumb still on the stick: nothing stays held)
  useEffect(() => () => WAYS.forEach((k) => setKey(k, false)), [setKey]);

  /** A button that holds one key while it is pressed. */
  const key = (code: string, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      className="stick-key"
      aria-label={label}
      onPointerDown={(e) => {
        capture(e);
        setKey(code, true);
      }}
      onPointerUp={() => setKey(code, false)}
      onPointerCancel={() => setKey(code, false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {icon}
    </button>
  );

  return (
    <>
      <div className="stick" role="application" aria-label={t('Move the view')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <span className="stick-top" ref={top} />
      </div>
      {fly && (
        <div className="stick-rise">
          {key('Space', t('Fly up'), <ChevronUp size={22} />)}
          {key('KeyC', t('Fly down'), <ChevronDown size={22} />)}
        </div>
      )}
    </>
  );
}
