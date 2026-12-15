import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { Scale } from '../model/buildings';
import type { Settlement, SettlementSize } from '../model/settlements';
import type { NameStyle } from '../model/types';
import { Part } from './BuildingLayer';
import { buildingMeshes } from './buildingGeometry';
import type { Camera } from './Camera';
import { FONT_STACK } from './fonts';
import type { WorldLayer } from './MapRenderer';
import { hexToNumber, type StylePreset } from './styles';

/** How a settlement is marked from afar: not at all, by a symbol of its size, or by its chief building drawn large. */
export type SettlementMark = 'off' | 'symbol' | 'building';

interface Marker {
  node: Container;
  icon: Container;
  text: Text;
  key: string;
  res: number;
}

/** Font size the mark's name is set at (scaled to its size on screen). */
const BASE = 24;
/** A settlement's name by its size, px on screen. */
const NAME_PX: Record<SettlementSize, number> = { building: 11, hamlet: 11, village: 12.5, town: 14.5, city: 17.5 };
/** Its symbol's half size, px. */
const SYMBOL_PX: Record<SettlementSize, number> = { building: 4.5, hamlet: 4.5, village: 5.5, town: 7, city: 9.5 };
/** Its chief building drawn as its mark: its longer side, px. */
const BUILDING_PX: Record<SettlementSize, number> = { building: 18, hamlet: 20, village: 24, town: 30, city: 38 };
/** The mark is there while the chief building's longer side is under this many px on the screen, and fades out by the second: nearer, the buildings themselves are seen. */
const MARK_UNTIL_PX = 12;
const MARK_GONE_PX = 20;
const MAX_MARKS = 300;

/**
 * The marks of the map's settlements: where houses are too small to see, each group of
 * buildings standing together is shown by a symbol of its size (a building, a hamlet, a
 * village, a town) or by its chief building drawn large, with the name of its place under it.
 * The larger settlements first; a mark that would lie on another is left out.
 */
export class SettlementLayer implements WorldLayer {
  readonly container = new Container();
  private markers = new Map<string, Marker>();
  private all: Settlement[] = [];
  private mark: SettlementMark = 'symbol';
  private nameStyle: NameStyle | null = null;
  private style: StylePreset | null = null;
  private textStyle: TextStyle | null = null;
  private dirty = true;
  private lastKey = '';
  /** The marks now shown: where each stands (the world's cells) and how far about it a click is its own, px. */
  private shown: { s: Settlement; x: number; y: number; r: number }[] = [];
  private camera: Camera;
  private worldW: number;
  private scale: (y: number) => Scale;
  /** Temporary camera used while exporting images; and how many of the picture's pixels one pixel of the screen is (see PeakLayer). */
  cameraOverride: Camera | null = null;
  screenScale = 1;
  /** Whether the names stand under the marks (a picture may be asked for without them). */
  namesShown = true;

  constructor(camera: Camera, worldW: number, scale: (y: number) => Scale) {
    this.camera = camera;
    this.worldW = worldW;
    this.scale = scale;
  }

  private clear() {
    for (const m of this.markers.values()) m.node.destroy({ children: true });
    this.markers.clear();
    this.textStyle = null;
    this.dirty = true;
  }

  setStyle(style: StylePreset) {
    if (style === this.style) return;
    this.style = style;
    this.clear();
  }

  /** The settlements to mark, how, and what their names are written with. */
  set(all: Settlement[], mark: SettlementMark, nameStyle: NameStyle) {
    const restyle = mark !== this.mark || !this.nameStyle || nameStyle.font !== this.nameStyle.font || nameStyle.color !== this.nameStyle.color || nameStyle.halo !== this.nameStyle.halo || nameStyle.italic !== this.nameStyle.italic;
    this.all = all.slice().sort((a, b) => b.count - a.count);
    this.mark = mark;
    this.nameStyle = nameStyle;
    if (restyle) this.clear();
    this.dirty = true;
  }

  /** The settlement whose mark lies under a point of the world (null: none). */
  hit(x: number, y: number): Settlement | null {
    const cam = this.camera;
    for (const m of this.shown) if (Math.hypot((x - m.x) * cam.zoom, (y - m.y) * cam.zoom) <= m.r) return m.s;
    return null;
  }

  private symbol(g: Graphics, size: SettlementSize, ink: number) {
    const r = SYMBOL_PX[size];
    const paper = { width: 3.2, color: 0xffffff, alpha: 0.85, join: 'round' as const };
    if (size === 'building') {
      // a house: its walls and its roof
      g.poly([-r, r, -r, -r * 0.2, 0, -r * 1.25, r, -r * 0.2, r, r]).stroke(paper).fill({ color: ink });
    } else if (size === 'hamlet') {
      g.circle(0, 0, r).stroke({ ...paper, width: 4.4 }).fill({ color: 0xffffff }).stroke({ width: 1.7, color: ink });
    } else if (size === 'village') {
      g.circle(0, 0, r).stroke({ ...paper, width: 4.6 }).fill({ color: 0xffffff }).stroke({ width: 1.8, color: ink });
      g.circle(0, 0, r * 0.38).fill({ color: ink });
    } else if (size === 'town') {
      g.circle(0, 0, r).stroke({ ...paper, width: 5 }).fill({ color: 0xffffff }).stroke({ width: 2, color: ink });
      g.circle(0, 0, r * 0.58).fill({ color: ink });
    } else {
      // (a city: a square in a round, as the maps mark their chief towns)
      g.circle(0, 0, r).stroke({ ...paper, width: 5.5 }).fill({ color: 0xffffff }).stroke({ width: 2.2, color: ink });
      g.rect(-r * 0.5, -r * 0.5, r, r).fill({ color: ink });
    }
  }

  prepare(zoom: number) {
    const cam = this.cameraOverride ?? this.camera;
    const scale = this.screenScale;
    const seen = zoom / scale;
    const key = `${zoom}|${cam.x.toFixed(2)},${cam.y.toFixed(2)},${cam.viewW},${cam.viewH},${scale}`;
    if (!this.dirty && key === this.lastKey) return;
    this.dirty = false;
    this.lastKey = key;
    this.shown = [];
    const used = new Set<string>();
    const placed: [number, number, number, number][] = [];
    const style = this.nameStyle;
    if (this.mark !== 'off' && style) {
      const ink = hexToNumber(style.color);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.textStyle ??= new TextStyle({
        fontFamily: [...FONT_STACK[style.font]],
        fontSize: BASE,
        fontWeight: style.font === 'display' ? '600' : '500',
        fontStyle: style.italic ? 'italic' : 'normal',
        fill: style.color,
        stroke: style.halo ? { color: this.style?.labelHalo ?? '#f4ead2', width: BASE * 0.26, join: 'round' } : undefined,
        align: 'center',
      });
      for (const s of this.all) {
        if (used.size >= MAX_MARKS) break;
        // (how large its chief building is on the screen: seen for itself, it needs no mark)
        const sidePx = (Math.max(s.chief.w, s.chief.d) * seen) / this.scale(s.y).my;
        const alpha = 1 - Math.min(1, Math.max(0, (sidePx - MARK_UNTIL_PX) / (MARK_GONE_PX - MARK_UNTIL_PX)));
        if (alpha <= 0) continue;
        // (on a map that repeats: the copy nearest the camera)
        const dx = cam.wrap ? ((((s.x - cam.x) % this.worldW) + this.worldW * 1.5) % this.worldW) - this.worldW / 2 : s.x - cam.x;
        const wx = cam.x + dx;
        const [sx, sy] = cam.worldToScreen(wx, s.y);
        if (sx < -80 * scale || sy < -60 * scale || sx > cam.viewW + 80 * scale || sy > cam.viewH + 60 * scale) continue;
        const half = (this.mark === 'building' ? BUILDING_PX[s.size] / 2 : SYMBOL_PX[s.size]) * scale;
        const namePx = NAME_PX[s.size] * scale;
        const tw = s.name ? Math.max(half * 2, s.name.length * namePx * 0.56) : half * 2;
        const box: [number, number, number, number] = [sx - tw / 2 - 3 * scale, sy - half - 3 * scale, sx + tw / 2 + 3 * scale, sy + half + (s.name ? namePx * 1.5 : 0) + 3 * scale];
        if (placed.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
        placed.push(box);
        used.add(s.id);
        this.shown.push({ s, x: wx, y: s.y, r: half / scale + 6 });
        const f = namePx / BASE;
        const res = Math.min(4, Math.max(0.5, Math.pow(1.5, Math.round(Math.log(f * dpr) / Math.log(1.5)))));
        const mkey = `${s.name}|${s.size}|${this.mark}|${s.chief.id}|${s.chief.w}|${s.chief.d}|${s.chief.rot}|${s.chief.kind}|${s.chief.cover}|${s.chief.tone}`;
        let m = this.markers.get(s.id);
        if (!m) {
          const node = new Container();
          const icon = new Container();
          const text = new Text({ text: s.name, style: this.textStyle, resolution: res });
          text.anchor.set(0.5, 0);
          node.addChild(icon, text);
          this.container.addChild(node);
          m = { node, icon, text, key: '', res };
          this.markers.set(s.id, m);
        }
        if (m.key !== mkey) {
          m.key = mkey;
          m.text.text = s.name;
          for (const c of m.icon.removeChildren()) c.destroy({ children: true });
          if (this.mark === 'building') {
            // (the chief building as it stands, drawn about the mark's point in metres and made large)
            const { roofs, shadows } = buildingMeshes([{ ...s.chief, x: 0, y: 0 }], () => ({ mx: 1, my: 1 }));
            const under = new Part();
            const over = new Part();
            under.set(shadows);
            over.set(roofs);
            under.alpha(0.55);
            const paper = new Graphics();
            const c = Math.cos(s.chief.rot);
            const n = Math.sin(s.chief.rot);
            const hw = s.chief.w / 2 + 0.9;
            const hd = s.chief.d / 2 + 0.9;
            paper.poly([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].flatMap(([u, v]) => [u * c - v * n, u * n + v * c])).fill({ color: 0xffffff, alpha: 0.8 });
            m.icon.addChild(paper, under.mesh, over.mesh);
            m.icon.scale.set(BUILDING_PX[s.size] / Math.max(s.chief.w, s.chief.d));
          } else {
            const g = new Graphics();
            this.symbol(g, s.size, ink);
            m.icon.addChild(g);
            m.icon.scale.set(1);
          }
        }
        if (m.res !== res) {
          m.res = res;
          m.text.resolution = res;
        }
        m.text.scale.set(f / scale);
        m.text.position.set(0, half / scale + 2);
        m.text.visible = this.namesShown && !!s.name;
        m.node.position.set(wx, s.y);
        m.node.scale.set(scale / zoom);
        m.node.alpha = alpha;
        m.node.visible = true;
      }
    }
    for (const [id, m] of this.markers) {
      if (used.has(id)) continue;
      m.node.destroy({ children: true });
      this.markers.delete(id);
    }
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
