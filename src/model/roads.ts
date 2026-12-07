import type { PathFeature, RoadClass, RoadSurface } from './types';

/**
 * Roads at their true size. A road has a class, a true width and a surface; its `width`, `style`
 * and `color` stay how its line is drawn from afar. From afar a road is a line no thicker on
 * screen than its class allows; close up, once its true width is a few pixels, the line gives way
 * to the road itself, as wide as it is, paved as it is.
 */

/** How wide a road of each class is unless set otherwise, metres. */
export const ROAD_CLASS_M: Record<RoadClass, number> = { trail: 3, road: 6, highway: 12 };
/** The widest a road may be set, metres. */
export const ROAD_MAX_M = 40;
/** The narrowest, metres. */
export const ROAD_MIN_M = 1;
/** How thick a road's line may be on screen at most, px, by class. */
export const ROAD_MAX_PX: Record<RoadClass, number> = { trail: 1.6, road: 2.6, highway: 4 };
/** The thinnest a line is drawn, px (as before). */
export const ROAD_MIN_PX = 1.2;
/**
 * How far out a class still shows, in metres of ground per screen pixel; past it the line fades out
 * over a doubling. (Roads and highways always show: the roads of maps made before classes stay.)
 */
export const ROAD_SHOW_M_PER_PX: Record<RoadClass, number> = { trail: 400, road: Infinity, highway: Infinity };
/** The true width on screen (px) over which the line gives way to the road itself. */
export const SURFACE_FROM_PX = 3;
export const SURFACE_FULL_PX = 6;

export const roadClass = (p: Pick<PathFeature, 'roadClass'>): RoadClass => p.roadClass ?? 'road';
export const roadSurface = (p: Pick<PathFeature, 'surface'>): RoadSurface => p.surface ?? 'stone';
export const roadWidthM = (p: Pick<PathFeature, 'roadClass' | 'widthM'>): number => Math.min(ROAD_MAX_M, Math.max(ROAD_MIN_M, p.widthM ?? ROAD_CLASS_M[roadClass(p)]));

/**
 * Which of two roads is the greater, where one is drawn over the other: by class, and within a
 * class by true width. A lane that meets a highway ends at the highway's side.
 */
export const roadRank = (p: Pick<PathFeature, 'roadClass' | 'widthM'>): number => ({ trail: 0, road: 1, highway: 2 })[roadClass(p)] * 1000 + roadWidthM(p);

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How a road is drawn at a zoom: its line's width (world cells) and how much it shows (0 … 1), its
 * true width (world cells), and how far the line has given way to the road itself (0 … 1).
 */
export function roadLook(p: PathFeature, zoom: number, kmPerCell: number): { line: number; alpha: number; real: number; surface: number } {
  const c = roadClass(p);
  const px = 1 / zoom;
  const line = Math.min(Math.max(p.width, ROAD_MIN_PX * px), ROAD_MAX_PX[c] * px);
  const mPerPx = (kmPerCell * 1000) / zoom;
  const far = ROAD_SHOW_M_PER_PX[c];
  const alpha = far === Infinity ? 1 : 1 - smooth(far, far * 2, mPerPx);
  const real = roadWidthM(p) / 1000 / kmPerCell;
  return { line, alpha, real, surface: smooth(SURFACE_FROM_PX, SURFACE_FULL_PX, real * zoom) };
}
