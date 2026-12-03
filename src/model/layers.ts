import type { MapDocument, PathFeature, SystemLayerId } from './types';

/*
 * The lines of the map and the layers they lie on. Rivers, roads and borders are all lines
 * (paths) of the document, and each kind has a layer of its own to be shown, hidden and locked
 * by: a road is not hidden with the rivers, nor taken up when only the rivers were meant.
 */

/** The layer a line lies on: a river on the rivers', a road on the roads', a border on the territories'. */
export const pathLayerOf = (kind: PathFeature['kind']): SystemLayerId => (kind === 'river' ? 'paths' : kind === 'road' ? 'roads' : 'territories');

/** Whether a line is on the map to be seen: not hidden itself, on a layer that is shown. */
export const pathShown = (doc: Pick<MapDocument, 'systemLayers'>, p: PathFeature): boolean => !p.hidden && doc.systemLayers[pathLayerOf(p.kind)].visible;

/** Whether a line may be taken up, changed or removed: seen, and neither it nor its layer locked. */
export const pathOpen = (doc: Pick<MapDocument, 'systemLayers'>, p: PathFeature): boolean => pathShown(doc, p) && !p.locked && !doc.systemLayers[pathLayerOf(p.kind)].locked;
