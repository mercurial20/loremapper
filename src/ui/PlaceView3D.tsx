import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { clamp } from '../core/math';
import { formatHeight, formatLength } from '../core/units';
import { areaLands } from '../editor/areaLands';
import { pickedBuildings, turnInHand } from '../editor/buildingPick';
import { editor } from '../editor/Editor';
import { inside } from '../model/areas';
import { buildingsOf, isFenceRun, isWall, type Building } from '../model/buildings';
import { plotsOf, type Plot } from '../model/plots';
import { PlaceRenderer3D, type Place3DStats } from '../render/place3d/PlaceRenderer3D';
import { extractPlace3D, sceneRoads } from '../render/place3d/sceneData';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { useHeld } from '../store/held';
import { lightsUp, useHoliday } from '../store/holiday';
import type { PathFeature } from '../model/types';
import { MapKeys, type DraftKeys } from './MapKeys';
import { Stick3D } from './Stick3D';
import type { TouchKey } from './touchKeys';
import { N_ } from '../i18n/mark';
import { useDevice } from './useDevice';
import { createPlace3DBuild, type Place3DBuildController } from './place3dBuild';
import { createPlace3DRoad, type Place3DRoadController } from './place3dRoad';

const CLICK_PX = 5;
const WHEEL_TURN = (5 * Math.PI) / 180;
const WHEEL_PER_TURN = 40;
/** The key the Building tool asks to be held in the view, as a touch screen offers it (the frame of the map's Building tool has no place here). */
const BUILD_3D_KEYS: TouchKey[] = [{ key: 'shift', name: N_('A row along the road') }];

/**
 * Full-stage 3D view of the detail place currently entered (`insideArea`), supporting
 * free viewing (Orbit / Walk about the place, a Flight over it and out across the world) and
 * interactive 3D building placement, smart snapping, wall-chain laying, picking, moving, and
 * live property editing synced 1:1 with 2D & Undo/Redo.
 */
export function PlaceView3D() {
  const { t } = useTranslation();
  const areaId = useEditor((s) => s.insideArea);
  const mode = useEditor((s) => s.place3DMode);
  const sun = useEditor((s) => s.place3DSun);
  const relief = useEditor((s) => s.place3DRelief);
  const resetRev = useEditor((s) => s.place3DResetRev);
  const readOnly = useEditor((s) => s.readOnly);
  const tool = useEditor((s) => s.tool);
  const buildingMode = useEditor((s) => s.buildingMode);
  const pickCount = useEditor((s) => s.buildingPick.length);
  const wallToolActive = useEditor((s) => s.buildingInHand && !s.buildingPick.length && (isWall(s.buildingShape) || isFenceRun(s.buildingShape)));
  const styleId = useDoc((s) => s.doc.view.style);
  const building3D = !readOnly && tool === 'building' && buildingMode === 'buildings';
  const road3D = !readOnly && tool === 'road';
  const { touch } = useDevice();

  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const compassRef = useRef<SVGSVGElement>(null);
  const visRef = useRef<HTMLSpanElement>(null);
  const lastVisKmRef = useRef(-1);
  const lastHeightRef = useRef(-1);
  const rendererRef = useRef<PlaceRenderer3D | null>(null);
  const buildRef = useRef<Place3DBuildController | null>(null);
  const roadRef = useRef<Place3DRoadController | null>(null);
  const sceneKey = `${areaId ?? ''}:${styleId}`;
  const [viewState, setViewState] = useState<{ key: string; error: string | null; stats: Place3DStats | null }>({
    key: '',
    error: null,
    stats: null,
  });
  const [subMode, setSubMode] = useState<'idle' | 'wall' | 'move'>('idle');
  const [roadLaying, setRoadLaying] = useState(false);
  const loading = viewState.key !== sceneKey;
  const error = loading ? null : viewState.error;
  const stats = loading ? null : viewState.stats;

  // Sync live 3D view controls into the active renderer.
  useEffect(() => {
    rendererRef.current?.setMode(mode);
  }, [mode]);

  // (counted, see place_3d in analytics.ts: the view opened and left, and of the visit what the leaving tells; each
  // camera, time of day and height of the land chosen after the first; building begun, the Road tool taken up)
  const visit = useRef({ opened: false, closed: false, leaving: 0, at: 0, cameras: new Set<string>(), built: false, road: false, frames: [] as number[], farthestM: 0 });
  const counted = useRef<{ mode: string; sun: string; relief: number } | null>(null);
  useEffect(() => {
    const was = counted.current;
    if (was && was.mode !== mode) track('place_3d', { action: 'camera', camera: mode });
    if (was && was.sun !== sun) track('place_3d', { action: 'sun', sun });
    if (was && was.relief !== relief) track('place_3d', { action: 'relief', relief: String(relief) as '1' | '1.5' | '2' | '3' });
    counted.current = { mode, sun, relief };
    visit.current.cameras.add(mode);
  }, [mode, sun, relief]);
  useEffect(() => {
    if (!building3D) return;
    track('place_3d', { action: 'build' });
    visit.current.built = true;
  }, [building3D]);
  useEffect(() => {
    if (!road3D) return;
    track('place_3d', { action: 'road' });
    visit.current.road = true;
  }, [road3D]);

  useEffect(() => {
    rendererRef.current?.setSun(sun);
  }, [sun]);

  useEffect(() => {
    rendererRef.current?.setReliefScale(relief);
  }, [relief]);

  useEffect(() => {
    if (resetRev <= 0) return;
    track('place_3d', { action: 'reset' });
    rendererRef.current?.camera.reset(false);
    // (the frame of the whole place is the orbit's: the bar is told so)
    if (useEditor.getState().place3DMode !== 'orbit') useEditor.getState().set({ place3DMode: 'orbit' });
  }, [resetRev]);

  // Mount & build the 3D scene for the active detail place.
  useEffect(() => {
    if (!areaId) return;
    let cancelled = false;
    const key = `${areaId}:${styleId}`;
    const tally = visit.current;

    const syncSubMode = () => {
      const ctrl = buildRef.current;
      const next = ctrl?.moving() ? 'move' : ctrl?.layingWall() ? 'wall' : 'idle';
      setSubMode((cur) => (cur === next ? cur : next));
      setRoadLaying(roadRef.current?.laying() ?? false);
    };

    /** Whether the roads of one document are others than those of another: one drawn, changed or taken away (a river or a border changed is none of the view's roads). */
    const roadsDiffer = (a: Record<string, PathFeature>, b: Record<string, PathFeature>): boolean => {
      if (a === b) return false;
      for (const k in a) if (a[k].kind === 'road' && a[k] !== b[k]) return true;
      for (const k in b) if (b[k].kind === 'road' && !(k in a)) return true;
      return false;
    };

    const gatherPlaceContents = (): { buildings: Building[]; plots: Plot[] } | null => {
      const world = editor.model;
      const areas = useDoc.getState().doc.areas;
      const root = areas[areaId];
      if (!world || !root) return null;
      const buildings: Building[] = [];
      const plots: Plot[] = [];
      for (const a of Object.values(areas)) {
        if (a.id !== areaId && !inside(world.geo, a, root)) continue;
        for (const b of Object.values(buildingsOf(a))) buildings.push(b);
        for (const p of Object.values(plotsOf(a))) plots.push(p);
      }
      return { buildings, plots };
    };

    const syncPickedHighlight = () => {
      const renderer = rendererRef.current;
      const world = editor.model;
      const areas = useDoc.getState().doc.areas;
      const root = areas[areaId];
      if (!renderer || !world || !root) return;
      const st = useEditor.getState();
      if (st.tool !== 'building' || st.buildingMode !== 'buildings') {
        renderer.setPicked([]);
        return;
      }
      const list = pickedBuildings()
        .filter((p) => {
          const a = areas[p.area];
          return !!a && (a.id === areaId || inside(world.geo, a, root));
        })
        .map((p) => p.b);
      renderer.setPicked(list);
    };

    const mount = async () => {
      const world = editor.model;
      const doc = useDoc.getState().doc;
      const meta = useDoc.getState().meta;
      const area = doc.areas[areaId];
      if (!world || !area) {
        if (!cancelled) setViewState({ key, error: t('Could not open 3D view for this place.'), stats: null });
        track('place_3d', { action: 'failed', why: 'other' });
        return;
      }

      const land = areaLands.get(areaId) ?? (await areaLands.open(areaId));
      if (cancelled) return;
      if (!land || !canvasRef.current || !hostRef.current) {
        setViewState({ key, error: t('Could not load this place’s terrain for 3D view.'), stats: null });
        track('place_3d', { action: 'failed', why: 'ground' });
        return;
      }

      try {
        const seed = ((meta?.seed ?? 0) % 1000) + 0.5;
        const scene = extractPlace3D(area, land, world, doc, editor.rivers?.grid ?? null, seed, areaLands.surface(areaId) ?? null);
        scene.festive = lightsUp();

        // Start 3D camera looking at where the user was looking in 2D if zoomed inside the place,
        // or framing the built settlement if the place has buildings and 2D was showing the whole place.
        let initialFocus: { x: number; z: number; spanM?: number } | undefined;
        const cam2d = editor.renderer?.camera;
        const placeSpan = Math.max(scene.widthM, scene.depthM);
        if (cam2d) {
          const [fx, fz] = scene.worldTo3D(cam2d.x, cam2d.y);
          if (Math.abs(fx) <= scene.halfW && Math.abs(fz) <= scene.halfD) {
            const viewM = (Math.min(cam2d.viewW, cam2d.viewH) / Math.max(1e-4, cam2d.zoom)) * scene.scale.my;
            if (viewM < placeSpan * 0.75) {
              initialFocus = { x: fx, z: fz, spanM: clamp(viewM * 1.15, 70, placeSpan) };
            }
          }
        }
        if (!initialFocus && scene.buildings.length > 0) {
          let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
          for (const b of scene.buildings) {
            const [bx, bz] = scene.worldTo3D(b.x, b.y);
            if (bx < x0) x0 = bx;
            if (bx > x1) x1 = bx;
            if (bz < z0) z0 = bz;
            if (bz > z1) z1 = bz;
          }
          const bSpan = Math.max(140, Math.hypot(x1 - x0, z1 - z0) * 0.95);
          initialFocus = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, spanM: Math.min(placeSpan, bSpan) };
        }

        const renderer = new PlaceRenderer3D(canvasRef.current, scene, initialFocus);
        const st = useEditor.getState();
        renderer.setMode(st.place3DMode);
        renderer.setSun(st.place3DSun);
        renderer.setReliefScale(st.place3DRelief);
        renderer.resize(hostRef.current.clientWidth, hostRef.current.clientHeight);
        lastVisKmRef.current = -1;
        renderer.onCamera((yaw, camMode, visKm) => {
          if (compassRef.current) {
            const deg = (yaw * 180) / Math.PI;
            compassRef.current.style.transform = `rotate(${deg.toFixed(1)}deg)`;
          }
          // (a flight: how high above the ground, told in round numbers so the line does not flicker)
          let heightKey = -1;
          if (camMode === 'fly') {
            const h = renderer.flightState().heightM;
            const step = h < 100 ? 1 : h < 1000 ? 10 : h < 10_000 ? 100 : 1000;
            heightKey = Math.round(h / step) * step;
          }
          if (visRef.current && (visKm !== lastVisKmRef.current || heightKey !== lastHeightRef.current)) {
            lastVisKmRef.current = visKm;
            lastHeightRef.current = heightKey;
            const units = useEditor.getState().units;
            const high = heightKey < 0 ? '' : ` · ${t('{h} above the ground', { h: heightKey < 1000 ? formatHeight(heightKey, units) : formatLength(heightKey / 1000, units) })}`;
            visRef.current.textContent = `${high} · ${t('Visibility ~{km} km', { km: visKm })}`;
          }
        });
        rendererRef.current = renderer;
        // (a phone or a tablet short of memory takes the graphics away: said, with the way back, instead of a view that stands still)
        canvasRef.current.addEventListener(
          'webglcontextlost',
          (e) => {
            e.preventDefault();
            if (cancelled) return;
            setViewState({ key, error: t('This device took the 3D view’s graphics away: it ran short of memory. The map is as it was. Close other tabs or apps and open the view again.'), stats: null });
            track('place_3d', { action: 'failed', why: 'lost' });
          },
          { once: true },
        );
        buildRef.current = createPlace3DBuild(areaId, () => rendererRef.current);
        roadRef.current = createPlace3DRoad(() => rendererRef.current);
        syncPickedHighlight();
        setViewState({ key, error: null, stats: { ...renderer.stats } });
        if (!visit.current.opened) {
          visit.current.opened = true;
          visit.current.at = performance.now();
          const n = scene.buildings.length;
          track('place_3d', { action: 'open', built: n === 0 ? 'none' : n < 50 ? 'under_50' : n <= 500 ? '50_500' : 'over_500' });
        }
      } catch (e) {
        console.error('PlaceView3D init failed', e);
        if (!cancelled) setViewState({ key, error: e instanceof Error ? e.message : String(e), stats: null });
        // (the browser's 3D graphics refused: no WebGL2, or a shader it would not take)
        track('place_3d', { action: 'failed', why: /webgl|shader/i.test(String(e)) ? 'graphics' : 'other' });
      }
    };

    void mount();

    // Live incremental sync whenever buildings/plots change (from 3D clicks, BuildingOptions sliders, or Undo/Redo),
    // and whenever the roads do (one laid in the view, changed in the panel, undone).
    const unsubDoc = useDoc.subscribe((cur, prev) => {
      const renderer = rendererRef.current;
      if (!renderer) return;
      const built = cur.doc.areas !== prev.doc.areas;
      const roads = roadsDiffer(cur.doc.paths, prev.doc.paths) || cur.doc.systemLayers.roads.visible !== prev.doc.systemLayers.roads.visible;
      if (!built && !roads) return;
      let nextStats: Place3DStats | null = null;
      const data = built ? gatherPlaceContents() : null;
      if (data) {
        const prevCount = renderer.scene.buildings.length;
        const plotsChanged = data.plots.length !== renderer.scene.plots.length;
        nextStats = renderer.syncBuildings(data.buildings, plotsChanged ? data.plots : undefined, data.buildings.length !== prevCount);
        syncPickedHighlight();
        buildRef.current?.refresh();
      }
      if (roads) {
        const sc = renderer.scene;
        const now = sceneRoads(cur.doc, sc.worldTo3D, sc.halfW, sc.halfD);
        nextStats = renderer.syncRoads(now.roads, now.squares);
        roadRef.current?.refresh();
      }
      syncSubMode();
      if (nextStats) setViewState((vs) => (vs.key === key ? { ...vs, stats: nextStats } : vs));
    });

    const unsubEd = useEditor.subscribe((st, was) => {
      const ctrl = buildRef.current;
      if (!ctrl) return;
      // (the Road tool put down gives up the road being laid; its settings changed, the road is shown by them)
      if (st.tool !== was.tool || st.pathDefaults !== was.pathDefaults || st.snap !== was.snap) roadRef.current?.refresh();
      if (st.tool !== was.tool || st.buildingMode !== was.buildingMode) {
        if (!ctrl.active()) ctrl.reset();
        else ctrl.refresh();
        syncPickedHighlight();
        syncSubMode();
        return;
      }
      if (st.buildingPick !== was.buildingPick) {
        if (!st.buildingPick.length && ctrl.moving()) ctrl.cancelActive();
        syncPickedHighlight();
        ctrl.refresh();
        syncSubMode();
      }
      if (st.buildingShape !== was.buildingShape || st.wallTowers !== was.wallTowers || st.buildingInHand !== was.buildingInHand || st.snap !== was.snap) {
        if (ctrl.layingWall() && !(isWall(st.buildingShape) || isFenceRun(st.buildingShape))) ctrl.finishWall();
        ctrl.refresh();
        syncSubMode();
      }
    });

    const unsubLights = useHoliday.subscribe(() => rendererRef.current?.setFestive(lightsUp()));

    const host = hostRef.current;
    const ro = host
      ? new ResizeObserver(() => {
          if (hostRef.current) rendererRef.current?.resize(hostRef.current.clientWidth, hostRef.current.clientHeight);
        })
      : null;
    if (host && ro) ro.observe(host);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      const ctrl = buildRef.current;

      const road = roadRef.current;
      if (e.key === 'Alt') {
        ctrl?.refresh(true);
        road?.refresh(true);
        return;
      }
      // (a road being laid: Enter ends it, Backspace takes its last point away, Esc gives it up)
      if (road?.active() && ((e.key === 'Enter' && road.finish()) || (e.key === 'Backspace' && road.back()) || (e.key === 'Escape' && road.cancel()))) {
        syncSubMode();
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        if (ctrl?.cancelActive()) {
          syncSubMode();
          e.preventDefault();
          return;
        }
        const st = useEditor.getState();
        if (st.buildingPick.length) {
          st.set({ buildingPick: [] });
          e.preventDefault();
          return;
        }
        // (then what is in hand is put down, as on the map: a click picks, and places nothing)
        if (st.tool === 'building' && st.buildingMode === 'buildings' && st.buildingInHand) {
          st.set({ buildingInHand: false });
          e.preventDefault();
          return;
        }
        if (st.tool === 'building' || st.tool === 'road') {
          st.setTool('select');
          e.preventDefault();
          return;
        }
        st.set({ placeView3D: false });
        e.preventDefault();
        return;
      }
      if (e.key === 'Enter' && ctrl?.finishWall()) {
        syncSubMode();
        e.preventDefault();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyM' && ctrl?.active() && !ctrl.moving() && useEditor.getState().buildingPick.length > 0) {
        if (ctrl.startMove()) {
          syncSubMode();
          e.preventDefault();
        }
        return;
      }
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        rendererRef.current?.setKey(e.code, true);
        if (e.code.startsWith('Arrow')) e.preventDefault();
      } else if ((e.code === 'Space' || e.code === 'KeyC') && useEditor.getState().place3DMode === 'fly') {
        // (a flight's own: Space rises, C sinks)
        rendererRef.current?.setKey(e.code, true);
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      rendererRef.current?.setKey(e.code, false);
      if (e.key === 'Alt') {
        buildRef.current?.refresh(false);
        roadRef.current?.refresh(false);
      }
    };
    const onBlur = () => rendererRef.current?.clearKeys();

    let wheelTurnAccum = 0;
    const canvas = canvasRef.current;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      const renderer = rendererRef.current;
      if (!renderer) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const dy = e.deltaY * unit;
      // Shift + Wheel rotates the building in hand (or picked building) in 3D Build mode!
      if (e.shiftKey && buildRef.current?.active()) {
        wheelTurnAccum += dy;
        const steps = Math.trunc(wheelTurnAccum / WHEEL_PER_TURN);
        if (steps) {
          wheelTurnAccum -= steps * WHEEL_PER_TURN;
          turnInHand(steps * WHEEL_TURN);
          buildRef.current.refresh(e.altKey);
        }
        return;
      }
      renderer.camera.zoom(Math.exp(dy * (e.ctrlKey ? 0.006 : 0.0014)));
    };
    canvas?.addEventListener('wheel', onWheelNative, { passive: false });

    // Capture phase so PlaceView3D cancels active wall/move state on Escape before global keyboard handler runs.
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      cancelled = true;
      unsubDoc();
      unsubEd();
      unsubLights();
      ro?.disconnect();
      canvas?.removeEventListener('wheel', onWheelNative);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      buildRef.current?.reset();
      buildRef.current = null;
      roadRef.current?.cancel();
      roadRef.current = null;
      // (what this renderer saw of the visit is kept for the leaving: the view may be built again, for another style)
      const seen = rendererRef.current?.visit();
      if (seen) {
        if (seen.fps !== null) tally.frames.push(seen.fps);
        tally.farthestM = Math.max(tally.farthestM, seen.farthestM);
      }
      rendererRef.current?.destroy();
      rendererRef.current = null;
      useEditor.getState().set({ cursor: null });
    };
  }, [areaId, styleId, t]);

  // The view left (after the renderer above is taken down, which hands over what it saw), or the page closed with the
  // view open: the visit is told, once. Told a moment after the view is taken down, and not at all if it is set up
  // again at once: in development React takes every view down and sets it up again as soon as it is shown.
  useEffect(() => {
    const v = visit.current;
    window.clearTimeout(v.leaving);
    const leave = () => {
      if (!v.opened || v.closed) return;
      v.closed = true;
      const live = rendererRef.current?.visit();
      const fpsAll = live && live.fps !== null ? [...v.frames, live.fps] : v.frames;
      const fps = fpsAll.length ? Math.min(...fpsAll) : null;
      const farM = Math.max(v.farthestM, live?.farthestM ?? 0);
      const s = (performance.now() - v.at) / 1000;
      const cams = (['orbit', 'walk', 'fly'] as const).filter((c) => v.cameras.has(c));
      track('place_3d', {
        action: 'close',
        stay: s < 10 ? 'under_10s' : s < 60 ? '10_60s' : s < 300 ? '1_5m' : s < 900 ? '5_15m' : 'over_15m',
        fps: fps === null ? 'unknown' : fps < 15 ? 'under_15' : fps < 30 ? '15_30' : fps < 50 ? '30_50' : 'over_50',
        cameras: cams.length === 3 ? 'all' : (cams.join('_') as 'orbit' | 'walk' | 'fly' | 'orbit_walk' | 'orbit_fly' | 'walk_fly'),
        far: farM <= 0 ? 'place' : farM < 5000 ? 'near' : farM < 50000 ? 'far' : 'world',
        did: v.built && v.road ? 'both' : v.built ? 'built' : v.road ? 'road' : 'looked',
      });
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      v.leaving = window.setTimeout(leave, 0);
    };
  }, []);

  // Pointer, click-vs-drag, wheel & multi-touch navigation isolated cleanly on the 3D canvas.
  const pointers = useRef(new Map<number, { x: number; y: number; button: number }>());
  const pressInfo = useRef<{ id: number; startX: number; startY: number; button: number; moved: boolean } | null>(null);
  const dragMode = useRef<'none' | 'rotate' | 'pan'>('none');
  const lastPinch = useRef<{ dist: number; cx: number; cy: number } | null>(null);
  const hoverStamp = useRef(0);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button });

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      lastPinch.current = { dist: Math.hypot(b.x - a.x, b.y - a.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      dragMode.current = 'none';
      pressInfo.current = null;
      return;
    }
    pressInfo.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, button: e.button, moved: false };
    // In 3D Build mode, Shift+Click places along a road / multi-selects, so don't treat Shift+LMB as pan until dragged.
    const isBuild = buildRef.current?.active() ?? false;
    dragMode.current = e.button === 2 || e.button === 1 || (!isBuild && e.shiftKey) ? 'pan' : 'rotate';
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    const prev = pointers.current.get(e.pointerId);
    if (prev) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;

      if (pointers.current.size === 2 && lastPinch.current) {
        const [a, b] = [...pointers.current.values()];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        if (lastPinch.current.dist > 4 && dist > 4) {
          renderer.camera.zoom(lastPinch.current.dist / dist);
        }
        renderer.camera.dragPan(cx - lastPinch.current.cx, cy - lastPinch.current.cy, e.currentTarget.clientHeight);
        lastPinch.current = { dist, cx, cy };
        return;
      }

      if (pressInfo.current && pressInfo.current.id === e.pointerId && !pressInfo.current.moved) {
        if (Math.hypot(e.clientX - pressInfo.current.startX, e.clientY - pressInfo.current.startY) < CLICK_PX) {
          return;
        }
        pressInfo.current.moved = true;
        // Hide placement ghost cleanly while orbiting or panning the camera.
        renderer.setGhost(null, true);
      }

      if (dragMode.current === 'rotate') renderer.camera.dragRotate(dx, dy);
      else if (dragMode.current === 'pan') renderer.camera.dragPan(dx, dy, e.currentTarget.clientHeight);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // Live 60 fps 3D building ghost preview when Build mode is active.
    const ctrl = buildRef.current;
    if (ctrl?.active()) {
      ctrl.hover(sx, sy, rect.width, rect.height, e.altKey);
    }
    if (roadRef.current?.active()) roadRef.current.hover(sx, sy, rect.width, rect.height, e.altKey);

    // Lightly throttled terrain hover raycast so the status bar shows real elevation & biome.
    const now = performance.now();
    if (now - hoverStamp.current < 48) return;
    hoverStamp.current = now;
    const hit = renderer.camera.raycastTerrain(sx, sy, rect.width, rect.height);
    if (!hit) {
      useEditor.getState().set({ cursor: null });
      return;
    }
    const sc = renderer.scene;
    const inPlace = Math.abs(hit[0]) <= sc.halfW && Math.abs(hit[2]) <= sc.halfD;
    const [wx, wy] = inPlace ? sc.toWorld(hit[0], hit[2]) : sc.toWorldFar(hit[0], hit[2]);
    const world = editor.model;
    if (!world) return;
    const lat = world.geo.lat(wy);
    const lon = world.geo.lon(wx);
    const groundAbs = sc.worldHeightAt(hit[0], hit[2]) + sc.refY;
    const waterRel = sc.worldWaterAt(hit[0], hit[2]);
    const elevOverSea = groundAbs - sc.seaLevel;
    let bestBiome = -1;
    let bestShare = 0.16;
    for (let c = 0; c < 8; c++) {
      const share = sc.worldBiomeAt(hit[0], hit[2], c);
      if (share > bestShare) {
        bestShare = share;
        bestBiome = c;
      }
    }
    const dry = sc.worldDryAt(hit[0], hit[2]);
    useEditor.getState().set({
      cursor: {
        x: wx,
        y: wy,
        lat,
        lon,
        elevation: elevOverSea,
        biome: bestBiome,
        fog: 0,
        lake: waterRel !== null && Math.abs(waterRel + sc.refY - sc.seaLevel) > 0.05 ? waterRel + sc.refY : null,
        dry,
      },
    });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    pointers.current.delete(e.pointerId);
    const press = pressInfo.current;
    if (press && press.id === e.pointerId) {
      pressInfo.current = null;
      const ctrl = buildRef.current;
      const road = roadRef.current;
      if (!press.moved && road?.active()) {
        // (the Road tool in hand: a click puts a point of the road, a right click ends it)
        const rect = e.currentTarget.getBoundingClientRect();
        if (press.button === 0) road.click(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, e.altKey || useHeld.getState().alt);
        else if (press.button === 2) road.finish();
        setRoadLaying(road.laying());
      } else if (!press.moved && ctrl?.active()) {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        if (press.button === 0) {
          // (on a touch screen the keys are buttons on the view: see store/held.ts)
          ctrl.click(sx, sy, rect.width, rect.height, e.shiftKey || useHeld.getState().shift, e.altKey || useHeld.getState().alt);
          const nextSub = ctrl.moving() ? 'move' : ctrl.layingWall() ? 'wall' : 'idle';
          setSubMode(nextSub);
        } else if (press.button === 2) {
          if (ctrl.cancelActive()) {
            setSubMode('idle');
          } else if (useEditor.getState().buildingPick.length) {
            useEditor.getState().set({ buildingPick: [] });
          }
          ctrl.hover(sx, sy, rect.width, rect.height, e.altKey);
        }
      } else if (press.moved && ctrl?.active()) {
        const rect = e.currentTarget.getBoundingClientRect();
        ctrl.hover(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height, e.altKey);
      }
    }
    if (pointers.current.size < 2) lastPinch.current = null;
    if (pointers.current.size === 0) dragMode.current = 'none';
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (buildRef.current?.active() || roadRef.current?.active()) return;
    const renderer = rendererRef.current;
    if (!renderer) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = renderer.camera.raycastTerrain(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
    const sc = renderer.scene;
    // (a flight goes towards any point of the world; the other cameras keep to the place)
    if (hit && (renderer.camera.mode === 'fly' || (Math.abs(hit[0]) <= sc.halfW && Math.abs(hit[2]) <= sc.halfD))) {
      renderer.camera.focusOn(hit[0], hit[2]);
    }
  };

  /** The view's keys held by the stick and its buttons (see Stick3D). */
  const setKey = useCallback((code: string, down: boolean) => rendererRef.current?.setKey(code, down), []);
  /** What is being done in the view, as the buttons that stand for its keys where there is no keyboard: a road or a wall being laid, a building carried. */
  const subOf = (ctrl: Place3DBuildController) => (ctrl.moving() ? 'move' : ctrl.layingWall() ? 'wall' : 'idle');
  const draft: DraftKeys | null =
    road3D && roadLaying
      ? {
          finish: () => (roadRef.current?.finish(), setRoadLaying(!!roadRef.current?.laying())),
          shorten: () => (roadRef.current?.back(), setRoadLaying(!!roadRef.current?.laying())),
          cancel: () => (roadRef.current?.cancel(), setRoadLaying(!!roadRef.current?.laying())),
        }
      : building3D && subMode !== 'idle'
        ? {
            finish: subMode === 'wall' ? () => (buildRef.current?.finishWall(), buildRef.current && setSubMode(subOf(buildRef.current))) : undefined,
            cancel: () => (buildRef.current?.cancelActive(), buildRef.current && setSubMode(subOf(buildRef.current))),
          }
        : null;

  let hintText: string;
  if (touch) {
    // (no keys to name: what the fingers do)
    hintText = road3D
      ? t('Tap the ground: the next point of the road · One finger: turn the view · Two: move and zoom')
      : building3D
        ? t('Tap: place or pick · One finger: turn the view · Two: move and zoom')
        : mode === 'orbit'
          ? t('One finger: turn the view · Two: move and zoom · The stick: move over the ground')
          : t('One finger: look around · The stick: go · Two fingers: move and zoom');
  } else if (road3D) {
    hintText = roadLaying
      ? t('Road in 3D: click the next point · Enter / Double-click / Right-click: finish · Backspace: one point back · Alt: free · Esc: give up')
      : t('Road in 3D: click on the ground to begin a road · Alt: free of other roads · Drag: turn the view · Esc: view');
  } else if (building3D) {
    if (subMode === 'move') {
      hintText = t('Move building: click to drop · R / Shift+Wheel: rotate · Alt: free · Esc / Right-click: cancel');
    } else if (subMode === 'wall' || wallToolActive) {
      hintText = t('Wall in 3D: click corners to lay · Enter / Right-click / Esc: finish · Alt: free · Drag: orbit');
    } else if (pickCount > 0) {
      hintText = t('Selected ({n}): edit in panel · M: move · R / Shift+Wheel: rotate · Del: delete · Click ground: place · Esc: clear', { n: pickCount });
    } else {
      hintText = t('Click: place / pick · Shift+Click road: row · R / Shift+Wheel: rotate · Alt: free · Drag: orbit · Esc: view');
    }
  } else if (mode === 'fly') {
    hintText = t('Drag: look · WASD: fly · E / Q: up / down · Shift: faster · Wheel: forward / back · Double-click: fly there · V: orbit · Esc: 2D');
  } else if (mode === 'walk') {
    hintText = t('Drag: look · WASD / arrows: walk · Shift: faster · Wheel: height · B: build · V: fly · Esc: 2D');
  } else {
    hintText = t('Drag: orbit · Right-drag: pan · Wheel: zoom · WASD: move · Double-click: focus · B: build · V: walk · Esc: 2D');
  }

  return (
    <div className="place-3d-host" ref={hostRef}>
      <canvas
        ref={canvasRef}
        className={'place-3d-canvas' + (building3D || road3D ? ' building' : '')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          buildRef.current?.leave();
          roadRef.current?.leave();
          useEditor.getState().set({ cursor: null });
        }}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      />

      {loading && !error && (
        <div className="place-3d-overlay" role="status">
          <span>{t('Building 3D view…')}</span>
        </div>
      )}

      {error && (
        <div className="place-3d-overlay error" role="alert">
          <p>{error}</p>
          <button className="btn small primary" onClick={() => useEditor.getState().set({ placeView3D: false })}>
            {t('Back to 2D')}
          </button>
        </div>
      )}

      {!loading && !error && (
        <>
          <div className="place-3d-hint" aria-hidden="true">
            {hintText}
            {stats && stats.buildings > 0 && ` · ${t('{n} buildings', { n: stats.buildings })}`}
            <span ref={visRef} />
          </div>

          {touch && <Stick3D setKey={setKey} fly={mode === 'fly'} />}
          <MapKeys keys={building3D ? BUILD_3D_KEYS : undefined} draft={draft} />

          <button
            type="button"
            className="place-3d-compass"
            onClick={() => rendererRef.current?.camera.faceNorth()}
            title={t('Align North')}
            aria-label={t('Align North')}
          >
            <svg ref={compassRef} width="34" height="34" viewBox="0 0 36 36">
              <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.2" />
              <polygon points="18,4 22,18 18,15 14,18" fill="#e05a3a" />
              <polygon points="18,32 22,18 18,21 14,18" fill="currentColor" fillOpacity="0.45" />
              <text x="18" y="12.5" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#fff">
                N
              </text>
            </svg>
          </button>
        </>
      )}
    </div>
  );
}
