import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { Camera } from './Camera';
import { t } from '../i18n';
import { isMarkKind, MARK_KINDS, type DrawKind, type Territory } from '../model/territory';
import type { WorldLayer } from './MapRenderer';

/*
 * The sites offered for a settlement about to be generated (see editor/village.ts, offerSites):
 * each a numbered mark on the map, the best the first and the largest, the same size on the
 * screen whatever the zoom. A click on one chooses it.
 *
 * And its ground where that is drawn by hand (see model/territory.ts): the outlines drawn, built
 * ground in the colour of a tiled roof and fields in the colour of ripe corn, each a tinted ground with a
 * line about it; and the stroke being drawn, closed by a paler line back to where it began. A
 * town's wall drawn for it is a broad line of the colour of stone; its middle, citadel and harbour
 * marked are pins, each with its name, the same size on the screen whatever the zoom.
 */

/** The colours of drawn ground: where it is built, where its fields lie, its wall; and of the marks of a town's parts. */
const GROUND_COLOURS: Record<DrawKind, number> = { built: 0xe0562b, fields: 0xf2cf45, wall: 0x9a8f80, centre: 0xd9324a, citadel: 0x8a5cc7, harbour: 0x2f86c9 };
const MARK_NAMES = { centre: 'Centre', citadel: 'Citadel', harbour: 'Harbour' } as const;
export class SitePickLayer implements WorldLayer {
  readonly container = new Container();
  private nodes: Container[] = [];
  private camera: Camera;
  private redraw: () => void;
  private style = new TextStyle({ fontFamily: 'system-ui, sans-serif', fontSize: 26, fontWeight: '700', fill: '#2b2016' });
  private outlines = new Graphics();
  private drawing = new Graphics();
  private drawn: Territory | null = null;
  private being: { points: [number, number][]; kind: DrawKind } | null = null;
  /** The pins of a town's parts marked. */
  private pins: Container[] = [];
  private pinStyle = new TextStyle({ fontFamily: 'system-ui, sans-serif', fontSize: 22, fontWeight: '700', fill: '#fffdf5', stroke: { color: '#2b2016', width: 5 } });
  /** The zoom the outlines were drawn for: their lines are of one breadth on the screen. */
  private drawnAt = 0;

  constructor(camera: Camera, redraw: () => void) {
    this.camera = camera;
    this.redraw = redraw;
    this.container.addChild(this.outlines, this.drawing);
  }

  /** The ground drawn for a settlement (null: none). */
  ground(drawn: Territory | null) {
    this.drawn = drawn;
    for (const p of this.pins) p.destroy({ children: true });
    this.pins = [];
    for (const kind of MARK_KINDS) {
      const at = drawn?.[kind];
      if (!at) continue;
      const node = new Container();
      const g = new Graphics();
      // (a pin: a round over the point, a ring about it, a dot in its middle)
      g.circle(0, 0, 14).fill({ color: GROUND_COLOURS[kind], alpha: 0.3 });
      g.circle(0, 0, 9).fill({ color: GROUND_COLOURS[kind] }).stroke({ width: 2, color: 0x2b2016 });
      g.circle(0, 0, 3).fill({ color: 0xfffdf5 });
      const text = new Text({ text: t(MARK_NAMES[kind]), style: this.pinStyle, resolution: 2 });
      text.anchor.set(0, 0.5);
      text.scale.set(0.6);
      text.position.set(14, 0);
      node.addChild(g, text);
      node.position.set(at[0], at[1]);
      this.container.addChild(node);
      this.pins.push(node);
    }
    this.changed();
  }

  /** The stroke being drawn, and what it is an outline of (null: none is). A mark is a click: no stroke is shown for it. */
  stroke(points: [number, number][] | null, kind: DrawKind = 'built') {
    this.being = points && !isMarkKind(kind) ? { points, kind } : null;
    this.changed();
  }

  /** What is drawn has changed: it is drawn anew at the next frame (nothing left: cleared now). */
  private changed() {
    this.drawnAt = 0;
    if (!this.drawn && !this.being) {
      this.outlines.clear();
      this.drawing.clear();
    }
    this.show();
    this.redraw();
  }

  private show() {
    this.container.visible = this.nodes.length > 0 || this.pins.length > 0 || !!this.drawn || !!this.being;
  }

  /** The outlines and the stroke drawn anew, their lines so many pixels broad at this zoom. */
  private draw(zoom: number) {
    this.drawnAt = zoom;
    const px = 1 / zoom;
    this.outlines.clear();
    for (const kind of ['fields', 'built'] as const)
      for (const o of this.drawn?.[kind] ?? []) {
        this.outlines.poly(o.flat(), true).fill({ color: GROUND_COLOURS[kind], alpha: 0.22 }).stroke({ width: 3 * px, color: GROUND_COLOURS[kind], alpha: 1, join: 'round' });
      }
    // (the wall: a broad line of stone, dark along its outer side)
    const wall = this.drawn?.wall;
    if (wall && wall.length > 2) {
      this.outlines.poly(wall.flat(), true).stroke({ width: 7 * px, color: 0x2b2016, alpha: 0.7, join: 'round' });
      this.outlines.poly(wall.flat(), true).stroke({ width: 4 * px, color: GROUND_COLOURS.wall, alpha: 1, join: 'round' });
    }
    this.drawing.clear();
    const b = this.being;
    if (b && b.points.length > 1) {
      this.drawing.poly(b.points.flat(), false).stroke({ width: 2.5 * px, color: GROUND_COLOURS[b.kind], alpha: 0.95, join: 'round', cap: 'round' });
      const first = b.points[0];
      const last = b.points[b.points.length - 1];
      this.drawing.moveTo(last[0], last[1]).lineTo(first[0], first[1]).stroke({ width: 1.5 * px, color: GROUND_COLOURS[b.kind], alpha: 0.45 });
    }
  }

  /** The sites to mark (none: nothing is being chosen). */
  set(sites: { x: number; y: number }[]) {
    for (const n of this.nodes) n.destroy({ children: true });
    this.nodes = sites.map((site, i) => {
      const node = new Container();
      const r = i === 0 ? 15 : 12;
      const g = new Graphics();
      // (a pin: a round over the point it marks, a ring about it that says it can be clicked)
      g.circle(0, 0, r + 5).fill({ color: 0xf0b84a, alpha: 0.28 });
      g.circle(0, 0, r).fill({ color: i === 0 ? 0xf0b84a : 0xfffdf5 }).stroke({ width: 2, color: 0x2b2016 });
      const text = new Text({ text: String(i + 1), style: this.style, resolution: 2 });
      text.anchor.set(0.5);
      text.scale.set(r / 24);
      node.addChild(g, text);
      node.position.set(site.x, site.y);
      this.container.addChild(node);
      return node;
    });
    this.show();
    this.redraw();
  }

  prepare(zoom: number) {
    void this.camera;
    this.show();
    for (const n of this.nodes) n.scale.set(1 / zoom);
    for (const n of this.pins) n.scale.set(1 / zoom);
    if ((this.drawn || this.being) && this.drawnAt !== zoom) this.draw(zoom);
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
