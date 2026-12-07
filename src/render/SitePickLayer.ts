import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { Camera } from './Camera';
import type { WorldLayer } from './MapRenderer';

/*
 * The sites offered for a settlement about to be generated (see editor/village.ts, offerSites):
 * each a numbered mark on the map, the best the first and the largest, the same size on the
 * screen whatever the zoom. A click on one chooses it.
 *
 * And its ground where that is drawn by hand (see model/territory.ts): the outlines drawn, built
 * ground in the colour of a tiled roof and fields in the colour of ripe corn, each a tinted ground with a
 * line about it; and the stroke being drawn, closed by a paler line back to where it began.
 */

/** The colours of drawn ground: where it is built, and where its fields lie. */
const GROUND_COLOURS = { built: 0xe0562b, fields: 0xf2cf45 } as const;
export class SitePickLayer implements WorldLayer {
  readonly container = new Container();
  private nodes: Container[] = [];
  private camera: Camera;
  private redraw: () => void;
  private style = new TextStyle({ fontFamily: 'system-ui, sans-serif', fontSize: 26, fontWeight: '700', fill: '#2b2016' });
  private outlines = new Graphics();
  private drawing = new Graphics();
  private drawn: { built: [number, number][][]; fields: [number, number][][] } | null = null;
  private being: { points: [number, number][]; kind: 'built' | 'fields' } | null = null;
  /** The zoom the outlines were drawn for: their lines are of one breadth on the screen. */
  private drawnAt = 0;

  constructor(camera: Camera, redraw: () => void) {
    this.camera = camera;
    this.redraw = redraw;
    this.container.addChild(this.outlines, this.drawing);
  }

  /** The ground drawn for a settlement (null: none). */
  ground(drawn: { built: [number, number][][]; fields: [number, number][][] } | null) {
    this.drawn = drawn;
    this.changed();
  }

  /** The stroke being drawn, and what it is an outline of (null: none is). */
  stroke(points: [number, number][] | null, kind: 'built' | 'fields' = 'built') {
    this.being = points && { points, kind };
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
    this.container.visible = this.nodes.length > 0 || !!this.drawn || !!this.being;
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
    if ((this.drawn || this.being) && this.drawnAt !== zoom) this.draw(zoom);
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
