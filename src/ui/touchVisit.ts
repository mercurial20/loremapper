import { useEffect, useRef } from 'react';
import { track } from '../analytics';
import { useDevice } from './useDevice';

/** Whether the page was opened from the Home Screen, as an app of its own. */
const installed = (): 'yes' | 'no' => {
  try {
    return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone ? 'yes' : 'no';
  } catch {
    return 'no';
  }
};

/**
 * A visit on a device worked by a finger is counted (`touch` in analytics.ts): that the app was
 * opened there and how wide its window is, and that the window became of another width while open
 * (a fold opened, a tablet turned). Never the device itself.
 */
export function useTouchVisit() {
  const { touch, size } = useDevice();
  const was = useRef<string | null>(null);
  useEffect(() => {
    if (!touch) return;
    track('touch', was.current === null ? { action: 'open', size, installed: installed() } : { action: 'resized', size });
    was.current = size;
  }, [touch, size]);
}
