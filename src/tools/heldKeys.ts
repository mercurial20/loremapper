import { useHeld, type HeldKey } from '../store/held';

/** An event's word for each key that can be lit on the screen. */
const LIT: Record<string, HeldKey> = { shiftKey: 'shift', altKey: 'alt', ctrlKey: 'ctrl' };

/**
 * The event as the tools are to see it: with the keys lit on the screen (store/held.ts) held, as
 * if they were pressed on a keyboard. With none lit it is the event itself.
 */
export function withHeld<E extends MouseEvent>(e: E): E {
  const held = useHeld.getState();
  if (!held.shift && !held.alt && !held.ctrl) return e;
  return new Proxy(e, {
    get(target, key) {
      if (typeof key === 'string' && LIT[key] && held[LIT[key]]) return true;
      // (an event's own fields and methods answer only to the event itself)
      const v = Reflect.get(target, key, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}
