import { create } from 'zustand';

/*
 * The keys held while the pointer works: Shift, Alt, Ctrl.
 *
 * A tool asks what is held to know what a press means (Shift adds to what is picked, Alt takes a
 * point away). A finger has no keys to hold, so on a touch screen the same keys are buttons on the
 * map that stay lit until pressed again (ui/MapKeys.tsx). A tool is told of both alike: the
 * keyboard's keys, or these (tools/heldKeys.ts, and the drawn map's canvas).
 */

export type HeldKey = 'shift' | 'alt' | 'ctrl';

interface Held extends Record<HeldKey, boolean> {
  toggle(key: HeldKey): void;
  /** Let go of them all (the tool in hand changed). */
  clear(): void;
}

export const useHeld = create<Held>((set, get) => ({
  shift: false,
  alt: false,
  ctrl: false,
  toggle: (key) => set({ [key]: !get()[key] } as Pick<Held, HeldKey>),
  clear: () => (get().shift || get().alt || get().ctrl) && set({ shift: false, alt: false, ctrl: false }),
}));
