import { Assets, Container, Sprite, type Texture } from 'pixi.js';
import { FOREST_KINDS, type CoverObject } from '../terrain/cover/forest';
import type { WorldLayer } from './MapRenderer';

/** A shadow's colour and strength, and how far it falls for each metre a thing stands tall (the light comes from the upper left, as the map's hillshade does). */
const SHADE = 0x0e160c;
const SHADE_ALPHA = 0.34;
const SHADE_REACH = 0.16;

/**
 * The things that stand on the land close up (see terrain/cover): each a drawing of its own, at
 * its true size, over a shadow of its own shape. Things come tile by tile, as the view reaches
 * them; trees and their shadows lie over all that is lower.
 */
export class CoverLayer implements WorldLayer {
  readonly container = new Container();
  // (from the ground up: low things' shadows, low things, trees' shadows, trees)
  private tiers = [new Container(), new Container(), new Container(), new Container()];
  private tiles = new Map<string, Container[]>();
  private textures: Texture[] | null = null;
  private loading = '';

  constructor() {
    this.container.addChild(...this.tiers);
    this.container.visible = false;
  }

  /** Whether the drawings are here to draw with. */
  get ready() {
    return !!this.textures;
  }

  /** Take a set of drawings: `urlOf` gives a drawing's address by its name. The tiles laid with another set are let go. */
  async load(set: string, urlOf: (name: string) => string) {
    if (this.loading === set) return;
    this.loading = set;
    const loaded = (await Promise.all(FOREST_KINDS.map((k) => Assets.load(urlOf(k.name))))) as Texture[];
    if (this.loading !== set) return;
    for (const t of loaded) {
      // (a tree of 500 pixels is drawn a dozen across at first: smaller copies keep it from sparkling)
      t.source.autoGenerateMipmaps = true;
      t.source.scaleMode = 'linear';
      t.source.updateMipmaps();
    }
    this.clear();
    this.textures = loaded;
  }

  has(key: string) {
    return this.tiles.has(key);
  }

  get count() {
    return this.tiles.size;
  }

  /** The tiles laid. */
  keys(): string[] {
    return [...this.tiles.keys()];
  }

  /** Lay a tile's things (in place of those it had, if it was laid before): `cellM` is a cell of the map's breadth, m (the things' sizes are in metres). */
  add(key: string, things: CoverObject[], cellM: number) {
    if (!this.textures) return;
    const had = this.tiles.get(key);
    if (had) for (const p of had) p.destroy({ children: true });
    const parts = this.tiers.map(() => new Container());
    // (bushes over the things of the ground)
    for (const o of [...things].sort((a, b) => FOREST_KINDS[a.kind].tier - FOREST_KINDS[b.kind].tier)) {
      const kind = FOREST_KINDS[o.kind];
      const tex = this.textures[o.kind];
      const scale = (kind.metres * o.size) / cellM / tex.width;
      const high = kind.tier === 2 ? 2 : 0;
      const reach = (Math.max(kind.tall, 0.3) * SHADE_REACH) / cellM;
      // (what barely rises off the ground casts no shadow to speak of: a snow drift's soft edge would show a dark one through it)
      if (kind.tall >= 0.2) {
        const shade = new Sprite(tex);
        shade.anchor.set(0.5);
        shade.position.set(o.x + reach, o.y + reach);
        shade.rotation = o.turn;
        shade.scale.set(scale * 1.04);
        shade.tint = SHADE;
        shade.alpha = SHADE_ALPHA;
        parts[high].addChild(shade);
      }
      const thing = new Sprite(tex);
      thing.anchor.set(0.5);
      thing.position.set(o.x, o.y);
      thing.rotation = o.turn;
      thing.scale.set(scale);
      parts[high + 1].addChild(thing);
    }
    parts.forEach((p, i) => this.tiers[i].addChild(p));
    this.tiles.set(key, parts);
  }

  /** Let go of every tile that is not among those wanted. */
  keep(wanted: Set<string>) {
    for (const [key, parts] of this.tiles)
      if (!wanted.has(key)) {
        for (const p of parts) p.destroy({ children: true });
        this.tiles.delete(key);
      }
  }

  clear() {
    this.keep(new Set());
  }

  /** How much of the things is shown (0: none, the layer is not drawn). */
  show(alpha: number) {
    this.container.visible = alpha > 0.001;
    this.container.alpha = alpha;
  }

  destroy() {
    this.clear();
    this.container.destroy({ children: true });
  }
}
