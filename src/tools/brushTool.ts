import { track } from '../analytics';
import { areaLands } from '../editor/areaLands';
import { HEAVY_KM, formatBytes } from '../editor/areas';
import { finerThanWorld } from '../editor/brushSize';
import { editor } from '../editor/Editor';
import { pushTileChange, pushTileChanges } from '../editor/rasterHistory';
import { history } from '../model/history';
import { placeWeight, rectKm } from '../model/areas';
import { pathOpen } from '../model/layers';
import type { MapDocument, Vec2 } from '../model/types';
import { useDoc } from '../store/docStore';
import { brushGroupOf, useEditor } from '../store/editorStore';
import type { ToolId } from '../store/tools';
import { areaRate, type AreaLand } from '../terrain/areaLand';
import { Stroke, type TerrainOp } from '../terrain/brushes';
import { dryAfterEdit, joinTileChanges } from '../terrain/dryLand';
import { lakesFollowGround } from '../terrain/lakes';
import { erodeRiver, newWaterCells, waterIn } from '../terrain/riverErosion';
import type { TileChange } from '../terrain/TerrainModel';
import { carveUplift } from '../terrain/upliftStroke';
import { formatLength } from '../core/units';
import type { LakeTool } from './lakeTool';
import type { Gesture, Session } from './session';
import { t } from '../i18n';

/** Vector content removed by one eraser stroke (applied live, undone together with the biome erase). */
interface EraseState {
  before: Pick<MapDocument, 'objects' | 'paths' | 'labels'> | null;
}

/** A stroke being painted (`land`: a stroke inside a detail area, on its grid: relief, a lake's shape, biomes; `last` and `start` are then in its cells). */
interface StrokeDrag {
  stroke: Stroke;
  last: Vec2;
  lastDab: number;
  erase?: EraseState;
  lakeErase?: boolean;
  start?: Vec2;
  land?: AreaLand;
  /** The marks of dry land laid while the stroke is painted, all of them as one change (see followDry), and when they were last laid. */
  dry?: TileChange | null;
  dryAt?: number;
  /** The stroke is painted in a place that was not entered (see areaLands.auto): let go of when the stroke ends. */
  held?: boolean;
}

/** While a relief stroke is painted, the marks of dry land are laid again no oftener than this, ms. */
const DRY_EVERY_MS = 60;

/** The names of the brushes' steps in the history. */
const STROKE_NAMES = (): Record<TerrainOp, string> => ({
  raise: t('Raise terrain'),
  lower: t('Lower terrain'),
  smooth: t('Smooth terrain'),
  flatten: t('Flatten terrain'),
  ridge: t('Build mountains'),
  paint: t('Paint biome'),
  erase: t('Erase biome'),
  fogHide: t('Hide with fog'),
  fogReveal: t('Reveal fog'),
  waterPaint: t('Paint river'),
  waterErase: t('Erase water'),
});

/** Whether the layer a brush paints is locked (and says so). */
export function layerLocked(tool: ToolId): boolean {
  const sl = useDoc.getState().doc.systemLayers;
  // (water is drawn on the rivers' layer, and may carve the land; a road on the roads')
  const water = tool === 'river' || tool === 'lake';
  const lockedLayer = tool === 'paint' ? sl.biomes : tool === 'fog' ? sl.fog : tool === 'erase' ? null : tool === 'road' ? sl.roads : water && sl.paths.locked ? sl.paths : sl.terrain;
  if (lockedLayer?.locked) {
    useEditor.getState().notify(t('That layer is locked — unlock it in the Layers panel'));
    return true;
  }
  return false;
}

/** The Fog tool's stroke: hiding or revealing, turned about by Shift or Alt. */
export function fogOp(s: Session): TerrainOp {
  const inv = s.shift || s.alt;
  const hide = useEditor.getState().fogMode === 'hide';
  return hide !== inv ? 'fogHide' : 'fogReveal';
}

/** The brushes: relief, biomes, fog, painted water and the eraser. A press begins a stroke, which dabs as the pointer moves (and while it rests). */
export function brushTool(s: Session, lake: LakeTool) {
  function beginStroke(tool: ToolId, x: number, y: number) {
    const st = useEditor.getState();
    const g = brushGroupOf(tool)!;
    // inside a detail area the relief brushes shape its own grid (and nothing outside it); the
    // Lake tool paints a lake's shape on it too; and biomes are painted and rubbed out on it, as
    // fine as it is (the world's biomes lie on a grid too coarse for a field or a clearing)
    const biomes = tool === 'paint' || (tool === 'erase' && st.eraseTargets.biomes);
    // (the Lake tool paints a lake in a place on the lattice that shows its own land at the press, entered or not)
    const inside = g === 'terrain' || tool === 'lake' || biomes ? (areaLands.inside ?? (tool === 'lake' ? areaLands.placeShownAt(x, y) : null)) : null;
    // A relief or biome brush finer than the world's grid holds is painted in a detail place: the
    // one at the pointer, or one made by itself about it. No one has to mark a place out first.
    // And a broader relief brush in a place is the place's too, on its middle level (see areaLands.broadInPlace).
    if (!inside && (g === 'terrain' || biomes || tool === 'lake') && (finerThanWorld(g, st.brushes[g].radiusKm) || (g === 'terrain' && areaLands.broadInPlace(x, y, st.brushes[g].radiusKm)))) {
      strokeInPlace(tool, x, y);
      return;
    }
    startStroke(tool, x, y, inside, false);
  }

  /**
   * A fine stroke: the place it is painted in is opened, or made, and then the stroke begins
   * where the press was and is brought up to where the pointer has gone since (a press let go of
   * before the place was ready is a dab).
   */
  function strokeInPlace(tool: ToolId, x: number, y: number) {
    let up = false;
    const wait: Gesture = { kind: 'stroke', end: () => (up = true) };
    s.drag = wait;
    const g = brushGroupOf(tool)!;
    void areaLands.auto(x, y, g, useEditor.getState().brushes[g].radiusKm).then((got) => {
      // (the press was taken by something else meanwhile: nothing is painted)
      if (s.drag !== wait && !up) {
        if (got.land) areaLands.release(got.land);
        return;
      }
      if (s.drag === wait) s.drag = null;
      if (!got.land && got.why === 'room') {
        useEditor.getState().notify(t('No room here for a detail place: this brush is finer than the map’s grid holds. Use a larger brush, or make a place by hand.'), 'error');
        return;
      }
      if (got.land && got.made) {
        const km = got.land.rect.h * editor.model!.geo.kmPerCellY;
        useEditor.getState().notify(t('A detail place of {size} was made here: fine brushes shape its own grid', { size: formatLength(km, useEditor.getState().units) }));
      }
      if (got.land && got.grew) {
        // (the place grew to take the stroke in: said, and, of a place now heavy, what it weighs)
        const st = useEditor.getState();
        const name = useDoc.getState().doc.areas[got.land.id]?.name ?? '';
        const { wKm, hKm } = rectKm(editor.model!.geo, got.land.rect);
        const size = `${formatLength(wKm, st.units)} × ${formatLength(hKm, st.units)}`;
        if (Math.max(wKm, hKm) > HEAVY_KM)
          st.notify(
            t('“{name}” grew to {size}, a heavy place: worked over whole it takes {memory} of memory. Watch the memory yourself.', { name, size, memory: formatBytes(placeWeight(wKm, hKm, got.land.cellKm * 1000).memory) }),
          );
        else st.notify(t('“{name}” grew to {size} to take the stroke in', { name, size }));
      }
      const d = startStroke(tool, x, y, got.land, !!got.land);
      if (!d) {
        if (got.land) areaLands.release(got.land);
        return;
      }
      if (up) {
        released(d);
        s.drag = null;
      } else strokeTo(d, s.pointer.x, s.pointer.y);
    });
  }

  /** Begin a stroke at a point of the world: on the world's grid, or on `land`'s (`held`: a place painted in without having been entered). */
  function startStroke(tool: ToolId, x: number, y: number, land: AreaLand | null, held: boolean): StrokeDrag | null {
    const st = useEditor.getState();
    const g = brushGroupOf(tool)!;
    // (the Eraser's lines and objects are the world's, where the pointer is on the world)
    const wx = x;
    const wy = y;
    if (land) {
      if (!land.holds(x, y)) return null;
      [x, y] = land.toArea(x, y);
    }
    const model = land?.model ?? editor.model!;
    const inv = s.shift || s.alt;
    let op: TerrainOp;
    switch (tool) {
      case 'raise':
        op = inv ? 'lower' : 'raise';
        break;
      case 'lower':
        op = inv ? 'raise' : 'lower';
        break;
      case 'smooth':
        op = 'smooth';
        break;
      case 'flatten':
        op = 'flatten';
        break;
      case 'ridge':
        op = 'ridge';
        break;
      case 'paint':
        op = inv ? 'erase' : 'paint';
        break;
      case 'fog':
        op = fogOp(s);
        break;
      case 'river':
        op = inv ? 'waterErase' : 'waterPaint';
        break;
      case 'lake':
        // the lake's shape is painted as water, then becomes a lake (or, inverted, the water to remove)
        op = 'waterPaint';
        break;
      default:
        op = 'erase';
    }
    const flattenTarget = tool === 'flatten' && st.flattenMode === 'fixed' ? model.seaLevel + st.flattenHeight : undefined;
    // (a relief stroke on the world: the detail areas near it are opened, so their detail can follow the land)
    if (!land && g === 'terrain') areaLands.openAround(x, y, (st.brushes[g].radiusKm / model.geo.kmPerCellY) * 4);
    const stroke = new Stroke(model, op, strokeParams(op, g, land), {
      biome: st.biome,
      flattenTarget,
      seed: (useDoc.getState().meta?.seed ?? 1) % 9973,
      rateScale: land && g === 'terrain' ? areaRate(st.brushes[g].radiusKm) : undefined,
      // (inside an area the brush fades out towards its edge, so its detail meets the world without a seam)
      weightAt: land && g === 'terrain' ? (ax, ay) => land.edgeWeight(ax, ay) : undefined,
    });
    const erase: EraseState | undefined = tool === 'erase' ? { before: null } : undefined;
    if (tool !== 'erase' || st.eraseTargets.biomes) stroke.dab(x, y);
    if (erase) eraseFeaturesAt(wx, wy, erase);
    const d: StrokeDrag = { stroke, last: [x, y], lastDab: performance.now(), erase, lakeErase: tool === 'lake' && inv, start: [x, y], land: land ?? undefined, held };
    followDry(d);
    s.drag = { kind: 'stroke', move: (_e, mx, my) => strokeTo(d, mx, my), end: () => released(d), frame: () => airbrush(d) };
    return d;
  }

  function strokeTo(d: StrokeDrag, x: number, y: number) {
    if (d.land) [x, y] = d.land.toArea(x, y);
    const model = d.land?.model ?? editor.model!;
    const st = useEditor.getState();
    const g = brushGroupOf(s.tool) ?? 'terrain';
    d.stroke.setParams(strokeParams(d.stroke.op, g, d.land));
    const geo = model.geo;
    const rCells = st.brushes[g].radiusKm / geo.kmPerCellY;
    // dabs overlap at least by half, so even the finest river brush leaves no gaps
    const spacing = Math.max(Math.min(0.35, rCells * 0.5), rCells * 0.16);
    const dx = geo.deltaX(d.last[0], x);
    const dy = y - d.last[1];
    const dist = Math.hypot(dx, dy);
    if (dist < spacing) return;
    const n = Math.ceil(dist / spacing);
    const biomesOn = s.tool !== 'erase' || st.eraseTargets.biomes;
    for (let i = 1; i <= n; i++) {
      const px = d.last[0] + (dx * i) / n;
      const py = d.last[1] + (dy * i) / n;
      if (biomesOn) d.stroke.dab(px, py);
      if (d.erase) eraseFeaturesAt(...(d.land ? d.land.toWorld(px, py) : ([px, py] as Vec2)), d.erase);
    }
    d.last = [d.last[0] + dx, y];
    d.lastDab = performance.now();
    followDry(d);
  }

  /**
   * Ground a relief stroke takes under the sea's level is left to the water or marked dry (see
   * dryLand.ts). The marks are laid while the stroke is painted, by its change so far, so the
   * ground is seen as it will be: without them it would stand under water till the brush was let
   * go, and dry only then. Each time what is not marked yet is marked; all of it together is the
   * stroke's change of the marks, for its step of the history (`last`: at its end, at once).
   */
  function followDry(d: StrokeDrag, last = false) {
    if (d.stroke.layer !== 'height' || (!d.land && upliftStroke(d.stroke.op))) return;
    const model = d.land?.model ?? editor.model!;
    const now = performance.now();
    if (!last && d.dryAt !== undefined && now - d.dryAt < DRY_EVERY_MS) return;
    d.dryAt = now;
    const keepDry = useEditor.getState().lowland === 'dry';
    // (nothing to mark: water is to stand in new lowland, and the map has no dry land for it to join)
    if (!keepDry && !model.lake.tiles.size) return;
    const change = d.stroke.soFar();
    if (change) d.dry = joinTileChanges(d.dry ?? null, dryAfterEdit(model, change, keepDry));
  }

  /** The brush held still goes on painting (an airbrush). */
  function airbrush(d: StrokeDrag): boolean {
    const now = performance.now();
    if (now - d.lastDab > 55) {
      const [x, y] = d.land ? d.land.toArea(s.pointer.x, s.pointer.y) : [s.pointer.x, s.pointer.y];
      d.stroke.dab(x, y, 0.6);
      if (d.erase) eraseFeaturesAt(s.pointer.x, s.pointer.y, d.erase);
      d.lastDab = now;
      followDry(d);
    }
    return true;
  }

  function released(d: StrokeDrag) {
    followDry(d, true);
    if (s.tool === 'lake') lake.strokeReleased(d);
    else endStroke(d.stroke, d.erase, d.land, d.dry ?? null);
    // (a place painted in without being entered is let go of; one made for a stroke that changed nothing goes)
    if (d.held && d.land) areaLands.release(d.land);
  }

  /** Raising by uplift paints its preview as smooth land up to a third of the peak, with no ragged edge. */
  function strokeParams(op: TerrainOp, g: NonNullable<ReturnType<typeof brushGroupOf>>, land?: AreaLand | null) {
    const st = useEditor.getState();
    const b = st.brushes[g];
    // (in an area, no ceiling of the plains preset and no ragged coast: the land is shaped as it is)
    if (land) return { ...b, ceiling: undefined, ceilingVar: 0, roughness: 0 };
    if (!upliftStroke(op)) return b;
    return { ...b, ceiling: st.upliftPeak * 0.35, ceilingVar: 0, roughness: 0 };
  }

  function upliftStroke(op: TerrainOp) {
    return !areaLands.inside && op === 'raise' && s.tool === 'raise' && useEditor.getState().raiseMethod === 'erosion';
  }

  /** `dry`: the marks of dry land laid while a relief stroke was painted (see followDry). */
  function endStroke(stroke: Stroke, erase?: EraseState, land?: AreaLand, dry: TileChange | null = null) {
    if (land) {
      const change = stroke.finish();
      // (the Eraser's lines and objects, removed while it was painted, are taken back and done again with its biomes)
      let extra: { undo(): void; redo(): void } | null = null;
      if (erase?.before) {
        const before = erase.before;
        const cur = useDoc.getState().doc;
        const after = { objects: cur.objects, paths: cur.paths, labels: cur.labels };
        const setVec = (v: typeof before) => useDoc.setState((s) => ({ doc: { ...s.doc, ...v }, revision: s.revision + 1 }));
        extra = { undo: () => setVec(before), redo: () => setVec(after) };
      }
      if (change) areaLands.strokeEnded(land, change, erase ? t('Erase') : STROKE_NAMES()[stroke.op], dry, extra);
      else if (extra) history.push({ label: t('Erase'), cost: 4096, undo: extra.undo, redo: extra.redo });
      return;
    }
    // (the detail areas the stroke went over follow the new land now, in its step of the history)
    const areas = stroke.layer === 'height' ? areaLands.afterWorldStroke() : null;
    if (upliftStroke(stroke.op)) {
      void endUpliftStroke(stroke);
      return;
    }
    const change = stroke.finish();
    const model = editor.model!;
    if (erase?.before) {
      // one undo step for everything this eraser stroke removed
      const before = erase.before;
      const cur = useDoc.getState().doc;
      const after = { objects: cur.objects, paths: cur.paths, labels: cur.labels };
      const setVec = (v: typeof before) => useDoc.setState((s) => ({ doc: { ...s.doc, ...v }, revision: s.revision + 1 }));
      history.push({
        label: t('Erase'),
        cost: 4096 + (change ? [...change.before.values(), ...change.after.values()].reduce((a, t) => a + (t?.byteLength ?? 0), 0) : 0),
        undo: () => {
          if (change) model.applyTiles(change, 'before');
          setVec(before);
        },
        redo: () => {
          if (change) model.applyTiles(change, 'after');
          setVec(after);
        },
      });
      track('first_edit');
      return;
    }
    if (!change) return;
    const names: Record<TerrainOp, string> = {
      raise: t('Raise terrain'),
      lower: t('Lower terrain'),
      smooth: t('Smooth terrain'),
      flatten: t('Flatten terrain'),
      ridge: t('Build mountains'),
      paint: t('Paint biome'),
      erase: t('Erase biome'),
      fogHide: t('Hide with fog'),
      fogReveal: t('Reveal fog'),
      waterPaint: t('Paint river'),
      waterErase: t('Erase water'),
    };
    // painted rivers cut their bed and valley into the terrain, in the same undo step
    if (stroke.op === 'waterPaint' && useEditor.getState().riverCarve) {
      const carve = erodeRiver(model, { fresh: newWaterCells(model, change), wet: (x, y) => waterIn(model, x, y) });
      if (carve) {
        pushTileChanges([change, carve], names[stroke.op], model, areas);
        return;
      }
    }
    if (change.layer === 'height') {
      // ground taken under the sea's level was left to the water or marked dry while the stroke
      // was painted (`dry`); now the lakes follow the new ground, into ground lowered beside them
      // too. One step.
      const lakes = lakesFollowGround(model, change);
      pushTileChanges([change, dry, lakes].filter((c): c is TileChange => !!c), names[stroke.op], model, areas);
      return;
    }
    // (the detail areas it went over follow the new land, in the same step)
    pushTileChanges([change], names[stroke.op], model, areas);
  }

  /** Raise by uplift: rivers carve the stroke's uplift into mountains, in one undo step with it. */
  async function endUpliftStroke(stroke: Stroke) {
    const reach = new Map(stroke.reach);
    const change = stroke.finish();
    if (!change) return;
    const model = editor.model!;
    const st = useEditor.getState();
    const label = t('Raise mountains');
    st.set({ busy: t('Rivers are carving the mountains…'), busyCancel: null });
    try {
      const carved = await carveUplift(model, change, reach, st.upliftPeak, Math.floor(Math.random() * 1e9));
      pushTileChange(carved ?? change, label, model);
    } catch (e) {
      // the preview stays, as plain raised land
      console.error(e);
      pushTileChange(change, label, model);
    } finally {
      useEditor.getState().set({ busy: null });
    }
  }

  /** Eraser: remove objects / path points / labels under the brush. */
  function eraseFeaturesAt(x: number, y: number, state: EraseState) {
    const st = useEditor.getState();
    const t = st.eraseTargets;
    if (!t.objects && !t.paths && !t.roads && !t.labels) return;
    const model = editor.model!;
    const geo = model.geo;
    const doc = useDoc.getState().doc;
    const r = st.brushes.erase.radiusKm;
    const within = (px: number, py: number) => geo.distanceKm(x, y, px, py) <= r;
    const objs = t.objects
      ? Object.values(doc.objects).filter((o) => !o.locked && !o.hidden && !doc.objectLayers.find((l) => l.id === o.layerId)?.locked && within(o.x, o.y))
      : [];
    // (rivers by one switch, roads and borders by another; a line hidden or locked, or on such a layer, is left)
    const paths = t.paths || t.roads ? Object.values(doc.paths).filter((p) => (p.kind === 'river' ? t.paths : t.roads) && pathOpen(doc, p) && p.points.some(([px, py]) => within(px, py))) : [];
    const labels = t.labels ? Object.values(doc.labels).filter((l) => !l.locked && within(l.x, l.y)) : [];
    if (!objs.length && !paths.length && !labels.length) return;
    if (!state.before) state.before = { objects: doc.objects, paths: doc.paths, labels: doc.labels };
    const apply = (d: MapDocument) => {
        const objects = { ...d.objects };
        for (const o of objs) delete objects[o.id];
        const ps = { ...d.paths };
        for (const p of paths) {
          // drop the points under the brush; split-free: keep the longer remainder
          const keep = p.points.filter(([px, py]) => !within(px, py));
          if (keep.length < 2) delete ps[p.id];
          else ps[p.id] = { ...p, points: keep };
        }
        const ls = { ...d.labels };
        for (const l of labels) delete ls[l.id];
        return { objects, paths: ps, labels: ls };
    };
    useDoc.setState((s) => ({ doc: { ...s.doc, ...apply(s.doc) }, revision: s.revision + 1 }));
  }

  return { beginStroke };
}
