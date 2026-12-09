import { track } from '../../analytics';
import { history } from '../../model/history';
import type { MapDocument } from '../../model/types';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { DEFAULT_GENERATOR } from '../../terrain/generators/catalog';
import { editor } from '../Editor';
import { t } from '../../i18n';
import { Cancelled, generateInWorker } from './generatorWorker';
import { SMALL_MAP_KM, worldRequest, type GenerateOptions } from './request';
import { rangesOf, rastersOnMap, riverPaths, withNamesOfGreatest } from './resultOnMap';
import { scatterSettlements, settlementCount } from './settlements';

/*
 * Making a world on the open map, start to end: a generator is asked (in its worker), what it gives
 * back is laid on the map and into the document, and the whole is one undo step. The parts:
 *
 *   request.ts          what is asked: the options, and the request made of them for a generator
 *   generatorWorker.ts  the editor's side of the generators' worker
 *   resultOnMap.ts      a generator's rasters, ranges and rivers as what a map holds
 *   settlements.ts      where people would build, and what stands there
 *   placeNames.ts       names for places and rivers
 */

/** The document's paths, objects, ranges and sources set to `d`'s, and what is drawn on the land (the rest of it stays: its names' styles, layers, view and tracing picture). */
const setContent = (d: MapDocument) =>
  useDoc.setState((s) => ({ doc: { ...s.doc, paths: d.paths, objects: d.objects, ranges: d.ranges, sources: d.sources, territories: d.territories, labels: d.labels, peaks: d.peaks, regionNames: d.regionNames, areas: d.areas }, revision: s.revision + 1 }));

/** Whether a world asked for is a new one, all of the map: not a part of it made again. */
export const isWhole = (o: GenerateOptions): boolean => o.type === 'continents' || o.type === 'pangaea' || o.region === 'world';

const byId = <T extends { id: string }>(items: T[]): Record<string, T> => Object.fromEntries(items.map((item) => [item.id, item]));

export async function generateWorld(o: GenerateOptions, opts: { sample?: boolean } = {}) {
  const model = editor.model!;
  const st = useEditor.getState();
  // the viewer doesn't edit maps (it may only build its own sample world)
  if (st.readOnly && !opts.sample) return;
  const whole = isWhole(o);
  st.set({ busy: t('Generating terrain…') });
  /** How many realms the world's people were given; null: none were asked for. */
  let peopled: number | null = null;
  try {
    const res = await generateInWorker(o.generator ?? DEFAULT_GENERATOR, worldRequest(o));
    const changes = rastersOnMap(model, res, whole);

    // vector additions. A new world is new land: all that was drawn on the old goes with it, its rivers, roads, objects,
    // countries, names and places, for none of it lies where it did on the new (they were left there, on another
    // land: a reported bug). A part of the map made again keeps them. Undo brings them back.
    const before = useDoc.getState().doc;
    const ranges = whole ? rangesOf(res, o.seed) : before.ranges;
    const sources = whole ? {} : before.sources;
    setContent(whole ? { ...before, paths: {}, objects: {}, ranges, sources, territories: {}, labels: {}, peaks: {}, regionNames: {}, areas: {} } : { ...before, ranges, sources });
    if (whole) st.set({ activeArea: null, insideArea: null, enterOffer: null, selection: [] });
    // a flat map remembers the climate it was made with (sources of water evaporate by it)
    const meta = useDoc.getState().meta;
    if (whole && model.geo.flat && meta && o.climateLat !== undefined && meta.planet.climateLatDeg !== o.climateLat) useDoc.getState().setMeta({ planet: { ...meta.planet, climateLatDeg: o.climateLat } });

    // rivers and settlements, as the generator traced them
    const laid = useDoc.getState().doc;
    const mapKm = Math.max(model.geo.W, model.geo.H) * model.geo.cellKm;
    // (a great flat map made at its true size: many rivers, as wide as they truly are)
    const greatMap = whole && model.geo.flat && mapKm >= SMALL_MAP_KM && res.trueSize;
    const rivers = riverPaths(model, res.rivers, greatMap, st.pathDefaults.river.color, o.seed);
    // (the people: their towns, castles and towers, and on a new world their realms)
    const people = o.settlements ? scatterSettlements(model, whole ? (greatMap ? settlementCount(mapKm) : 26) : 7, res.region, o.seed, res.rivers, greatMap) : { objects: [], territories: [] };
    const realms = whole ? people.territories : [];
    peopled = o.settlements && whole ? new Set(realms.map((r) => r.name)).size : null;
    const named = greatMap ? withNamesOfGreatest(rivers, o.seed) : rivers;
    useDoc.setState((s) => ({ doc: { ...s.doc, paths: { ...laid.paths, ...byId(named) }, objects: { ...laid.objects, ...byId(people.objects) }, territories: { ...laid.territories, ...byId(realms) } }, revision: s.revision + 1 }));

    const after = useDoc.getState().doc;
    history.push({
      label: t('Generate terrain'),
      cost: changes.reduce((s, c) => s + [...c.before.values(), ...c.after.values()].reduce((a, t) => a + (t?.byteLength ?? 0), 0), 0),
      undo: () => {
        for (const c of changes.slice().reverse()) model.applyTiles(c, 'before');
        setContent(before);
      },
      redo: () => {
        for (const c of changes) model.applyTiles(c, 'after');
        setContent(after);
      },
    });
    useEditor.getState().notify(whole ? t('World generated') : t('Land generated in view'));
    track('world_generated', { preset: presetOf(o), realism: o.realism, generator: o.generator ?? DEFAULT_GENERATOR });
    if (peopled !== null) track('world_peopled', { realms: peopled === 0 ? '0' : peopled === 1 ? '1' : peopled < 5 ? '2-4' : '5+' });
  } catch (e) {
    if (e instanceof Cancelled) useEditor.getState().notify(t('Generation cancelled — the map is unchanged'));
    else {
      useEditor.getState().notify(t('Generation failed: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
      track('operation_failed', { op: 'generate' });
    }
  } finally {
    useEditor.getState().set({ busy: null, busyCancel: null });
  }
}

/** Which kind of world was generated, for the anonymous counts (built-in worlds aren't named). */
function presetOf(o: GenerateOptions) {
  if (o.sketch) return 'builtin' as const;
  if (o.surface) return o.surface;
  if (o.type === 'archipelago') return o.region === 'world' ? ('oceanWorld' as const) : ('archipelago' as const);
  if (o.type === 'island' || o.type === 'pangaea') return o.type;
  return o.template === 'none' ? ('continents' as const) : o.template;
}
