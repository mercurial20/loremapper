/*
 * The device the app is on, as the app needs to know it: is it worked by a finger, and how wide is
 * the window.
 *
 * It is told by two things only, and both can change while the page is open (a folding phone is
 * opened, a tablet is turned, a mouse is plugged in), so nothing may read them once and keep them:
 *
 *   touch   the main pointer is a finger: no hover, no keys to hold, buttons the size of a fingertip
 *   size    narrow (a phone), medium (an open folding phone, a small tablet, a tablet held upright)
 *           or wide (a tablet on its side, a computer)
 *
 * From the two follows the layout: `compact`, where the map has the whole window and the panels
 * lie over it. A phone's window is always so; a wider one only under a finger, where a panel
 * beside the map would leave too little of it to touch. A computer's window of the same width
 * keeps its panels beside the map, as it always had them.
 *
 * All three are also written on the page's root (`data-touch`, `data-size`, `data-compact`), so
 * the stylesheets follow them, and `?touch=1` or `?touch=0` in the address says which the device is, to try either on
 * any machine.
 */

export type DeviceSize = 'narrow' | 'medium' | 'wide';

export interface Device {
  touch: boolean;
  size: DeviceSize;
  /** The map has the whole window, the panels lie over it. */
  compact: boolean;
}

/** Below this width a window is a phone's. */
export const NARROW_BELOW = 640;
/** Below this width the panels do not fit beside the map. */
export const WIDE_FROM = 1000;

/**
 * The size a window is: by its width, and under a finger by its shorter side too, for a phone
 * held on its side is a phone still (wide enough for a tablet's layout, and too low for it).
 */
export function sizeOf(width: number, height = Infinity, touch = false): DeviceSize {
  if (width < NARROW_BELOW || (touch && height < NARROW_BELOW)) return 'narrow';
  return width < WIDE_FROM ? 'medium' : 'wide';
}

/** Whether a window of this size, worked so, is laid out compactly. */
export function compactOf(touch: boolean, size: DeviceSize): boolean {
  return size === 'narrow' || (touch && size !== 'wide');
}

/** What the address says of touch, if it says anything. */
function touchInAddress(): boolean | null {
  try {
    const q = new URLSearchParams(location.search).get('touch');
    return q === null ? null : q !== '0';
  } catch {
    return null;
  }
}

function read(): Device {
  if (typeof window === 'undefined' || typeof matchMedia !== 'function') return { touch: false, size: 'wide', compact: false };
  const touch = touchInAddress() ?? matchMedia('(hover: none) and (pointer: coarse)').matches;
  const size = sizeOf(window.innerWidth, window.innerHeight, touch);
  return { touch, size, compact: compactOf(touch, size) };
}

let now: Device = read();
const watchers = new Set<() => void>();

function mark() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.toggleAttribute('data-touch', now.touch);
  root.dataset.size = now.size;
  root.toggleAttribute('data-compact', now.compact);
}

function check() {
  const next = read();
  if (next.touch === now.touch && next.size === now.size) return;
  now = next;
  mark();
  for (const w of watchers) w();
}

if (typeof window !== 'undefined' && typeof matchMedia === 'function') {
  mark();
  window.addEventListener('resize', check);
  matchMedia('(hover: none) and (pointer: coarse)').addEventListener?.('change', check);
}

/**
 * Whether the device is taken to have little memory: one worked by a finger when the page opened,
 * a phone or a tablet. There the system closes a page that takes too much, without a word, and
 * well before a computer would feel it; so what is only kept to save time (undo steps, drawn
 * tiles, far land in a 3D view) is kept in less. Told once: a budget does not change under a map
 * that is open.
 */
export const LITTLE_MEMORY: boolean = now.touch;

/**
 * Whether this is an iPhone's or iPad's browser with the page not opened from the Home Screen.
 * Safari deletes what a site has kept when it is not visited for seven days; a page added to the
 * Home Screen is kept as an app's is. The maps live in the browser, so there it is worth saying.
 */
export function wantsHomeScreen(nav: { userAgent: string; platform?: string; maxTouchPoints?: number; standalone?: boolean }, standaloneDisplay: boolean): boolean {
  // (an iPad says it is a Mac, and is told from one by its touch screen)
  const apple = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
  return apple && !nav.standalone && !standaloneDisplay;
}

/** The device as it is now. The same object until something about it changes. */
export const device = (): Device => now;

/** Calls back whenever the device changes; returns what stops it. */
export function watchDevice(changed: () => void): () => void {
  watchers.add(changed);
  return () => watchers.delete(changed);
}
