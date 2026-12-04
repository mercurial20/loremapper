import { Container, Graphics } from 'pixi.js';
import type { AreaLake } from '../model/types';
import type { WorldLayer } from './MapRenderer';
import { hexToNumber, type StylePreset } from './styles';
import type { ViewRect } from './vectorGeometry';

/**
 * The lakes made in detail areas, drawn on the world's map from what the map keeps of them (see
 * AreaLake): their shores filled with the water's colour, a shore line round them. An area shows
 * its lakes itself, on its own fine grid, once it is looked at close and its land is loaded; until
 * then, and from afar, they are drawn here, so a lake does not come and go with the zoom.
 */
export class AreaLakeLayer implements WorldLayer {
  readonly container = new Container();
  private drawn = new Map<string, { lakes: AreaLake[]; g: Graphics }>();
  private style: StylePreset | null = null;
  private zoom = 1;

  /** The lakes to draw, area by area; the areas that show their own land now (their lakes are left to them). */
  set(lakes: Map<string, AreaLake[]>, own: Set<string>, style: StylePreset) {
    const restyle = style !== this.style;
    this.style = style;
    for (const [id, e] of this.drawn)
      if (!lakes.has(id)) {
        e.g.destroy();
        this.drawn.delete(id);
      }
    for (const [id, list] of lakes) {
      let e = this.drawn.get(id);
      if (!e) {
        e = { lakes: list, g: new Graphics() };
        this.container.addChild(e.g);
        this.drawn.set(id, e);
        this.draw(e);
      } else if (e.lakes !== list || restyle) {
        e.lakes = list;
        this.draw(e);
      }
      e.g.visible = !own.has(id);
    }
  }

  private draw(e: { lakes: AreaLake[]; g: Graphics }) {
    const style = this.style;
    const g = e.g;
    g.clear();
    if (!style) return;
    // (a lake's water in the style's colour of shallow water; its shore in the coast's ink, as wide on the screen as a coast's)
    const water = hexToNumber(style.water[Math.min(1, style.water.length - 1)][1]);
    const ink = hexToNumber(style.coastInk);
    const width = style.coastWidth / this.zoom;
    for (const lake of e.lakes) {
      const [outer, ...islands] = lake.shore;
      if (!outer || outer.length < 6) continue;
      g.poly(outer).fill({ color: water });
      for (const island of islands) if (island.length >= 6) g.poly(island).cut();
      for (const ring of lake.shore) if (ring.length >= 6) g.poly(ring).stroke({ color: ink, width, alpha: 0.92 });
    }
  }

  prepare(zoom: number, zoomChanged: boolean, _view: ViewRect) {
    if (!zoomChanged && zoom === this.zoom) return;
    this.zoom = zoom;
    // (the shore line keeps its width on the screen)
    for (const e of this.drawn.values()) if (e.g.visible) this.draw(e);
  }

  destroy() {
    for (const e of this.drawn.values()) e.g.destroy();
    this.drawn.clear();
    this.container.destroy();
  }
}
