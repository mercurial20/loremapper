import type { Geo } from '../core/geo';
import { formatLatLon, formatPosition, type Units } from '../core/units';

/** Where a world point is: latitude/longitude on planets, km (or mi) from the corner on flat maps. */
export function formatPlace(geo: Geo, x: number, y: number, units: Units): string {
  return geo.flat ? formatPosition(...geo.posKm(x, y), units) : formatLatLon(geo.lat(y), geo.lon(x));
}
