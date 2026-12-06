import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { Camera } from './Camera';
import type { WorldLayer } from './MapRenderer';

/*
 * The sites offered for a settlement about to be generated (see editor/village.ts, offerSites):
 * each a numbered mark on the map, the best the first and the largest, the same size on the
 * screen whatever the zoom. A click on one chooses it.
 */
export class SitePickLayer implements WorldLayer {
  readonly container = new Container();
  private nodes: Container[] = [];
  private camera: Camera;
  private redraw: () => void;
  private style = new TextStyle({ fontFamily: 'system-ui, sans-serif', fontSize: 26, fontWeight: '700', fill: '#2b2016' });

  constructor(camera: Camera, redraw: () => void) {
    this.camera = camera;
    this.redraw = redraw;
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
    this.container.visible = sites.length > 0;
    this.redraw();
  }

  prepare(zoom: number) {
    void this.camera;
    for (const n of this.nodes) n.scale.set(1 / zoom);
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
