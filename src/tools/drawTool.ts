import { track } from '../analytics';
import { simplifyPath, uid } from '../core/math';
import { addFeature, addFeatures } from '../editor/commands';
import { addRoad } from '../editor/fieldRoads';
import { areaLands } from '../editor/areaLands';
import { editor } from '../editor/Editor';
import { addCrestLine, snapToCrest } from '../editor/ranges';
import { fillAt } from '../editor/regions';
import { routeThrough } from '../model/borderRoute';
import { history } from '../model/history';
import { pathLayerOf } from '../model/layers';
import { mapSpan } from '../model/names';
import { autoNameSize, joinRealm } from '../model/realms';
import { roadKindOf, roadSnapAt, type RoadSnap } from '../model/roadSnap';
import { curveLengths, riverCurve, riverNet, widthAt } from '../model/rivers';
import type { PathFeature, Territory, Vec2 } from '../model/types';
import { hexToNumber } from '../render/styles';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { ToolId } from '../store/tools';
import { crestCurve } from '../terrain/ranges';
import { cellsAlong, erodeRiver } from '../terrain/riverErosion';
import { riverSnapAt, snapRiver, type SnappedRiver } from '../terrain/riverSnap';
import { routeRiverThrough } from '../model/riverRoute';
import { nearX } from './hitTest';
import { CREST_SNAP_PX, GUIDE_PX, GUIDE_REACH_PX, riverSnapRadius, ROAD_SNAP_PX, snaps } from './reach';
import { guideRoadPoint, type GuideRoad, type Guided } from '../model/roadGuides';
import { curveNear, pathLine, sampleSpline } from '../model/curves';
import { scaleAt } from '../editor/buildings';
import { formatLength } from '../core/units';
import type { Session } from './session';
import type { SourceTool } from './sourceTool';
import { t } from '../i18n';

/** A line drawn freehand: a press that does not move is a click (a point added to the draft). */
interface FreehandDrag {
  points: Vec2[];
  startScreen: Vec2;
  moved: boolean;
  /** A road's point is put where the pointer is, not on a road near it: the switch off, or Alt held at the press (see snaps). */
  free: boolean;
}

function darken(hex: string): string {
  const v = hex.replace('#', '');
  const f = (i: number) => Math.round(parseInt(v.slice(i, i + 2), 16) * 0.55).toString(16).padStart(2, '0');
  return `#${f(0)}${f(2)}${f(4)}`;
}

/** The most a river drawn by hand cuts into the land beyond its own channel, m (see `cutMost` in terrain/riverErosion.ts). */
const DRAWN_CUT_M = 12;

/** The tools that draw lines, by clicks or freehand: rivers, roads, borders, realms, the crests of ranges. */
export function drawTool(s: Session, source: SourceTool) {
  /** Draft for click-to-add drawing (paths, territories). `on`: for each point of a road, the road it was put on (none: put freely). */
  let draft: { tool: ToolId; points: Vec2[]; on: (string | null)[] } | null = null;

  function down(e: PointerEvent, x: number, y: number) {
    const tool = s.tool;
    const st = useEditor.getState();
    if (tool === 'territory' && st.territoryDefaults.method === 'fill') {
      fillRealm(x, y);
      return;
    }
    if (tool === 'river' && st.riverMode === 'source') {
      source.down(e, x, y);
      return;
    }
    const d: FreehandDrag = { points: [[x, y]], startScreen: [e.clientX, e.clientY], moved: false, free: !snaps(st.snap.roads, e.altKey) };
    s.drag = {
      kind: 'freehand',
      move(e, x, y) {
        const last = d.points[d.points.length - 1];
        const px = nearX(editor.model!.geo, d.points[0][0], x);
        if (Math.hypot(e.clientX - d.startScreen[0], e.clientY - d.startScreen[1]) > 6) d.moved = true;
        if (d.moved && Math.hypot(px - last[0], y - last[1]) * editor.zoom > 4) d.points.push([px, y]);
        // (a road laid straight, with none being laid: dragged, a straight piece from the press to the pointer)
        if (d.moved && straight() && !draft) {
          const from = roadPoint(d.points[0][0], d.points[0][1], d.free, null, null);
          const to = roadPoint(px, y, d.free, from.at, null);
          showDraft([from.at], to.at, to.guided);
        } else if (d.moved && !straight()) showDraft(d.points, null);
        if (s.tool === 'river') showRiverSnap(x, y);
      },
      end: () => finishFreehand(d),
    };
  }

  /** The free pointer: the draft runs on to it, and where a line's end would snap is marked. */
  function hover(x: number, y: number) {
    // (a road laid straight: its next corner where the guides lead it, they shown, with the length of the piece)
    if (straight()) {
      const px = draft ? nearX(editor.model!.geo, draft.points[0][0], x) : x;
      const r = roadPoint(px, y, !snaps(useEditor.getState().snap.roads, s.alt), draft?.points.at(-1) ?? null, draft?.points.at(-2) ?? null);
      showDraft(draft?.points ?? [], r.at, r.guided);
      showSnap(r.on || r.guided?.guides.length ? r.at : null);
      return;
    }
    // (what was shown at the pointer of a road laid straight goes, laid so no more)
    leave();
    // (a road's next point would stand on a road near the pointer: the draft runs on to there)
    const snap = s.tool === 'road' ? roadSnap(x, y) : null;
    if (draft) showDraft(draft.points, [nearX(editor.model!.geo, draft.points[0][0], snap ? snap.at[0] : x), snap ? snap.at[1] : y]);
    if (s.tool === 'road') showSnap(snap ? snap.at : null);
    if (crestLines()) showCrestSnap(x, y);
    if (s.tool === 'river' && useEditor.getState().riverMode !== 'source') showRiverSnap(x, y);
  }

  /** A double click ends the draft, if there is one. */
  function dblclick(): boolean {
    if (!draft) return false;
    // the second click of the double-click already added a point; drop it
    if (draft.points.length > 2) {
      draft.points.pop();
      draft.on.pop();
    }
    finishDraft();
    return true;
  }

  /** Whether the Mountain range tool is drawing crest lines. */
  function crestLines() {
    return s.tool === 'ridge' && useEditor.getState().rangeMode === 'lines';
  }

  /** The mark of where a line's point would snap (none: nowhere), drawn anew only when it moves. */
  function showSnap(next: Vec2 | null) {
    const prev = s.overlay().state.snap;
    if (prev === next || (prev && next && prev[0] === next[0] && prev[1] === next[1])) return;
    s.overlay().set({ snap: next });
    editor.requestRender();
  }

  /** River tool: where the river's end would snap (a shore, or another river). */
  function showRiverSnap(x: number, y: number) {
    const at = riverSnapAt(editor.model!, useDoc.getState().doc.paths, [x, y], riverSnapRadius(editor.zoom));
    showSnap(at && at.d > 0 ? at.at : null);
  }

  /**
   * Road tool: where a point put here would stand on another road, a dozen pixels of the screen
   * off at the most, so that roads meet without the map being brought close (none: no road is
   * near, the roads are hidden, or the point is put freely: the switch off, or Alt held).
   */
  function roadSnap(x: number, y: number, free = !snaps(useEditor.getState().snap.roads, s.alt)): RoadSnap | null {
    const doc = useDoc.getState().doc;
    if (free || !doc.systemLayers[pathLayerOf('road')].visible) return null;
    const geo = editor.model!.geo;
    return roadSnapAt(Object.values(doc.paths), [x, y], ROAD_SNAP_PX / editor.zoom, editor.zoom, undefined, (ref, at) => ref + geo.deltaX(ref, at));
  }

  /** Whether a road is being laid straight: from click to click, a corner at each, led by guides (see EditorState.pathDefaults.road). */
  function straight() {
    return s.tool === 'road' && useEditor.getState().pathDefaults.road.straight;
  }

  /**
   * Where a road's next point stands, put at a point: on a road near it (see roadSnap), and, laid
   * straight, where the guides about it lead it from its last corner (`from`) and the one before
   * (`prev`; see model/roadGuides.ts). `on`: the road it stands on; `guided`: the guides followed.
   * Put freely (the switch off, or Alt held), it stands where it is put.
   */
  function roadPoint(x: number, y: number, free: boolean, from: Vec2 | null, prev: Vec2 | null): { at: Vec2; on: string | null; guided: Guided | null } {
    const snap = roadSnap(x, y, free);
    if (!straight() || free) return { at: snap ? snap.at : [x, y], on: snap?.id ?? null, guided: null };
    const geo = editor.model!.geo;
    const doc = useDoc.getState().doc;
    const sc = scaleAt(y);
    const pxM = sc.my / editor.zoom;
    const blockM = useEditor.getState().pathDefaults.road.blockM;
    const reachM = Math.max(3.5 * blockM, GUIDE_REACH_PX * pxM);
    const reach = reachM / Math.min(sc.mx, sc.my);
    const roads: GuideRoad[] = [];
    if (doc.systemLayers[pathLayerOf('road')].visible)
      for (const q of Object.values(doc.paths)) {
        if (q.kind !== 'road' || q.hidden || q.points.length < 2) continue;
        const qx = nearX(geo, q.points[0][0], x);
        if (!curveNear(q.points, qx, y, reach)) continue;
        const back = x - qx;
        roads.push({ id: q.id, pts: pathLine(q, editor.zoom).map(([a, b]) => [a + back, b] as Vec2) });
      }
    const near = (p: Vec2 | null): Vec2 | null => (p ? [nearX(geo, x, p[0]), p[1]] : null);
    const guided = guideRoadPoint({ pointer: [x, y], from: near(from), prev: near(prev), roads, blockM, mx: sc.mx, my: sc.my, nearM: GUIDE_PX * pxM, reachM, onRoad: snap ? snap.at : null });
    return { at: guided.at, on: snap?.id ?? guided.road ?? null, guided };
  }

  /** What is written by the pointer while a road is laid straight: the length of the piece, the guides it follows, how many blocks off the road it stands. */
  function guideLabel(g: Guided | null): string | undefined {
    if (!g || g.lengthM === null) return undefined;
    // (in words: the map's font has no signs for them)
    const marks = [...new Set(g.guides.map((x) => (x.kind === 'square' ? t('square') : x.kind === 'straight' ? t('straight on') : t('parallel'))))].join(', ');
    return [formatLength(g.lengthM / 1000, useEditor.getState().units), marks, g.blocks === 1 ? t('a block from the road') : g.blocks ? t('{n} blocks from the road', { n: g.blocks }) : ''].filter(Boolean).join(' · ');
  }

  function showCrestSnap(x: number, y: number) {
    const at = snapToCrest([x, y], CREST_SNAP_PX / editor.zoom);
    s.overlay().set({ snap: at ? at.at : null });
    editor.requestRender();
  }

  /** Show the crest lines of mountain ranges while drawing them. */
  function syncCrests() {
    if (!editor.layers) return;
    const st = useEditor.getState();
    const crests = crestLines()
      ? Object.values(useDoc.getState().doc.ranges).map((r) => ({ lines: r.lines.map((l) => crestCurve(l.points)), active: r.id === st.activeRange }))
      : null;
    s.overlay().set({ crests, snap: crests ? s.overlay().state.snap : null });
    editor.requestRender();
  }

  function showDraft(points: Vec2[], cursor: Vec2 | null, guided: Guided | null = null) {
    const t = draft?.tool ?? s.tool;
    const st = useEditor.getState();
    const color =
      t === 'river'
        ? hexToNumber(st.pathDefaults.river.color)
        : t === 'road' || t === 'border'
          ? hexToNumber(st.pathDefaults[t].color)
          : t === 'ridge'
            ? 0x3b2a1e
            : hexToNumber(st.territoryDefaults.color);
    const corners = t === 'road' && st.pathDefaults.road.straight;
    s.overlay().set({ draft: { points, closed: t === 'territory', color, cursor, ...(corners ? { corners, guides: guided?.guides ?? [], label: points.length ? guideLabel(guided) : undefined } : {}) } });
    editor.requestRender();
  }

  function finishFreehand(d: FreehandDrag) {
    const tool = s.tool;
    // (a road laid straight, dragged: a straight road from the press to the release; with one being laid, a corner where it is let go)
    if (straight() && d.moved && d.points.length >= 2) {
      const end = d.points[d.points.length - 1];
      if (draft) d.points = [end];
      else {
        const from = roadPoint(d.points[0][0], d.points[0][1], d.free, null, null);
        const to = roadPoint(end[0], end[1], d.free, from.at, null);
        s.overlay().set({ draft: null, snap: null });
        editor.requestRender();
        commitDrawing(tool, [from.at, to.at], [from.on, to.on]);
        return;
      }
    } else if (d.moved && d.points.length >= 2) {
      // freehand stroke → simplified, editable spline
      // (a border led along a crest or a river is drawn roughly: the line between its points is found on the land)
      const loose = tool === 'border' && useEditor.getState().pathDefaults.border.follow !== 'free';
      let pts = simplifyPath(d.points, (loose ? 14 : 2.2) / editor.zoom);
      if (tool === 'territory' && pts.length > 3) {
        // a lasso that ends where it began must not repeat its first point
        const [fx, fy] = pts[0];
        const near = (p: Vec2) => Math.hypot(p[0] - fx, p[1] - fy) * editor.zoom < 14;
        while (pts.length > 3 && near(pts[pts.length - 1])) pts = pts.slice(0, -1);
      }
      // (a road drawn in one stroke: each of its ends stands on the road it was begun or ended near)
      const on: (string | null)[] = pts.map(() => null);
      if (tool === 'road' && !d.free)
        for (const i of [0, pts.length - 1]) {
          const snap = roadSnap(pts[i][0], pts[i][1], false);
          if (!snap) continue;
          pts[i] = snap.at;
          on[i] = snap.id;
        }
      draft = null;
      commitDrawing(tool, pts, on);
      s.overlay().set({ draft: null });
      editor.requestRender();
      return;
    }
    // click mode: add a vertex to the draft
    if (!draft || draft.tool !== tool) draft = { tool, points: [], on: [] };
    // (a road's point stands on a road near it, and laid straight where the guides lead it)
    const put = tool === 'road' ? roadPoint(draft.points.length ? nearX(editor.model!.geo, draft.points[0][0], d.points[0][0]) : d.points[0][0], d.points[0][1], d.free, draft.points.at(-1) ?? null, draft.points.at(-2) ?? null) : null;
    const snap = put?.on ? put : null;
    const p = put ? put.at : d.points[0];
    const pts = draft.points;
    if (tool === 'territory' && pts.length >= 3) {
      const [fx, fy] = pts[0];
      if (Math.hypot(nearX(editor.model!.geo, fx, p[0]) - fx, p[1] - fy) * editor.zoom < 10) {
        finishDraft();
        return;
      }
    }
    pts.push(pts.length ? [nearX(editor.model!.geo, pts[0][0], p[0]), p[1]] : p);
    draft.on.push(snap ? snap.on : null);
    showDraft(pts, null);
  }

  function finishDraft() {
    const dr = draft;
    draft = null;
    s.overlay().set({ draft: null });
    editor.requestRender();
    if (!dr) return;
    commitDrawing(dr.tool, dr.points, dr.on);
  }

  /** A drawn river and the valley it cuts, as one undo step. */
  function addRiverWithValley(p: PathFeature) {
    const model = editor.model!;
    const W = model.W;
    // the cells under the river's line, as wide as the river
    const cells = cellsAlong(model, sampleSpline(p.points, 6), p.width);
    const before = useDoc.getState().doc.paths;
    const after = { ...before, [p.id]: p };
    const setPaths = (paths: typeof before) => useDoc.setState((s) => ({ doc: { ...s.doc, paths }, revision: s.revision + 1 }));
    setPaths(after);
    const end = p.points[p.points.length - 1];
    // (laid on the land as it is: its bed and a modest valley, no canyon through a plateau)
    const carve = erodeRiver(model, { fresh: cells.values(), wet: (x, y) => cells.has(y * W + x), mouth: [end[0], end[1]], cutMost: DRAWN_CUT_M });
    history.push({
      label: t('Draw river'),
      cost: carve ? [...carve.before.values(), ...carve.after.values()].reduce((a, t) => a + (t?.byteLength ?? 0), 2048) : 2048,
      undo: () => {
        if (carve) model.applyTiles(carve, 'before');
        setPaths(before);
      },
      redo: () => {
        if (carve) model.applyTiles(carve, 'after');
        setPaths(after);
      },
    });
    track('first_edit');
  }

  function cancelDraft() {
    draft = null;
    s.overlay().set({ draft: null });
    editor.requestRender();
  }

  /** `on`: for each point of a road, the road it was put on (none: put freely). */
  function commitDrawing(tool: ToolId, raw: Vec2[], on: (string | null)[] = []) {
    const st = useEditor.getState();
    const geo = editor.model!.geo;
    if (!raw.length) return;
    // normalise so the first point lies in [0, W)
    const shift = geo.wrapX(raw[0][0]) - raw[0][0];
    const pts = raw.map(([x, y]) => [x + shift, y] as Vec2);
    const zoom = editor.zoom;
    if (tool === 'ridge' && pts.length >= 2) {
      addCrestLine(pts, CREST_SNAP_PX / zoom);
      s.overlay().set({ snap: null });
    } else if (tool === 'border' && pts.length >= 2) {
      const def = st.pathDefaults.border;
      const model = editor.model!;
      const rivers = def.follow === 'river' ? Object.values(useDoc.getState().doc.paths).filter((p) => p.kind === 'river' && !p.hidden && p.points.length >= 2).map((p) => riverCurve(p.points)) : [];
      // (dry lowland is land to a border's way, though it lies under the sea's level)
      const land = { w: model.W, h: model.H, seaLevel: model.seaLevel, heightAt: (x: number, y: number) => model.landHeightAt(x, y) };
      const border: PathFeature = {
        id: uid('path-'),
        kind: 'border',
        points: routeThrough(land, pts, def.follow, rivers),
        width: def.share * mapSpan(model.W, model.H),
        color: def.color,
        style: def.style,
        taper: false,
        name: '',
        hidden: false,
        locked: false,
      };
      addFeature('path', border, t('Draw border'));
      st.select([{ kind: 'path', id: border.id }]);
    } else if ((tool === 'river' || tool === 'road') && pts.length >= 2) {
      const def = tool === 'river' ? st.pathDefaults.river : st.pathDefaults.road;
      // a river's mouth meets the sea, a lake or another river; one drawn on through a lake
      // goes on as a second river flowing out of it
      // (drawn by clicks, it finds its way down the land between them)
      const model = editor.model!;
      const follow = tool === 'river' && st.riverFollow && !st.riverCarve;
      const cellM = geo.kmPerCellY * 1000;
      const heightAt = (x: number, y: number) => {
        const land = areaLands.closeAt(x, y);
        if (land && land.holds(x, y)) return land.model.drawnHeightAt(...land.toArea(x, y));
        return model.drawnHeightAt(x, y);
      };
      const course = follow ? routeRiverThrough({ w: model.W, h: model.H, seaLevel: model.seaLevel, heightAt }, pts, cellM) : pts;
      const snapped: SnappedRiver = tool === 'river' ? snapRiver(model, useDoc.getState().doc.paths, course, riverSnapRadius(zoom)) : { points: pts };
      s.overlay().set({ snap: null });
      // a width on the map, the same whatever the zoom it is drawn at; a tributary starts narrower
      // than the river it joins, so it does not come out as wide as it, or as a thread
      const paths = useDoc.getState().doc.paths;
      // (a road begun on another may be of that road's kind: its class, true width and surface, and its line's look)
      const startOn = tool === 'road' ? (on[0] ?? null) : null;
      const endOn = tool === 'road' ? (on[pts.length - 1] ?? null) : null;
      const like = startOn && st.pathDefaults.road.inherit ? paths[startOn] : undefined;
      const net = riverNet(paths);
      const widthFor = (r: SnappedRiver) => {
        const w = st.pathDefaults.river.widthM / (1000 * geo.kmPerCellY);
        const main = r.outlet?.kind === 'path' ? paths[r.outlet.id] : undefined;
        if (!main || r.outlet?.kind !== 'path' || main.kind !== 'river') return w;
        const mc = riverCurve(main.points);
        return Math.min(w, 0.6 * widthAt(main, r.outlet.t, net, curveLengths(mc)[mc.length - 1]));
      };
      const make = (r: SnappedRiver): PathFeature => ({
        id: uid('path-'),
        kind: tool,
        points: r.points,
        ...(r.outlet ? { outlet: r.outlet } : {}),
        width: tool === 'river' ? widthFor(r) : st.pathDefaults.road.share * mapSpan(editor.model!.W, editor.model!.H),
        ...(tool === 'river' ? { physicalWidth: true, followLand: follow } : {}),
        color: def.color,
        style: tool === 'road' ? st.pathDefaults.road.style : 'solid',
        taper: tool === 'river' ? st.pathDefaults.river.taper : false,
        name: '',
        hidden: false,
        locked: false,
        ...(like ? roadKindOf(like) : {}),
        ...(tool === 'road' && st.pathDefaults.road.straight ? { corners: true } : {}),
      });
      const all = [snapped, ...(snapped.more ?? [])].filter((r) => r.points.length >= 2).map(make);
      if (!all.length) return;
      if (tool === 'river' && st.riverCarve) for (const p of all) addRiverWithValley(p);
      else if (all.length > 1) addFeatures('path', all, t('Draw river'));
      else if (tool === 'river') addFeature('path', all[0], t('Draw river'));
      // (a road drawn over fields parts them: it runs between two fields, not over one)
      else addRoad(all[0], t('Draw road'));
      if (tool === 'river') track('river_drawn', { follow: st.riverFollow ? 'on' : 'off', carve: st.riverCarve ? 'on' : 'off', into: snapped.outlet?.kind === 'path' ? 'river' : snapped.outlet ? 'water' : 'land' });
      if (tool === 'road') track('road_drawn', { snap: startOn ? (endOn ? 'both' : 'start') : endOn ? 'end' : 'none', kind: like ? 'as_joined' : 'own', lay: st.pathDefaults.road.straight ? 'straight' : 'curve' });
      st.select(all.map((p) => ({ kind: 'path' as const, id: p.id })));
    } else if (tool === 'territory' && pts.length >= 3) addTerritory(pts);
  }

  /** A new territory with this outline; with `seed`, one filled between the borders around that point. */
  function addTerritory(pts: Vec2[], seed?: Vec2) {
    const st = useEditor.getState();
    const zoom = editor.zoom;
    const d = st.territoryDefaults;
    const count = Object.keys(useDoc.getState().doc.territories).length;
    const terr: Territory = {
      id: uid('terr-'),
      name: t('New realm {n}', { n: count + 1 }),
      type: d.type,
      points: pts,
      color: d.color,
      fillOpacity: 0.22,
      borderColor: darken(d.color),
      borderStyle: d.borderStyle,
      borderWidth: 2,
      showLabel: true,
      labelSize: 26 / zoom,
      labelPos: null,
      description: '',
      hidden: false,
      locked: false,
      // (its edge is the borders and the shore: no line of its own over them)
      ...(seed ? { seed, fillOnly: true } : {}),
    };
    // one more piece of the selected territory's realm (an island of it): its name and colours, and its name on the map only where it lies far from the rest
    const host = d.piece && st.selection.length === 1 && st.selection[0].kind === 'territory' ? useDoc.getState().doc.territories[st.selection[0].id] : null;
    if (host) {
      terr.showLabel = false;
      terr.labelSize = autoNameSize(pts, host.labelSize);
      useDoc.getState().commit(t('Draw territory'), (doc) => ({ territories: joinRealm({ ...doc.territories, [terr.id]: terr }, [terr.id], host.id, () => uid('realm-')) }));
    } else addFeature('territory', terr, t('Draw territory'));
    st.select([{ kind: 'territory', id: terr.id }]);
  }

  /** Territory tool, filling: the land under the click, as far as the borders and the shore, becomes a realm. */
  function fillRealm(x: number, y: number) {
    const st = useEditor.getState();
    const px = editor.model!.geo.wrapX(x);
    const { region, taken } = fillAt(px, y);
    if (taken) {
      st.select([{ kind: 'territory', id: taken.id }]);
      st.notify(t('This land is a realm already: {name}.', { name: taken.name }));
      return;
    }
    if (!region || region.points.length < 3) {
      st.notify(t('Click on land: a realm is filled as far as the borders and the shore.'));
      return;
    }
    addTerritory(region.points, [px, y]);
  }

  /** The pointer gone from the map, or another tool taken up: what is shown at the pointer of a road laid straight goes, but a draft being drawn stays. */
  function leave() {
    if (draft || !s.overlay().state.draft) return;
    s.overlay().set({ draft: null, snap: null });
    editor.requestRender();
  }

  return {
    get draft() {
      return draft;
    },
    down,
    hover,
    leave,
    dblclick,
    syncCrests,
    showDraft,
    finishDraft,
    cancelDraft,
  };
}

export type DrawTool = ReturnType<typeof drawTool>;
