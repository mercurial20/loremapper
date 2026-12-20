import { useSyncExternalStore } from 'react';
import { device, watchDevice, type Device } from '../device';

/** The device the app is on (device.ts), followed as it changes: a folding phone opened, a tablet turned. */
export function useDevice(): Device {
  return useSyncExternalStore(watchDevice, device, device);
}
