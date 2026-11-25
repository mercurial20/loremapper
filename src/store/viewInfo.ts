import { create } from 'zustand';

/** Camera readout for the status bar & scale bar (updated at most once a frame). */
export interface ViewInfo {
  zoom: number;
  centerX: number;
  centerY: number;
  viewW: number;
  viewH: number;
}
export const useViewInfo = create<ViewInfo>(() => ({ zoom: 1, centerX: 0, centerY: 0, viewW: 1, viewH: 1 }));
