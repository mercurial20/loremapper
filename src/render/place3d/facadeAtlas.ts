import type { RoofCover } from '../../model/buildings';
import { COVER } from '../buildingGeometry';
import type { BuildingPalette } from '../buildingView';
import { facade } from '../drawn/facade';
import { lit } from '../drawn/light';

/*
 * The fronts of buildings for a place's 3D view. A wall is not a pattern run over it, which knows
 * nothing of where the wall ends or how tall it is: it is the front the map itself draws for a
 * building seen standing (drawn/facade.ts: its bays fitted to the wall's width, a door in the
 * middle one, a window to a bay and a floor, the timber frame, arches, slits), drawn once, flat,
 * and laid on every wall of that kind and size. So a building has one design on the map and in 3D.
 *
 * The fronts lie on sheets, side by side with a clear gutter between them; a sheet is a layer of
 * one texture. Only what is drawn over the wall is on the sheet (frame, windows, door, courses):
 * the wall's own colour is the building's, and shows through where the sheet is clear.
 */

/** How many pixels there are to a metre of a front: a window's bars are still told, a sheet holds some three hundred fronts. */
export const FACADE_PPM = 20;
/** A sheet's side, pixels, and the clear band about each front (wide enough for the texture's smaller levels). */
export const FACADE_SIDE = 2048;
const GUTTER = 8;
/** No more sheets than this: fronts past them are left to the wall's plain colour. */
const MAX_SHEETS = 8;
/** Fronts are laid in rows of one height, and the heights go by steps of this many pixels, so that a row wastes little. */
const ROW_STEP = 20;

/** What a wall's front is drawn by (see drawn/facade.ts). */
export interface FacadeSpec {
  kind?: string;
  cover: RoofCover;
  /** The wall's width and height, metres. */
  w: number;
  height: number;
  storeys: number;
  /** Which of the plan's sides it is: the long ones (0, 2) have the door. */
  side: number;
  stone: boolean;
  passage: boolean;
  defended: boolean;
  stilt: boolean;
  main: boolean;
}

/** Where a front lies: its sheet, and its left, right, top and bottom on it, as shares of the sheet's side. */
export interface FacadeRect {
  sheet: number;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}

type Sheet = OffscreenCanvas | HTMLCanvasElement;
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

const hex = (rgb: readonly number[]) => '#' + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
const roofs = Object.fromEntries(Object.entries(COVER).map(([cover, tones]) => [cover, tones.map(hex)])) as Record<RoofCover, string[]>;
/** The colours a front is drawn in: the world map's own, with a dark ink for the glass and the lines. */
const STYLE: BuildingPalette = { id: 'place3d', ink: '#2a2521', walls: { light: roofs.plaster[1], shade: roofs.clay[1] }, roofs };

/** The kinds whose front is not the same on either long side: the others are drawn once for both. */
const SIDED = new Set(['house-jettied', 'steppe-gate']);

function makeSheet(): { canvas: Sheet; ctx: Ctx } | null {
  let canvas: Sheet | null = null;
  if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(FACADE_SIDE, FACADE_SIDE);
  else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = FACADE_SIDE;
  }
  const ctx = canvas?.getContext('2d') as Ctx | null | undefined;
  return canvas && ctx ? { canvas, ctx } : null;
}

export class FacadeAtlas {
  /** The sheets, in the order of their layers. */
  readonly sheets: Sheet[] = [];
  /** The sheets drawn on since they were last taken (see taken). */
  readonly changed = new Set<number>();
  private ctxs: Ctx[] = [];
  private rects = new Map<string, FacadeRect | null>();
  /** The rows that still have room, by their height: the sheet a row is on, its top, and where its next front goes. */
  private rows = new Map<number, { sheet: number; y: number; x: number }>();
  /** How far down the last sheet is taken by rows. */
  private y = GUTTER;

  /** An atlas, or none where there is nothing to draw on (a test's bare runtime): walls are then plain. */
  static make(): FacadeAtlas | null {
    const first = makeSheet();
    if (!first) return null;
    const atlas = new FacadeAtlas();
    atlas.sheets.push(first.canvas);
    atlas.ctxs.push(first.ctx);
    return atlas;
  }

  /** The front of a wall: drawn now if no wall like it was asked for before. None when the sheets are full. */
  wall(spec: FacadeSpec): FacadeRect | null {
    // (walls alike to a metre across and half a metre up are one front, drawn out to each a little)
    const w = Math.max(2, Math.round(spec.w));
    const h = Math.max(1, Math.round(spec.height * 2) / 2);
    const side = SIDED.has(spec.kind ?? '') ? spec.side % 4 : spec.side % 2;
    const floors = Math.max(1, Math.round(spec.storeys));
    const key = `w|${spec.kind ?? ''}|${spec.cover}|${w}|${h}|${floors}|${side}|${+spec.stone}${+spec.passage}${+spec.defended}${+spec.stilt}${+spec.main}`;
    return this.rect(key, w, h, (ctx, x, y, wpx, hpx, ppm) => {
      facade(
        ctx,
        { x0: 0, y0: 0, ppm, u: 1, rise: 1, style: STYLE },
        { a: [x + wpx, y + hpx], c: [x, y + hpx], side, light: 1 },
        { kind: spec.kind, cover: spec.cover, height: hpx / ppm, storeys: floors, round: false, stilt: spec.stilt, stone: spec.stone, passage: spec.passage, defended: spec.defended, main: spec.main, color: STYLE.walls.light },
      );
    });
  }

  /**
   * The front of a gable, the three-cornered wall under a pitched roof's end, `w` wide and `rise` tall at its middle:
   * a timber one has its tie beam, its post and struts, and any that is tall enough the loft's small window.
   */
  gable(w0: number, rise0: number, timber: boolean): FacadeRect | null {
    const w = Math.max(2, Math.round(w0));
    const rise = Math.max(0.5, Math.round(rise0 * 2) / 2);
    return this.rect(`g|${w}|${rise}|${+timber}`, w, rise, (ctx, x, y, wpx, hpx, ppm) => {
      ctx.save();
      ctx.transform(ppm, 0, 0, -ppm, x, y + hpx);
      const wm = wpx / ppm;
      const hm = hpx / ppm;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(wm / 2, hm);
      ctx.lineTo(wm, 0);
      ctx.closePath();
      ctx.clip();
      const wood = lit(STYLE.roofs.shingle[0], 0.68);
      if (timber) {
        ctx.fillStyle = wood;
        ctx.strokeStyle = wood;
        ctx.fillRect(0, 0, wm, 0.2);
        ctx.fillRect(wm / 2 - 0.09, 0, 0.18, hm);
        if (hm > 1.6) ctx.fillRect(wm * 0.25, hm * 0.5 - 0.08, wm * 0.5, 0.16);
        ctx.lineWidth = 0.16;
        ctx.beginPath();
        for (const s of [-1, 1]) {
          ctx.moveTo(wm / 2 + s * wm * 0.34, 0.2);
          ctx.lineTo(wm / 2 + s * 0.09, hm * 0.5);
        }
        ctx.stroke();
      }
      // (the shadow under the roof's edge)
      ctx.strokeStyle = STYLE.ink;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 0.34;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(wm / 2, hm);
      ctx.lineTo(wm, 0);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (hm >= 1.9 && wm >= 3.2) {
        // (the loft's window: beside the post on a timber gable, in the middle of another)
        const ww = Math.min(0.62, wm * 0.12);
        const wh = Math.min(0.78, hm * 0.3);
        const z = Math.min(0.5, hm * 0.18);
        for (const cx of timber ? [wm / 2 - 0.09 - ww * 0.75, wm / 2 + 0.09 + ww * 0.75] : [wm / 2]) {
          ctx.fillStyle = STYLE.ink;
          ctx.fillRect(cx - ww / 2, z, ww, wh);
          ctx.fillStyle = STYLE.walls.light;
          ctx.fillRect(cx - 0.03, z, 0.06, wh);
          ctx.fillStyle = wood;
          ctx.fillRect(cx - ww * 0.68, z - 0.1, ww * 1.36, 0.1);
        }
      }
      ctx.restore();
    });
  }

  /** Takes the list of the sheets drawn on since the last call, for whoever holds them as a texture. */
  taken(): number[] {
    const list = [...this.changed];
    this.changed.clear();
    return list;
  }

  private rect(key: string, w: number, h: number, draw: (ctx: Ctx, x: number, y: number, wpx: number, hpx: number, ppm: number) => void): FacadeRect | null {
    const known = this.rects.get(key);
    if (known !== undefined) return known;
    // (a front too large for a sheet is drawn smaller, and laid out over its wall the same)
    const room = FACADE_SIDE - 2 * GUTTER;
    const ppm = Math.min(FACADE_PPM, room / w, room / h);
    const wpx = Math.max(2, Math.round(w * ppm));
    const hpx = Math.max(2, Math.round(h * ppm));
    const tall = Math.ceil(hpx / ROW_STEP) * ROW_STEP;
    let row = this.rows.get(tall);
    if (!row || row.x + wpx + GUTTER > FACADE_SIDE) {
      // (a new row, under the last sheet's rows; on a new sheet when that one is full)
      if (this.y + tall + GUTTER > FACADE_SIDE) {
        const next = this.sheets.length < MAX_SHEETS ? makeSheet() : null;
        if (!next) {
          this.rects.set(key, null);
          return null;
        }
        this.sheets.push(next.canvas);
        this.ctxs.push(next.ctx);
        this.y = GUTTER;
      }
      row = { sheet: this.sheets.length - 1, y: this.y, x: GUTTER };
      this.rows.set(tall, row);
      this.y += tall + GUTTER;
    }
    const sheet = row.sheet;
    const ctx = this.ctxs[sheet];
    const { x, y } = row;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, wpx, hpx);
    ctx.clip();
    ctx.strokeStyle = STYLE.ink;
    ctx.fillStyle = STYLE.ink;
    draw(ctx, x, y, wpx, hpx, ppm);
    ctx.restore();
    row.x += wpx + GUTTER;
    this.changed.add(sheet);
    const rect: FacadeRect = { sheet, x0: x / FACADE_SIDE, x1: (x + wpx) / FACADE_SIDE, top: y / FACADE_SIDE, bottom: (y + hpx) / FACADE_SIDE };
    this.rects.set(key, rect);
    return rect;
  }
}
