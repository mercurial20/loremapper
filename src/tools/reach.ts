/* How near the pointer must be for a press or a line's end to count, in screen pixels. */

/** How close to a source (screen px) a press picks it. */
export const SOURCE_HIT_PX = 12;

/** How close to a crest (screen px) a new line's end joins it. */
export const CREST_SNAP_PX = 14;
/** How close to a building (screen px) a click picks it: a house a few pixels across is hard to hit. */
export const BUILDING_PICK_PX = 6;
/** How close to a guide (screen px) a road laid straight is drawn to it, and how far about the pointer roads lead the guides at the least. */
export const GUIDE_PX = 10;
export const GUIDE_REACH_PX = 160;
/** How close to another road (screen px) a road's point stands on it. */
export const ROAD_SNAP_PX = 12;
/** How close to a shore or another river (screen px) a river's end snaps to it. */
export const RIVER_SNAP_PX = 24;
/** The snapping distance in world cells at a zoom: the screen distance, kept to 3 … 15 cells. */
export const riverSnapRadius = (zoom: number) => Math.min(15, Math.max(3, RIVER_SNAP_PX / zoom));

/** Whether a point put down is drawn to what is near it: as the switch is set (`on`), Alt held doing the other way. */
export const snaps = (on: boolean, alt: boolean) => on !== alt;
