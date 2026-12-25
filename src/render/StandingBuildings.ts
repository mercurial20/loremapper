import { CanvasSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import { isFence, isWall, isWallJoint, type Building, type RoofCover, type Scale } from '../model/buildings';
import { COVER } from './buildingGeometry';
import { frontM, type BuildingPalette } from './buildingView';
import { drawFence } from './drawn/fence';
import { drawBuilding, tallM } from './drawn/house';
import { reached } from './drawn/joined';
import { festivePlace } from './festive';
import { boxInView, type Box, type ViewRect } from './vectorGeometry';

/** Keep the roof colours of the world's meshes, including their tone order. */
const roofs = Object.fromEntries(Object.entries(COVER).map(([cover, tones]) => [
  cover, tones.map((rgb) => '#' + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')),
])) as Record<RoofCover, string[]>;

/** Tile side in CSS pixels at its native zoom. Two extra texels on every
 * edge let the GPU filter across the join without fading into clear air. */
const SIDE = 384;
const GUTTER = 2;

interface Foot {
  area: string;
  b: Building;
  drawn: Building;
  scale: Scale;
  box: Box;
  front: number;
}

interface Tile {
  sprite: Sprite;
  list: Foot[];
}

interface Place {
  box: Box;
  buildings: Record<string, Building>;
}

/** A world cell need not be square in metres. Keep the anchor in cells,
 * and apply its latitude's horizontal scale to the entire elevation. `seen`: how a building is drawn, where otherwise than it is. */
export function standingPlan(area: string, buildings: Building[], scaleAt: (y: number) => Scale, seen: Record<string, Building> = {}): Foot[] {
  const joints = buildings.filter(isWallJoint);
  return buildings.map((b) => {
    const scale = scaleAt(b.y);
    const as = seen[b.id] ?? b;
    const drawn = isWall(b) && joints.length ? reached(as, joints, scale) : as;
    const { x, y, w, d } = drawn;
    const radius = Math.hypot(w, d) / 2 + 2;
    const height = tallM(drawn, 1);
    // Include spires, the arms of a mill, and the shadow to the south-east.
    const reach = Math.max(radius, b.kind === 'windmill' || b.kind === 'crane' ? w * 1.15 : 0);
    const box = {
      x0: x - reach / scale.mx, x1: x + (reach + height) / scale.mx,
      y0: y - (reach + height) / scale.my, y1: y + (reach + height * 0.3) / scale.my,
    };
    return { area, b, drawn, scale, box, front: y + frontM(drawn) / scale.my };
  });
}

function paint(ctx: CanvasRenderingContext2D, f: Foot, left: number, top: number, zoom: number, u: number, rise: number, style: BuildingPalette, shadow = true) {
  const { drawn: b, scale } = f;
  ctx.save();
  ctx.translate((b.x - left) * zoom, (b.y - top) * zoom);
  ctx.scale(scale.my / scale.mx, 1);
  const view = { x0: b.x, y0: b.y, ppm: zoom / scale.my, u, rise, style, shadow };
  if (isFence(b)) drawFence(ctx, b, view);
  else drawBuilding(ctx, b, view);
  ctx.restore();
}

/**
 * A page of standing houses, between the plots and the selection outline.
 * Only the squares on screen have textures. All of them paint from back
 * to front, even across place or piece boundaries.
 */
export class StandingBuildings {
  readonly container = new Container();
  private scaleAt: (y: number) => Scale;
  private places = new Map<string, { buildings: Record<string, Building>; entries: Foot[] }>();
  private lastView: ViewRect | null = null;
  private tiles = new Map<string, Tile>();
  /** Keep the previous level on screen until the next is complete. */
  private previous: Tile[] = [];
  private complete = false;
  private style: BuildingPalette = { id: 'world', ink: '', walls: { light: roofs.plaster[1], shade: roofs.clay[1] }, roofs };
  private rise = 0;
  private festive = false;
  private zoom = 0;
  private u = 1;
  private probe: CanvasRenderingContext2D | null = null;

  constructor(scaleAt: (y: number) => Scale) {
    this.scaleAt = scaleAt;
  }

  invalidate() {
    this.lastView = null;
  }

  /** Whether the walls are drawn in their holiday dress (see festive.ts). */
  setFestive(on: boolean) {
    this.festive = on;
    this.places.clear();
    this.invalidate();
  }

  clear() {
    if (!this.complete && !this.tiles.size && !this.previous.length && !this.container.visible) return;
    this.invalidate();
    this.places.clear();
    for (const tile of this.previous) tile.sprite.destroy();
    this.previous = [];
    this.complete = false;
    for (const tile of this.tiles.values()) tile.sprite.destroy();
    this.tiles.clear();
    this.container.visible = false;
  }

  prepare(groups: Map<string, Place>, view: ViewRect, pxPerM: number, rise: number, ink: string, until = Infinity) {
    // Keep the same texture through a wheel gesture until the next doubling.
    const level = 2 ** Math.round(Math.log2(pxPerM));
    const zoom = level * this.scaleAt((view.y0 + view.y1) / 2).my;
    const u = view.whole ? 1 : Math.round(SIDE * Math.min(2, window.devicePixelRatio || 1)) / SIDE;
    if (zoom !== this.zoom || u !== this.u || rise !== this.rise || ink !== this.style.ink) {
      if (this.complete) this.previous = [...this.tiles.values()];
      else for (const tile of this.tiles.values()) tile.sprite.destroy();
      this.tiles.clear();
      this.complete = false;
      this.zoom = zoom;
      this.u = u;
      this.rise = rise;
      this.style.ink = ink;
    }
    const last = this.lastView;
    if (this.complete && last && last.x0 === view.x0 && last.x1 === view.x1 && last.y0 === view.y0 && last.y1 === view.y1 && last.wrapW === view.wrapW) return true;
    this.lastView = view;
    this.container.visible = true;
    const size = SIDE / zoom;
    const margin = GUTTER / (zoom * u);
    const wanted = new Map<string, { i: number; j: number; list: Foot[] }>();
    const mid = (view.x0 + view.x1) / 2;
    // Keep only the current visible records. Undo may hold many versions
    // of the same town and none of them should retain a second index.
    for (const area of this.places.keys()) if (!groups.has(area)) this.places.delete(area);
    for (const [area, g] of groups) {
      if (!boxInView(g.box, view, size)) {
        this.places.delete(area);
        continue;
      }
      let place = this.places.get(area);
      if (place?.buildings !== g.buildings) {
        place = { buildings: g.buildings, entries: standingPlan(area, Object.values(g.buildings), this.scaleAt, this.festive ? festivePlace(g.buildings, this.scaleAt) : undefined) };
        this.places.set(area, place);
      }
      for (const f of place.entries) {
        const { box } = f;
        const shift = view.wrapW ? view.wrapW * Math.round((mid - f.b.x) / view.wrapW) : 0;
        const i0 = Math.max(Math.floor((box.x0 - margin) / size), Math.floor((view.x0 - shift) / size));
        const i1 = Math.min(Math.floor((box.x1 + margin) / size), Math.floor((view.x1 - shift) / size));
        if (i0 > i1) continue;
        const j0 = Math.max(Math.floor((box.y0 - margin) / size), Math.floor(view.y0 / size));
        const j1 = Math.min(Math.floor((box.y1 + margin) / size), Math.floor(view.y1 / size));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const key = i + '/' + j;
          let cell = wanted.get(key);
          if (!cell) wanted.set(key, (cell = { i, j, list: [] }));
          cell.list.push(f);
        }
      }
    }

    for (const [key, tile] of this.tiles) {
      if (wanted.has(key)) continue;
      this.tiles.delete(key);
      tile.sprite.destroy();
    }
    // One dense city can fill several screens. Yield between squares on
    // zoom, but never leave a partial export or lag behind a moving house.
    let painted = false;
    for (const [key, { i, j, list }] of wanted) {
      const old = this.tiles.get(key);
      list.sort((a, b) => a.front - b.front);
      if (old && old.list.length === list.length && old.list.every((f, k) => f.area === list[k].area && f.drawn === list[k].drawn)) continue;
      if (!this.complete && painted && performance.now() >= until) {
        this.container.visible = this.previous.length > 0;
        return false;
      }
      painted = true;
      const left = i * size;
      const top = j * size;
      const sprite = old?.sprite ?? this.make(left, top, size);
      const canvas = sprite.texture.source.resource as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(GUTTER, GUTTER);
      for (const f of list) paint(ctx, f, left, top, zoom * u, u, rise, this.style);
      ctx.restore();
      sprite.texture.source.update();
      this.tiles.set(key, { sprite, list });
    }
    if (!this.complete) {
      for (const tile of this.previous) tile.sprite.destroy();
      this.previous = [];
      for (const tile of this.tiles.values()) tile.sprite.visible = true;
      this.complete = true;
    }
    return true;
  }

  private make(left: number, top: number, size: number) {
    const canvas = document.createElement('canvas');
    const side = Math.round(SIDE * this.u);
    canvas.width = canvas.height = side + 2 * GUTTER;
    const source = new CanvasSource({ resource: canvas, scaleMode: 'linear', alphaMode: 'premultiply-alpha-on-upload' });
    const sprite = new Sprite(new Texture({ source, frame: new Rectangle(GUTTER, GUTTER, side, side) }));
    // The same disposal path runs when MapRenderer destroys the root.
    sprite.once('destroyed', () => sprite.texture.destroy(true));
    sprite.visible = this.complete;
    sprite.position.set(left, top);
    sprite.width = sprite.height = size;
    this.container.addChild(sprite);
    return sprite;
  }

  /** Test only the silhouettes near the pointer, nearest first. A tall
   * steeple can be well outside its footprint. Shadows are not selectable. */
  pick(x: number, y: number) {
    if (!this.container.visible || !this.complete || !this.lastView) return null;
    const tile = this.tiles.get(Math.floor(x * this.zoom / SIDE) + '/' + Math.floor(y * this.zoom / SIDE));
    if (!tile) return null;
    for (let i = tile.list.length - 1; i >= 0; i--) {
      const f = tile.list[i];
      const box = f.box;
      if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) continue;
      if (!this.probe) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        this.probe = canvas.getContext('2d', { willReadFrequently: true })!;
      }
      const ctx = this.probe;
      ctx.clearRect(0, 0, 1, 1);
      const zoom = this.zoom * this.u;
      paint(ctx, f, x - 0.5 / zoom, y - 0.5 / zoom, zoom, this.u, this.rise, this.style, false);
      if (ctx.getImageData(0, 0, 1, 1).data[3] > 0) return { area: f.area, b: f.b };
    }
    return null;
  }
}
