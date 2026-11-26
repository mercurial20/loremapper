import { useEditor } from '../../store/editorStore';
import type { Geography, RegionInfo } from '../../terrain/geography';
import type { GeographyRequest } from '../../terrain/geography.worker';
import { editor } from '../Editor';
import { asksWhatIsHere, joinedOf, setOutline } from './inspect';

/**
 * Landmasses and water bodies of the current map, measured in a worker and
 * cached until the terrain or the sea level changes.
 */
export let current: { geo: Geography; revision: string; sea: number; model: unknown } | null = null;
let pending: { revision: string; promise: Promise<Geography | null> } | null = null;

/** What the measurement depends on: the ground and the lakes on it. */
const revisionOf = (m: { revision: { height: number; lake: number } }) => `${m.revision.height}:${m.revision.lake}`;

export function resetGeography() {
  current = null;
  pending = null;
  useEditor.getState().set({ geography: null, inspect: null });
  if (editor.layers) setOutline(null);
}

/** The latest measurement if it still matches the terrain. */
export function freshGeography(): Geography | null {
  const m = editor.model;
  if (!m || !current || current.model !== m || current.revision !== revisionOf(m) || current.sea !== m.seaLevel) return null;
  return current.geo;
}

/** Measure the map (or reuse the last measurement). */
export function ensureGeography(): Promise<Geography | null> {
  const model = editor.model;
  if (!model) return Promise.resolve(null);
  const fresh = freshGeography();
  if (fresh) return Promise.resolve(fresh);
  const revision = revisionOf(model);
  if (pending && pending.revision === revision) return pending.promise;
  useEditor.getState().set({ geoBusy: true });
  const sea = model.seaLevel;
  const promise = new Promise<Geography | null>((resolve) => {
    const w = new Worker(new URL('../../terrain/geography.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Geography>) => {
      w.terminate();
      resolve(e.data);
    };
    w.onerror = () => {
      w.terminate();
      resolve(null);
    };
    const g = model.height;
    const tiles = [...g.tiles.entries()].map(([k, data]) => ({ tx: k % g.NX, ty: Math.floor(k / g.NX), data: data as Float32Array }));
    const lg = model.lake;
    const lakeTiles = [...lg.tiles.entries()].map(([k, data]) => ({ tx: k % lg.NX, ty: Math.floor(k / lg.NX), data }));
    const req: GeographyRequest = {
      tiles,
      lakeTiles,
      tileSize: g.TS,
      defaultHeight: g.defaultValue,
      W: model.W,
      H: model.H,
      surface: model.geo.flat ? { kind: 'flat', cellKm: model.geo.cellKm } : { kind: 'planet', radiusKm: model.planet.radiusKm },
      seaLevel: sea,
    };
    // tiles are copied by structured clone (a fast memory copy); the editor keeps its own
    w.postMessage(req);
  }).then((geo) => {
    if (pending?.revision !== revision || editor.model !== model) return geo;
    pending = null;
    if (geo) {
      current = { geo, revision, sea, model };
      publish(geo);
    }
    useEditor.getState().set({ geoBusy: false });
    return geo;
  });
  pending = { revision, promise };
  return promise;
}

/**
 * Re-measure after terrain edits while something shows the results — or
 * ahead of time while the Info tool is active, so hover and click answer at once.
 */
export function refreshGeographyIfShown() {
  const st = useEditor.getState();
  if (st.inspect || st.geoListOpen || asksWhatIsHere(st)) void ensureGeography();
}

function publish(g: Geography) {
  const st = useEditor.getState();
  let inspect = st.inspect;
  const lake = st.selectedLake;
  if (lake) {
    // a selected lake shows as its water body (with its name, size and shore)
    const r = regionAt(g, lake[0] + 0.5, lake[1] + 0.5);
    inspect = r && !r.land && r.level !== undefined ? { land: false, id: r.id, anchorX: lake[0] + 0.5, anchorY: lake[1] + 0.5 } : null;
  } else if (inspect) {
    // find the inspected region again from its anchor
    const r = regionAt(g, inspect.anchorX, inspect.anchorY);
    inspect = r && r.land === inspect.land ? { ...inspect, id: r.id } : null;
  }
  st.set({ geography: { land: g.land, water: g.water, landKm2: g.landKm2, mapKm2: g.mapKm2 }, inspect });
  const r = inspect ? regionOf(g, inspect.land, inspect.id) : null;
  setOutline(r, r && inspect ? joinedOf(g, inspect) : []);
}

function regionOf(g: Geography, land: boolean, id: number): RegionInfo | null {
  return (land ? g.land[id] : g.water[id]) ?? null;
}

export function regionAt(g: Geography, x: number, y: number): RegionInfo | null {
  const i = ((Math.floor(x) % g.W) + g.W) % g.W;
  const j = Math.min(g.H - 1, Math.max(0, Math.floor(y)));
  const l = g.labels[j * g.W + i];
  return l >= 0 ? g.land[l] : g.water[-l - 1];
}
