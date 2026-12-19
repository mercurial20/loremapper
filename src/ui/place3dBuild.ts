import { fenceOfKind, track } from '../analytics';
import { uid } from '../core/math';
import { mayStand, movePicked, pickedBuildings, type Picked } from '../editor/buildingPick';
import { addBuilding, allBuildings, buildAlongRoad, buildingAt, changeBuildings, placeAt, refusalText, roadLines, scaleAt, whyNot } from '../editor/buildings';
import { editor } from '../editor/Editor';
import { t } from '../i18n';
import { inside } from '../model/areas';
import { buildingsOf, isFenceGate, isFenceRun, isGatehouse, isWall, isWallJoint, type Building } from '../model/buildings';
import { settleBeside, snapBeside, snapToRoad, type RoadLine } from '../model/buildingRules';
import { fenceAnchor, fenceReach } from '../model/fences';
import { plotsOf } from '../model/plots';
import { anchorAt, astrideRoad, cornerTower, cutWall, ontoWall, partedBy, sameAnchor, setsInto, wallStep, type WallAnchor } from '../model/walls';
import type { PlaceRenderer3D } from '../render/place3d/PlaceRenderer3D';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { snaps } from '../tools/reach';

/*
 * Interactive 3D building placement, smart snapping, wall-chain laying,
 * 3D picking, and live move controller for PlaceView3D.
 *
 * Reuses Loremapper's exact 2D building model, snapping rules, slope/water
 * checks, and undoable editor commands so anything built in 3D syncs 1:1
 * with the 2D map and history stack.
 *
 * It works as the Building tool does on the map (see tools/buildingTool.ts and buildingWall.ts),
 * in its three states: a building in hand (a click places it, and it stays in hand), one picked
 * or several (the options are theirs; a click on open ground lets go of them), nothing in hand (a
 * click picks and does nothing else). A wall or a fence in hand is laid from corner to corner; a
 * tower or a gatehouse is set into a wall and a gate into a fence; what is placed is drawn to
 * roads and neighbours by the same switch (EditorState.snap), Alt turning it the other way.
 */

export interface Place3DBuildController {
  /** Whether 3D building placement mode is currently active. */
  active(): boolean;
  /** Whether a wall chain is currently mid-lay. */
  layingWall(): boolean;
  /** Whether picked building(s) are currently attached to the cursor in Move mode. */
  moving(): boolean;
  /** Update the 3D placement/wall/move ghost as the pointer moves over the canvas. */
  hover(sx: number, sy: number, viewW: number, viewH: number, alt: boolean): void;
  /** Re-run hover at the last pointer position (e.g. after rotating or changing building kind). */
  refresh(alt?: boolean): void;
  /** Handle a short left-click in 3D build mode: place, lay wall, drop move, or pick a building. */
  click(sx: number, sy: number, viewW: number, viewH: number, shift: boolean, alt: boolean): void;
  /** Begin moving the currently picked building(s) with the cursor (`M`). Returns true if started. */
  startMove(): boolean;
  /** Finish or cancel an active wall chain or move operation. Returns true if something was active. */
  cancelActive(): boolean;
  /** Finish an active wall chain (`Enter`). Returns true if a wall was being laid. */
  finishWall(): boolean;
  /** Hide ghost when the pointer leaves the canvas. */
  leave(): void;
  /** Reset all transient build state (e.g. when switching tools or leaving 3D). */
  reset(): void;
}

export function createPlace3DBuild(areaId: string, getRenderer: () => PlaceRenderer3D | null): Place3DBuildController {
  let wallFrom: WallAnchor | null = null;
  let wallBegan: WallAnchor | null = null;
  let wallCorners = 0;

  let moveOrigin: { items: Picked[]; cx: number; cy: number; key: string } | null = null;
  let lastPtr: { sx: number; sy: number; viewW: number; viewH: number; alt: boolean } | null = null;

  const isActive = (): boolean => {
    const st = useEditor.getState();
    return !st.readOnly && st.placeView3D && st.tool === 'building' && st.buildingMode === 'buildings';
  };

  /** Check whether world point `(wx, wy)` belongs to the open detail place (or a child area inside it). */
  function targetAreaFor(wx: number, wy: number): string | null {
    const geo = editor.model?.geo;
    const areas = useDoc.getState().doc.areas;
    const root = areas[areaId];
    if (!geo || !root) return null;
    const hit = placeAt(wx, wy);
    if (!hit) return null;
    if (hit.id === areaId || inside(geo, hit, root)) return hit.id;
    return null;
  }

  /** Find which detail area owns building `id` within the open place. */
  function findAreaOf(id: string): string | null {
    const geo = editor.model?.geo;
    const areas = useDoc.getState().doc.areas;
    const root = areas[areaId];
    if (!geo || !root) return null;
    for (const a of Object.values(areas)) {
      if (a.id !== areaId && !inside(geo, a, root)) continue;
      if (buildingsOf(a)[id]) return a.id;
    }
    return null;
  }

  const shaped = (x: number, y: number, id = 'ghost'): Building => ({ id, x, y, ...useEditor.getState().buildingShape });
  const ifFree = (to: Building | null, was: Building, but?: ReadonlySet<string>): Building => (to && !whyNot(to, [], undefined, but) ? to : was);

  /** A wall or a fence in hand: the next click lays a length of it (as buildingWall's `active`). */
  const linesInHand = (): boolean => {
    const st = useEditor.getState();
    return st.buildingInHand && !st.buildingPick.length && (isWall(st.buildingShape) || isFenceRun(st.buildingShape));
  };
  const fenceInHand = (): boolean => isFenceRun(useEditor.getState().buildingShape);

  /** Where a building takes its place, as the Building tool settles one on the map: set into a wall or a fence, astride a road, beside a road or a neighbour, by the snapping switch (Alt: the other way). */
  function settled(
    b: Building,
    x: number,
    y: number,
    alt: boolean,
    fresh: boolean,
    but?: ReadonlySet<string>,
  ): { b: Building; road: RoadLine | null; into: Building[] } {
    const gate = isFenceGate(b);
    const on = useEditor.getState().snap[gate ? 'fences' : 'buildings'];
    // (a length of fence carried by hand stays where it is put)
    if ((on && alt) || isFenceRun(b)) return { b, road: null, into: [] };
    const sc = scaleAt(y);
    const others = but ? allBuildings().filter((o) => !but.has(o.id)) : allBuildings();
    if (fresh && (gate || isWallJoint(b))) {
      const onto = ontoWall(b, others, sc, x, y);
      if (onto) return { b: onto, road: null, into: partedBy(onto, others, sc) };
    }
    if (gate || isGatehouse(b)) {
      const astride = astrideRoad(b, roadLines(), sc, x, y);
      if (astride) return { b: astride, road: null, into: [] };
    }
    if (gate || !snaps(on, alt)) return { b, road: null, into: [] };
    const snap = snapToRoad(b, roadLines(), sc, x, y);
    if (snap) {
      const row = settleBeside(snap.b, snap.road, snap.side, snap.along, sc, (c) => !whyNot(c, [], undefined, but)) ?? snap.b;
      return { b: ifFree(snapBeside(row, others, sc, false), row, but), road: snap.road, into: [] };
    }
    return { b: ifFree(snapBeside(b, others, sc), b, but), road: null, into: [] };
  }

  /** Raycast into the open place's terrain; returns world `(wx, wy)` only if inside the place. */
  function groundInPlace(renderer: PlaceRenderer3D, sx: number, sy: number, viewW: number, viewH: number): [number, number] | null {
    const hit = renderer.camera.raycastTerrain(sx, sy, viewW, viewH);
    if (!hit) return null;
    const sc = renderer.scene;
    if (Math.abs(hit[0]) > sc.halfW || Math.abs(hit[2]) > sc.halfD) return null;
    return sc.toWorld(hit[0], hit[2]);
  }

  /** Pick an existing building using true 3D OBB raycast first, falling back to 2D ground footprint. */
  function pickAt3D(
    renderer: PlaceRenderer3D,
    sx: number,
    sy: number,
    viewW: number,
    viewH: number,
    wx: number | null,
    wy: number | null,
    alt: boolean,
  ): { area: string; b: Building } | null {
    let hitB = renderer.raycastBuilding(sx, sy, viewW, viewH);
    let area = hitB ? findAreaOf(hitB.id) : null;
    if (!hitB && wx !== null && wy !== null) {
      const foot = buildingAt(wx, wy);
      if (foot && targetAreaFor(foot.b.x, foot.b.y)) {
        hitB = foot.b;
        area = foot.area;
      }
    }
    if (!hitB || !area) return null;
    // With a tower or a gatehouse in hand a click on a wall sets it into the wall, and a gate into a fence: the wall is not picked.
    const st = useEditor.getState();
    if (!alt && st.buildingInHand && !st.buildingPick.length && setsInto(st.buildingShape, hitB)) return null;
    return { area, b: hitB };
  }

  // ---- Wall chain helpers (matching buildingWall.ts)

  /** Where a corner of the wall or the fence being laid would stand: joined to a tower or the end of a wall; a fence to the end of another and, by the switch, to the corners and sides of houses and yards. */
  function wallAnchor(x: number, y: number, alt: boolean): WallAnchor {
    const free: WallAnchor = { x, y, joint: null, end: null };
    const sc = scaleAt(y);
    if (!fenceInHand()) return alt ? free : anchorAt(x, y, allBuildings(), sc);
    const on = useEditor.getState().snap.fences;
    if (on && alt) return free;
    // (how far a fence reaches for what it takes hold of: as on the map at a close view, a metre and a half or so)
    return fenceAnchor(x, y, allBuildings(), Object.values(plotsOf(placeAt(x, y) ?? undefined)), sc, fenceReach(0.25), snaps(on, alt));
  }
  /** A wall is laid with a tower at each corner if towers are on; a fence has none. */
  const towered = (): boolean => useEditor.getState().wallTowers && !fenceInHand();

  function wallNext(to: WallAnchor) {
    const shape = useEditor.getState().buildingShape;
    const got = wallStep(wallFrom!, to, scaleAt(wallFrom!.y), shape, towered(), wallCorners, () => uid('bld-'));
    if (!got) return null;
    let no: { why: NonNullable<ReturnType<typeof whyNot>>; b: Building } | null = null;
    for (const b of got.made) {
      const why = whyNot(
        b,
        got.made.filter((o) => o !== b),
      );
      if (why) {
        no = { why, b };
        break;
      }
    }
    return { ...got, no };
  }

  function clearWall(renderer: PlaceRenderer3D | null): boolean {
    const was = !!wallFrom;
    wallFrom = null;
    wallBegan = null;
    wallCorners = 0;
    if (was) renderer?.setGhost(null, true);
    return was;
  }

  // ---- Move helpers

  function movedCandidates(wx: number, wy: number, alt: boolean): { list: Building[]; ok: boolean; refusal: ReturnType<typeof mayStand> } {
    const m = moveOrigin!;
    const but = new Set(m.items.map((p) => p.b.id));
    let list: Building[];
    if (m.items.length === 1) {
      const orig = m.items[0].b;
      const cand: Building = { ...orig, x: wx, y: wy };
      list = [settled(cand, wx, wy, alt, false, but).b];
    } else {
      const dx = wx - m.cx;
      const dy = wy - m.cy;
      list = m.items.map((p) => ({ ...p.b, x: p.b.x + dx, y: p.b.y + dy }));
    }
    const inBounds = list.every((b) => !!targetAreaFor(b.x, b.y));
    const no = inBounds ? mayStand(list, but) : null;
    return { list, ok: inBounds && !no, refusal: no };
  }

  function hover(sx: number, sy: number, viewW: number, viewH: number, alt: boolean) {
    lastPtr = { sx, sy, viewW, viewH, alt };
    const renderer = getRenderer();
    if (!renderer) return;
    if (!isActive()) {
      renderer.setGhost(null, true);
      return;
    }

    const pt = groundInPlace(renderer, sx, sy, viewW, viewH);

    // 1. Live Move preview of picked building(s)
    if (moveOrigin) {
      if (!pt) {
        renderer.setGhost(null, true);
        return;
      }
      const { list, ok } = movedCandidates(pt[0], pt[1], alt);
      renderer.setGhost(list, ok);
      return;
    }

    const st = useEditor.getState();

    // 2. Wall chain preview
    if (linesInHand()) {
      if (!pt) {
        renderer.setGhost(null, true);
        return;
      }
      const [wx, wy] = pt;
      const hitB = wallFrom ? null : pickAt3D(renderer, sx, sy, viewW, viewH, wx, wy, alt);
      // Over an existing non-joint building (e.g. a wall segment to select) before starting a chain: hide ghost.
      if (hitB && !isWallJoint(hitB.b)) {
        renderer.setGhost(null, true);
        return;
      }
      const to = wallAnchor(wx, wy, alt);
      if (!wallFrom) {
        const towers = towered() && !to.joint && !to.end;
        const preview: Building[] = towers ? [cornerTower(st.buildingShape, to, 'ghost')] : [{ ...shaped(to.x, to.y, 'ghost'), w: fenceInHand() ? 2 : 6 }];
        const ok = !whyNot(preview[0]);
        renderer.setGhost(preview, ok);
        return;
      }
      const got = wallNext(to);
      if (!got) {
        renderer.setGhost(null, true);
        return;
      }
      const inPlace = got.made.every((b) => !!targetAreaFor(b.x, b.y));
      renderer.setGhost(
        got.made.map((b, i) => ({ ...b, id: `ghost-${i}` })),
        inPlace && !got.no,
      );
      return;
    }

    // 3. Normal single-building hover preview (none with nothing in hand, or with one picked: a click then picks or lets go)
    if (!st.buildingInHand || st.buildingPick.length) {
      renderer.setGhost(null, true);
      return;
    }
    const hitB = pickAt3D(renderer, sx, sy, viewW, viewH, pt?.[0] ?? null, pt?.[1] ?? null, alt);
    if (hitB || !pt) {
      renderer.setGhost(null, true);
      return;
    }
    const [wx, wy] = pt;
    const here = settled(shaped(wx, wy), wx, wy, alt, true);
    const inPlace = !!targetAreaFor(here.b.x, here.b.y);
    const ok = inPlace && !whyNot(here.b, [], undefined, new Set(here.into.map((w) => w.id)));
    renderer.setGhost([here.b], ok);
  }

  function click(sx: number, sy: number, viewW: number, viewH: number, shift: boolean, alt: boolean) {
    lastPtr = { sx, sy, viewW, viewH, alt };
    const renderer = getRenderer();
    if (!renderer || !isActive()) return;
    const st = useEditor.getState();
    const pt = groundInPlace(renderer, sx, sy, viewW, viewH);

    // 1. Drop picked building(s) in Move mode
    if (moveOrigin) {
      if (!pt) return;
      const { list, ok, refusal } = movedCandidates(pt[0], pt[1], alt);
      if (!ok) {
        st.notify(
          refusal ? refusalText(refusal, list[0]) : t('A building must stay inside the open place.'),
          'error',
        );
        return;
      }
      movePicked(
        moveOrigin.items.map((p, i) => ({ area: p.area, id: p.b.id, x: list[i].x, y: list[i].y, rot: list[i].rot })),
        moveOrigin.key,
      );
      if (moveOrigin.items.length > 1) track('building_edit', { action: 'group_move' });
      moveOrigin = null;
      renderer.setGhost(null, true);
      return;
    }

    // 2. Wall chain laying
    if (linesInHand()) {
      const hitB = wallFrom ? null : pickAt3D(renderer, sx, sy, viewW, viewH, pt?.[0] ?? null, pt?.[1] ?? null, alt);
      if (hitB && !isWallJoint(hitB.b)) {
        selectBuilding(hitB.area, hitB.b, shift);
        renderer.setGhost(null, true);
        return;
      }
      if (!pt) return;
      const to = wallAnchor(pt[0], pt[1], alt);
      if (!wallFrom) {
        if (!targetAreaFor(to.x, to.y)) return;
        wallFrom = wallBegan = to;
        wallCorners = 0;
        st.set({ buildingPick: [] });
        hover(sx, sy, viewW, viewH, alt);
        return;
      }
      const got = wallNext(to);
      if (!got) {
        clearWall(renderer);
        return;
      }
      if (got.no) {
        st.notify(refusalText(got.no.why, got.no.b), 'error');
        return;
      }
      if (!got.made.every((b) => !!targetAreaFor(b.x, b.y))) {
        st.notify(fenceInHand() ? t('A fence is laid in a detail place: this one would run out of it.') : t('A wall is built in a detail place: this one would run out of it.'), 'error');
        return;
      }
      changeBuildings(fenceInHand() ? t('Lay a fence') : t('Build a wall'), got.made);
      if (!wallCorners) track('building_edit', fenceInHand() ? { action: 'fence', fence: fenceOfKind(st.buildingShape.kind) } : { action: 'wall' });
      wallCorners++;
      if (wallBegan && sameAnchor(to, wallBegan, scaleAt(to.y)) && wallCorners > 1) {
        clearWall(renderer);
        return;
      }
      wallFrom = got.next;
      hover(sx, sy, viewW, viewH, alt);
      return;
    }

    // 3. Pick existing building via 3D OBB raycast
    const hitB = pickAt3D(renderer, sx, sy, viewW, viewH, pt?.[0] ?? null, pt?.[1] ?? null, alt);
    if (hitB) {
      selectBuilding(hitB.area, hitB.b, shift);
      renderer.setGhost(null, true);
      return;
    }

    // 4. Open ground click: one picked or several are let go of, and nothing is placed; with nothing in hand, nothing is placed;
    // else a row is built along the road (Shift), or the building in hand is placed.
    if (st.buildingPick.length) {
      st.set({ buildingPick: [] });
      hover(sx, sy, viewW, viewH, alt);
      return;
    }
    if (!st.buildingInHand) return;
    if (!pt) return;
    const [wx, wy] = pt;
    const here = settled(shaped(wx, wy), wx, wy, alt, true);

    if (shift && here.road) {
      const n = buildAlongRoad(here.road, st.buildingShape);
      const none = t('No room for buildings along this road: it must run in a detail place, over ground that is not too steep.');
      st.notify(n ? t('{n} buildings placed along the road', { n }) : none, n ? undefined : 'error');
      hover(sx, sy, viewW, viewH, alt);
      return;
    }

    const no = whyNot(here.b, [], undefined, new Set(here.into.map((w) => w.id)));
    if (no) {
      st.notify(refusalText(no, here.b), 'error');
      return;
    }
    const targetArea = targetAreaFor(here.b.x, here.b.y);
    if (!targetArea) {
      st.notify(t('A building must stay inside the open place.'), 'error');
      return;
    }

    const { id: _ghost, x: bx, y: by, ...shape } = here.b;
    if (here.into.length) {
      const sc = scaleAt(by);
      const joint: Building = { ...here.b, id: uid('bld-') };
      changeBuildings(isFenceGate(here.b) ? t('Set a gate') : t('Set into a wall'), [joint, ...here.into.flatMap((w) => cutWall(w, joint, sc, () => uid('bld-')))], here.into);
      if (!isFenceGate(here.b)) track('building_edit', { action: 'joint' });
    } else {
      addBuilding(targetArea, { x: bx, y: by }, shape);
    }
    if (isFenceGate(here.b)) track('building_edit', { action: 'gate' });
    // (none is picked: it stays in hand, and the next click places the next one)
    useEditor.getState().set({ buildingPick: [], buildingInHand: true });
    hover(sx, sy, viewW, viewH, alt);
  }

  function selectBuilding(area: string, b: Building, additive: boolean) {
    const st = useEditor.getState();
    if (additive) {
      const exists = st.buildingPick.some((p) => p.area === area && p.id === b.id);
      const next = exists
        ? st.buildingPick.filter((p) => !(p.area === area && p.id === b.id))
        : [...st.buildingPick, { area, id: b.id }];
      st.set({ buildingPick: next, buildingInHand: false });
    } else {
      // (what was in hand is put down: the options are now the picked one's, and a click on open ground lets go of it)
      st.set({ buildingPick: [{ area, id: b.id }], buildingInHand: false });
    }
  }

  function startMove(): boolean {
    if (!isActive()) return false;
    const items = pickedBuildings();
    if (!items.length) return false;
    clearWall(getRenderer());
    let cx = 0;
    let cy = 0;
    for (const p of items) {
      cx += p.b.x;
      cy += p.b.y;
    }
    moveOrigin = { items, cx: cx / items.length, cy: cy / items.length, key: `move3d-${Date.now()}` };
    refresh();
    return true;
  }

  function cancelActive(): boolean {
    const renderer = getRenderer();
    if (moveOrigin) {
      moveOrigin = null;
      renderer?.setGhost(null, true);
      refresh();
      return true;
    }
    return clearWall(renderer);
  }

  function finishWall(): boolean {
    return clearWall(getRenderer());
  }

  function refresh(alt?: boolean) {
    if (!lastPtr) return;
    hover(lastPtr.sx, lastPtr.sy, lastPtr.viewW, lastPtr.viewH, alt ?? lastPtr.alt);
  }

  function leave() {
    lastPtr = null;
    getRenderer()?.setGhost(null, true);
  }

  function reset() {
    wallFrom = null;
    wallBegan = null;
    wallCorners = 0;
    moveOrigin = null;
    getRenderer()?.setGhost(null, true);
  }

  return {
    active: isActive,
    layingWall: () => !!wallFrom,
    moving: () => !!moveOrigin,
    hover,
    refresh,
    click,
    startMove,
    cancelActive,
    finishWall,
    leave,
    reset,
  };
}
