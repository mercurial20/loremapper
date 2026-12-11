import { track, type EventProps } from '../analytics';
import { uid } from '../core/math';
import { defaultPlanet, type PlanetSettings } from '../core/planet';
import { getLocale, t } from '../i18n';
import { nearestOnCurve, riverCurve, widthForFlow } from '../model/rivers';
import { emptyDocument, type MapDocument, type PathFeature, type PeakAnnotation } from '../model/types';
import { useEditor } from '../store/editorStore';
import type { RealWorld, RealWorldHead } from '../terrain/realWorld';
import type { RealWorldReply } from '../terrain/realWorld.worker';
import { editor } from './Editor';

/*
 * A new map of a region of the real Earth. Its file is fetched only when the region is chosen (see
 * presets/realWorld.ts for which there are), read in a worker, and opened as a map of its own: a
 * plain rectangle, all of it the map maker's to change.
 */

/** The regions' files, where the app is served from. (The number changes with the files, so that none is kept from before.) */
const address = (id: string) => `${import.meta.env.BASE_URL}real-world/${id}.bin?v=1`;

/** Fetch a region's file, told how much of it has come (0..1). */
async function fetchRegion(id: string, onProgress: (share: number) => void): Promise<ArrayBuffer> {
  const failed = () => new Error(t('The map could not be downloaded. Check your connection and try again.'));
  const res = await fetch(address(id)).catch(() => null);
  if (!res?.ok || !res.body) throw failed();
  const total = Number(res.headers.get('content-length')) || 0;
  const parts: Uint8Array[] = [];
  let got = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      if (total) onProgress(Math.min(1, got / total));
    }
  } catch {
    throw failed();
  }
  return new Blob(parts as BlobPart[]).arrayBuffer();
}

function readRegion(file: ArrayBuffer): Promise<RealWorld> {
  const worker = new Worker(new URL('../terrain/realWorld.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<RealWorld>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<RealWorldReply>) => ('ok' in e.data ? resolve(e.data.ok) : reject(new Error(e.data.error)));
    worker.onerror = (e) => reject(new Error(e.message));
    worker.postMessage(file, [file]);
  }).finally(() => worker.terminate());
}

/** The region's rivers as the map's, each as wide as its water makes it, joined to the river it flows into. */
function riversOf(head: RealWorldHead): Record<string, PathFeature> {
  const ids = head.rivers.map(() => uid('path-'));
  const locale = getLocale();
  const { color } = useEditor.getState().pathDefaults.river;
  const curves = new Map<number, [number, number][]>();
  const curveOf = (i: number) => {
    if (!curves.has(i)) curves.set(i, riverCurve(head.rivers[i].points));
    return curves.get(i)!;
  };
  const out: Record<string, PathFeature> = {};
  head.rivers.forEach((r, i) => {
    const points = r.points.map(([x, y]) => [x, y] as [number, number]);
    let outlet: PathFeature['outlet'];
    if (r.end === 'water') outlet = { kind: 'water' };
    else if (typeof r.end === 'number') {
      const join = nearestOnCurve(curveOf(r.end), points[points.length - 1]);
      points[points.length - 1] = [join.at[0], join.at[1]];
      outlet = { kind: 'path', id: ids[r.end], t: join.t };
    }
    out[ids[i]] = {
      id: ids[i],
      kind: 'river',
      points,
      width: widthForFlow(r.q, head.cellKm),
      physicalWidth: true,
      ...(outlet ? { outlet } : {}),
      color,
      style: 'solid',
      taper: true,
      name: r.name?.[locale] ?? '',
      hidden: false,
      locked: false,
    };
  });
  return out;
}

/** The region's summits, named. */
function summitsOf(head: RealWorldHead): Record<string, PeakAnnotation> {
  const locale = getLocale();
  const all = head.peaks.map((p): PeakAnnotation => ({ id: uid('peak-'), x: p.x + 0.5, y: p.y + 0.5, name: p[locale], mode: 'designated' }));
  return Object.fromEntries(all.map((p) => [p.id, p]));
}

/** Fetch a region and open it as a new map. */
export async function createRealWorld(id: string, name: string, onProgress: (share: number) => void): Promise<void> {
  const world = await readRegion(await fetchRegion(id, onProgress));
  const { head } = world;
  const planet: PlanetSettings = { ...defaultPlanet(), mapType: 'flat', cellKm: head.cellKm, gridWidth: head.W, gridHeight: head.H, climateLatDeg: head.lat, landFraction: 0.35 };
  const doc: MapDocument = { ...emptyDocument(), paths: riversOf(head), peaks: summitsOf(head) };
  await editor.createMap(name, planet, { land: { height: world.height, lake: world.lake, biome: world.biome }, doc, source: `real:${id}`, start: 'real' });
  track('real_world', { region: id as EventProps<'real_world'>['region'] });
}
