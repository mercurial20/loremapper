import { goesRound } from '../../../model/drawn/around';
import { changeOf } from '../../../model/drawn/changes';
import type { Region } from '../../../model/drawn/regions';
import type { Box, DrawnDoc } from '../../../model/drawn/types';
import type { Pack } from '../pack';
import { DRAWN_STYLES } from '../styles';
import { BuiltLayer, type BuiltPiece } from './BuiltLayer';
import { Cells } from './Cells';
import { Crew, type Job } from './Crew';
import { Drawings } from './Drawings';
import { type GL, type View } from './gl';
import { GroundLayer, noiseTexture, type FieldPiece } from './GroundLayer';
import { Growth, GrowthLayer } from './GrowthLayer';
import { LineLayer, LinesSeen } from './LineLayer';

/*
 * The drawn map's picture on the card: the ground, the lines on it, what is built, what stands.
 * It is drawn whole at every frame for the scale the view has at that moment; what is slow to
 * work out is made in pieces by the crew and kept. The screen and a picture to save are drawn by
 * the same hand, each with its own look at what there is.
 */

/** What one view shows of each layer. */
class Look {
  ground = new Cells<FieldPiece>();
  built = new Cells<BuiltPiece>();
  lines = new LinesSeen();
  growth = new Growth();
  complete = false;
}

/** What is on the card; all of it is made anew if the card loses it. */
interface Kit {
  ground: GroundLayer;
  lines: LineLayer;
  built: BuiltLayer;
  drawings: Drawings;
  growth: GrowthLayer;
}

/** Which turns of a planet's sheet a view shows, and what of each, metres: the sheet's own (`by` 0), and one to each side. */
export function turnsIn(w: number, mid: number, across: number): { by: number; from: number; to: number }[] {
  // (together no more than one whole turn: nothing is seen twice)
  const [west, east] = [mid - Math.min(across, w) / 2, mid + Math.min(across, w) / 2];
  return [-1, 0, 1].flatMap((by) => {
    const from = Math.max(0, west - by * w);
    const to = Math.min(w, east - by * w);
    return to > from ? [{ by, from, to }] : [];
  });
}
const turns = () => [new Look(), new Look(), new Look()];

export class Scene {
  readonly canvas: HTMLCanvasElement;
  private gl: GL;
  private kit: Kit;
  private crew: Crew;
  private pack: Pack;
  private changed: () => void;
  private doc: DrawnDoc | null = null;
  private turns = turns();
  buildFirst?: [number, number];

  builtAt(turn: number, at: [number, number]) {
    return this.kit.built.readyAt(this.turns[turn + 1].built, at);
  }
  private dressed = false;
  private moving = false;
  private gone = false;

  /** `changed`: something has come, the picture is to be drawn again. `hands`: workers at the most. */
  constructor(canvas: HTMLCanvasElement, pack: Pack, changed: () => void, hands = 6) {
    this.canvas = canvas;
    this.pack = pack;
    this.changed = changed;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.crew = new Crew(() => !this.gone && this.changed(), hands);
    this.kit = this.make();
    canvas.addEventListener('webglcontextlost', this.lost);
    canvas.addEventListener('webglcontextrestored', this.restored);
  }

  private make(): Kit {
    const { gl } = this;
    const noise = noiseTexture(gl);
    const drawings = new Drawings(gl, this.pack, () => this.changed());
    return { ground: new GroundLayer(gl, noise, () => this.changed()), lines: new LineLayer(gl), built: new BuiltLayer(gl, (w) => void this.greater(w)), drawings, growth: new GrowthLayer(gl, drawings) };
  }

  private lost = (e: Event) => e.preventDefault();
  private restored = () => {
    this.kit = this.make();
    this.turns = turns();
    if (this.dressed) {
      this.kit.ground.dress(this.pack);
      this.kit.drawings.dress();
    }
    this.changed();
  };

  destroy() {
    this.gone = true;
    this.crew.destroy();
    this.kit.ground.picked.destroy();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.restored);
    // (the card gives back what the page no longer draws with only when told to)
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  get ready() {
    return this.dressed;
  }

  /** Gives the pack's drawings and textures to the crew and to the card (`only`: these, beside what they have). */
  dress(only?: string[]) {
    const { roles, textures } = this.pack.art;
    this.crew.tell({ type: 'art', fresh: !only, roles: [...roles].filter(([id]) => !only || only.includes(id)), textures: [...textures].filter(([id]) => !only || only.includes(id)) });
    this.kit.drawings.dress();
    if (!only || only.some((id) => textures.has(id))) this.kit.ground.dress(this.pack);
    // (only what is built has the drawings' colours in its pieces)
    this.kit.built.stale(null, this.crew);
    this.dressed = true;
    this.changed();
  }

  private async greater(want: string) {
    const made = await this.pack.greater(want);
    if (!made || this.gone) return;
    this.crew.tell({ type: 'mip', ...made });
    this.kit.built.came(want, this.crew);
    this.changed();
  }

  /** The map as it is now; pieces its change touches are made anew. */
  show(doc: DrawnDoc) {
    if (doc === this.doc) return;
    const { ground, built, growth, lines } = this.kit;
    let boxes: Box[] | null = null;
    if (!this.doc || this.doc.id !== doc.id) {
      this.crew.tell({ type: 'doc', patch: { whole: doc } });
      if (this.doc) {
        this.turns = turns();
        ground.pieces.clear();
      }
    } else {
      const c = changeOf(this.doc, doc);
      this.crew.tell({ type: 'doc', patch: c.patch });
      if (!c.all) {
        if (!c.boxes.length) {
          this.doc = doc;
          return;
        }
        boxes = c.boxes;
      }
    }
    this.doc = doc;
    // (how far a change is seen past its own ground: ripples off a shore, the clearing about a road)
    ground.pieces.stale(boxes, this.crew, 0.32, 16);
    built.stale(boxes, this.crew);
    growth.stale(boxes, this.crew);
    lines.rev++;
    this.changed();
  }

  /** The region picked on the map (`doc`: the map it was found on), and the part of the map in view. */
  pick(region: Region | null, doc: DrawnDoc, view: Box, css: number) {
    if (!this.gl.isContextLost()) this.kit.ground.picked.look(region, doc, view, css);
  }

  /** Draws a view on the canvas. True: something is still going over, another frame is wanted. */
  draw(v: View, now: number): boolean {
    const { gl } = this;
    if (gl.isContextLost()) return false;
    if (this.canvas.width !== v.w || this.canvas.height !== v.h) {
      this.canvas.width = v.w;
      this.canvas.height = v.h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.clear(v);
    this.moving = this.around(this.turns, v, now, false);
    return this.moving;
  }

  /** The view painted, a planet's turn by turn, each a picture of its own. */
  private around(looks: Look[], v: View, now: number, instant: boolean): boolean {
    const { doc } = this;
    if (!doc || !goesRound(doc)) {
      looks[0].complete = looks[2].complete = true;
      return this.paint(looks[1], v, now, instant);
    }
    const across = v.w * v.mpp;
    const shown = turnsIn(doc.w, v.x0 + across / 2, across);
    let moving = false;
    for (const [k, look] of looks.entries()) {
      const t = shown.find((q) => q.by === k - 1);
      if (!t) {
        // (what was wanted for it is wanted no more)
        look.complete = true;
        this.crew.want(look, []);
      } else if (this.paint(look, { ...v, x0: v.x0 - t.by * doc.w, east: (v.east ?? 0) + t.by * doc.w }, now, instant, [t.from, t.to])) moving = true;
    }
    return moving;
  }

  /** The desk the sheet lies on. */
  private clear(v: View) {
    const { gl } = this;
    const style = DRAWN_STYLES[this.doc?.view.style ?? 'chronicle'];
    gl.viewport(0, 0, v.w, v.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(parseInt(style.desk.slice(1, 3), 16) / 255, parseInt(style.desk.slice(3, 5), 16) / 255, parseInt(style.desk.slice(5, 7), 16) / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** `part`: from which metre to which of the sheet is drawn, from west to east; none: all of it. */
  private paint(look: Look, v: View, now: number, instant: boolean, part?: [number, number]): boolean {
    const { gl, doc, crew, kit } = this;
    if (!doc || !this.dressed) return false;
    const style = DRAWN_STYLES[doc.view.style];
    const [west, east] = part ?? [0, doc.w];
    const box: Box = { x0: part ? Math.max(v.x0, west) : v.x0, y0: v.y0, x1: part ? Math.min(v.x0 + v.w * v.mpp, east) : v.x0 + v.w * v.mpp, y1: v.y0 + v.h * v.mpp };
    const want = { now: [] as Job[], soon: [] as Job[] };
    for (const p of [kit.ground.pieces, kit.built.pieces(v.u), ...kit.growth.sorts]) p.clock++;
    const a = kit.ground.plan(look.ground, v, doc, box, now, instant, crew, want);
    const b = kit.lines.plan(look.lines, v, doc, style, box, crew, want.now, instant);
    const c = kit.built.plan(look.built, v, doc, box, now, instant, crew, want, instant ? undefined : this.buildFirst);
    const d = kit.growth.plan(look.growth, v, doc, box, now, instant, crew, want);

    // the sheet, and nothing past its edges
    const x0 = Math.max(0, Math.round((west - v.x0) / v.mpp));
    const y0 = Math.max(0, Math.round(-v.y0 / v.mpp));
    const x1 = Math.min(v.w, Math.round((east - v.x0) / v.mpp));
    const y1 = Math.min(v.h, Math.round((doc.h - v.y0) / v.mpp));
    let all = true;
    if (x1 > x0 && y1 > y0) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x0, v.h - y1, x1 - x0, y1 - y0);
      // (until the ground is there, its colour)
      const base = doc.base === 'water' ? style.water.color : style.land.color;
      gl.clearColor(base[0] / 255, base[1] / 255, base[2] / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      kit.ground.draw(look.ground, v, doc, style, now, !instant);
      kit.lines.draw(look.lines, v, doc, style, look.ground.coarsest(now));
      kit.built.draw(look.built, v, now);
      all = kit.growth.draw(look.growth, v, style, box, now);
      gl.bindVertexArray(null);
      gl.disable(gl.SCISSOR_TEST);
    }
    look.complete = a && b && c && d && all;
    crew.want(look, [...want.now, ...want.soon]);
    if (!instant) {
      kit.ground.pieces.trim(330);
      kit.built.trim(look.built.cells.size);
      kit.growth.trim();
    }
    return look.ground.moving || look.built.moving || look.growth.moving;
  }

  /** Whether all in view is made as the map is now, and nothing moves. */
  get settled() {
    return this.dressed && this.turns.every((l) => l.complete) && this.crew.idle && !this.moving && !this.kit.drawings.busy;
  }

  /** Any part of the map as a picture, once all of it is ready. */
  async picture(v: View): Promise<ImageData> {
    const { gl } = this;
    const looks = turns();
    const target = gl.createFramebuffer();
    const held = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, held);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, v.w, v.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, held, 0);
    try {
      const began = performance.now();
      for (;;) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        this.clear(v);
        this.around(looks, v, performance.now(), true);
        if (looks.every((l) => l.complete) || this.gone || performance.now() - began > 60000) break;
        await new Promise((r) => setTimeout(r, 16));
      }
      const px = new Uint8Array(v.w * v.h * 4);
      gl.readPixels(0, 0, v.w, v.h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const out = new ImageData(v.w, v.h);
      const row = v.w * 4;
      for (let y = 0; y < v.h; y++) out.data.set(px.subarray((v.h - 1 - y) * row, (v.h - y) * row), y * row);
      return out;
    } finally {
      for (const l of looks) this.kit.lines.drop(l.lines);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(target);
      gl.deleteTexture(held);
      for (const l of looks) this.crew.want(l, []);
      this.changed();
    }
  }
}
