import { Assets, Container, Graphics, type Texture } from 'pixi.js';
import { roadClass, roadLook, roadSurface, roadWidthM } from '../model/roads';
import type { MapDocument, PathFeature, RoadSurface, Vec2 } from '../model/types';
import type { WorldLayer } from './MapRenderer';
import { hexToNumber, type StylePreset } from './styles';
import { sampleSpline } from '../model/curves';
import { RoadStrip } from './roadStrip';
import { riverDistance } from '../terrain/riverField';
import type { TileGrid } from '../terrain/TileGrid';
import { cutNearView, dashes, dots, lineLength, stretchesIn, stripMesh, strokePolyline, viewInside, waterSpans, windowAround, type ViewRect } from './vectorGeometry';

interface Entry {
  path: PathFeature;
  /** The line it is drawn as from afar. */
  g: Graphics;
  /** Close up, a road itself: its edges (drawn under every road's paving) and its paving. */
  edge: Graphics | null;
  fill: Graphics | null;
  /** Close up with the surfaces' drawing at hand, the road as a strip of the ground (see roadStrip). */
  strip: RoadStrip | null;
  bucket: number;
  /** Where a long dashed or dotted line, or a road's paving, was cut, when it was cut only near the view (null: whole). */
  window: ViewRect | null;
}

const zoomBucket = (z: number) => Math.round(Math.log2(z) * 3);

/** The colours of each surface: its paving, its edges, the marks on it. */
const SURFACE_COLORS: Record<RoadSurface, { fill: string; edge: string; mark: string }> = {
  dirt: { fill: '#b39a72', edge: '#6d5638', mark: '#8a714c' },
  gravel: { fill: '#c8c1b1', edge: '#7a7264', mark: '#8c8476' },
  stone: { fill: '#aca69c', edge: '#5c564f', mark: '#7a746b' },
  asphalt: { fill: '#4d4f52', edge: '#2b2c2e', mark: '#e8e3d0' },
};

/** The ground worn beside a road, and the grass that comes up between an earth road's ruts. */
const VERGE_COLOR = '#948659';
const RUT_GRASS = '#7f8f4d';
/** A wooden bridge's planks. */
const BRIDGE_WOOD = '#8b6a44';
/** A bridge reaches this far onto the bank at each end, m; waters nearer than this to one another are crossed by one bridge, m; a strip's shader tells this many bridges at most. */
const BRIDGE_APPROACH_M = 3;
const BRIDGE_JOIN_M = 8;
const BRIDGES_MOST = 6;
/** A strip longer than this on screen, px, is laid only near the view. */
const STRIP_WHOLE_PX = 30000;

/** A paper style draws roads as a pen would: paving washed into the paper, edges and marks in its ink. */
const PAPER_STYLE = 0.15;

function mix(a: string, b: string, t: number): number {
  const x = hexToNumber(a);
  const y = hexToNumber(b);
  const ch = (n: number, s: number) => (n >> s) & 255;
  const m = (s: number) => Math.round(ch(x, s) + (ch(y, s) - ch(x, s)) * t) << s;
  return m(16) | m(8) | m(0);
}

/** A polyline moved sideways by `d` (to its left), each point along the mean of its segments' normals. */
function offsetLine(pts: Vec2[], d: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    out.push([pts[i][0] - (dy / l) * d, pts[i][1] + (dx / l) * d]);
  }
  return out;
}

/**
 * Roads, or borders, drawn as smooth splines; rebuilt when they change or zoom shifts. (Rivers
 * are water: the terrain shader draws them with the sea and lakes, see RiverField.)
 *
 * A road from afar is a line no thicker on screen than its class allows; close up, once its true
 * width is a few pixels, the line gives way to the road itself (see model/roads), paved as it is.
 * All roads' edges are drawn first, then all paving, so junctions come out clean without working
 * out their shapes.
 */
export class PathLayer implements WorldLayer {
  readonly container = new Container();
  private readonly edges = new Container();
  private readonly fills = new Container();
  private readonly lines = new Container();
  private readonly kind: 'road' | 'border';

  constructor(kind: 'road' | 'border' = 'road') {
    this.kind = kind;
    this.container.addChild(this.edges, this.fills, this.lines);
  }

  private entries = new Map<string, Entry>();
  /** The surfaces' drawing (see roadStrip), and whether it is the ink set's; none: roads are drawn flat, as they were. */
  private sheet: Texture | null = null;
  private ink = false;
  private loading = '';
  /** The rivers as they are drawn (see RiverField): a road crossing one goes over a bridge. */
  private rivers: TileGrid<Float32Array> | null = null;
  private zoom = 1;
  private view: ViewRect | null = null;
  private style: StylePreset | null = null;
  /** Kilometres per world cell (north–south): roads' true widths are in metres. */
  private kmPerCell = 1;

  setStyle(style: StylePreset) {
    if (style === this.style) return;
    this.style = style;
    for (const e of this.entries.values()) this.draw(e);
  }

  /**
   * Draw roads close up from this drawing of their surfaces (`ink`: a pen's line along the edge),
   * or, with none, flat as they were. `changed`: called once the drawing is in.
   */
  async loadSurfaces(url: string | null, ink: boolean, changed: () => void) {
    this.loading = url ?? '';
    let sheet: Texture | null = null;
    if (url) {
      try {
        sheet = (await Assets.load(url)) as Texture;
      } catch (e) {
        console.warn('Could not load the roads’ drawing', e);
      }
      if (this.loading !== url) return;
      if (sheet) {
        // (laid again and again along a road, and seen from afar as well as close up)
        sheet.source.addressMode = 'repeat';
        sheet.source.scaleMode = 'linear';
        sheet.source.autoGenerateMipmaps = true;
        sheet.source.updateMipmaps();
      }
    }
    if (sheet !== this.sheet) {
      // (a strip holds the drawing it was made with)
      for (const e of this.entries.values()) {
        e.strip?.destroy();
        e.strip = null;
      }
    }
    this.sheet = sheet;
    this.ink = ink;
    for (const e of this.entries.values()) this.draw(e);
    changed();
  }

  /** The rivers' field, by which a road knows where it crosses a river. */
  setRivers(grid: TileGrid<Float32Array> | null) {
    this.rivers = grid;
    this.riversChanged();
  }

  /** The rivers were drawn anew: the roads shown as strips find their bridges again, at the next frame. */
  riversChanged() {
    for (const e of this.entries.values()) if (e.strip?.paving.visible) e.bucket = NaN;
  }

  /** The map's scale (km per cell), which roads' true widths are measured against. */
  setScale(kmPerCell: number) {
    if (kmPerCell === this.kmPerCell) return;
    this.kmPerCell = kmPerCell;
    for (const e of this.entries.values()) this.draw(e);
  }

  sync(doc: MapDocument) {
    const seen = new Set<string>();
    for (const p of Object.values(doc.paths)) {
      if (p.kind !== this.kind) continue;
      seen.add(p.id);
      let e = this.entries.get(p.id);
      if (!e) {
        e = { path: p, g: new Graphics(), edge: null, fill: null, strip: null, bucket: NaN, window: null };
        this.entries.set(p.id, e);
        this.lines.addChild(e.g);
        if (this.kind === 'road') {
          e.edge = new Graphics();
          e.fill = new Graphics();
          this.edges.addChild(e.edge);
          this.fills.addChild(e.fill);
        }
        this.draw(e);
      } else if (e.path !== p) {
        e.path = p;
        this.draw(e);
      }
    }
    for (const [id, e] of this.entries)
      if (!seen.has(id)) {
        e.g.destroy();
        e.edge?.destroy();
        e.fill?.destroy();
        e.strip?.destroy();
        this.entries.delete(id);
      }
  }

  prepare(zoom: number, _zoomChanged: boolean, view: ViewRect) {
    this.zoom = zoom;
    this.view = view;
    const b = zoomBucket(zoom);
    for (const e of this.entries.values()) if (e.bucket !== b || (e.window && !viewInside(e.window, view))) this.draw(e);
  }

  private draw(e: Entry) {
    const g = e.g;
    const p = e.path;
    const zoom = this.zoom;
    e.bucket = zoomBucket(zoom);
    e.window = null;
    g.clear();
    e.edge?.clear();
    e.fill?.clear();
    const hidden = p.hidden;
    g.visible = !hidden;
    if (e.edge) e.edge.visible = !hidden;
    if (e.fill) e.fill.visible = !hidden;
    e.strip?.hide();
    if (p.points.length < 2) return;
    const pts = sampleSpline(p.points, zoom);
    const px = 1 / zoom;
    const color = hexToNumber(p.color);
    let w = Math.max(p.width, 1.2 * px);
    let alpha = 1;
    if (this.kind === 'road') {
      const look = roadLook(p, zoom, this.kmPerCell);
      w = look.line;
      alpha = look.alpha * (1 - look.surface);
      if (look.surface > 0 && !hidden) {
        // (asphalt is a made thing, ruled as it is: it stays flat)
        if (this.sheet && roadSurface(p) !== 'asphalt') this.drawStrip(e, pts, look.surface);
        else this.drawRoad(e, pts, look.real, look.surface);
      }
    }
    g.alpha = alpha;
    if (alpha <= 0.01) return;
    switch (p.style) {
      case 'solid':
        strokePolyline(g, pts);
        g.stroke({ width: w, color, cap: 'round', join: 'round' });
        break;
      case 'double':
        strokePolyline(g, pts);
        g.stroke({ width: w * 1.8, color, cap: 'round', join: 'round' });
        strokePolyline(g, pts);
        g.stroke({ width: w * 0.8, color: hexToNumber(this.style?.paper ?? '#eadcb8'), cap: 'round', join: 'round' });
        break;
      case 'dotted': {
        const c = cutNearView(pts, false, w * 2.6, this.view, (q, closed, at) => dots(q, w * 2.6, closed, at));
        e.window = c.window;
        for (const [x, y] of c.marks) g.circle(x, y, w * 0.6);
        g.fill({ color });
        break;
      }
      case 'dashed':
      default: {
        const c = cutNearView(pts, false, w * 6.6, this.view, (q, closed, at) => dashes(q, w * 4, w * 2.6, closed, at));
        e.window = c.window;
        for (const seg of c.marks) strokePolyline(g, seg);
        g.stroke({ width: w, color, cap: 'round', join: 'round' });
        break;
      }
    }
  }

  /** The road as a strip of the ground, from the surfaces' drawing: its verge under every road's paving. */
  private drawStrip(e: Entry, pts: Vec2[], k: number) {
    const p = e.path;
    const cellM = this.kmPerCell * 1000;
    const surface = roadSurface(p);
    const trail = roadClass(p) === 'trail' && surface === 'dirt';
    const half = roadWidthM(p) / 2;
    const verge = trail ? 0.4 : 1.2 + 0.24 * half;
    if (!e.strip) {
      e.strip = new RoadStrip(this.sheet!.source);
      this.edges.addChild(e.strip.verge);
      this.fills.addChild(e.strip.paving);
    }
    // (a long road is laid only near the view, as its dashes are)
    let stretches = [{ pts, at: 0 }];
    if (lineLength(pts) * this.zoom > STRIP_WHOLE_PX) {
      if (!this.view) {
        e.window = { x0: 0, y0: 0, x1: 0, y1: 0, wrapW: 0 };
        stretches = [];
      } else {
        e.window = windowAround(this.view);
        stretches = stretchesIn(pts, false, e.window);
      }
    }
    // where the road crosses a river it goes over a bridge (the nearest to the view's middle, where there are many)
    const rivers = this.rivers;
    let spans = rivers ? waterSpans(stretches, (x, y) => riverDistance(rivers, x, y), 1 / cellM, BRIDGE_APPROACH_M / cellM, BRIDGE_JOIN_M / cellM) : [];
    if (spans.length > BRIDGES_MOST && this.view) {
      const cx = (this.view.x0 + this.view.x1) / 2;
      const cy = (this.view.y0 + this.view.y1) / 2;
      spans = spans.sort((a, b) => Math.hypot(a.mid[0] - cx, a.mid[1] - cy) - Math.hypot(b.mid[0] - cx, b.mid[1] - cy)).slice(0, BRIDGES_MOST);
    }
    const pal = SURFACE_COLORS[surface];
    const style = this.style;
    const paper = style && style.paperAmount >= PAPER_STYLE;
    const wash = (c: string) => (paper ? mix(c, style.paper, 0.5) : hexToNumber(c));
    e.strip.set(stripMesh(stretches, (half + verge * 1.5 + 0.6) / cellM, cellM), {
      half,
      verge,
      length: lineLength(pts) * cellM,
      alpha: k,
      surface: trail ? 3 : surface === 'dirt' ? 0 : surface === 'gravel' ? 1 : 2,
      ink: this.ink,
      bridges: spans.flatMap((b) => [b.from * cellM, b.to * cellM]),
      // (a made road has a bridge of stone; a trail and an earth road, one of wood)
      stoneBridge: surface !== 'dirt',
      wood: wash(BRIDGE_WOOD),
      fill: wash(pal.fill),
      edge: paper ? hexToNumber(style.coastInk) : hexToNumber(pal.edge),
      vergeColor: wash(VERGE_COLOR),
      grass: wash(RUT_GRASS),
    });
  }

  /** The road itself, `real` world cells wide: its edges, its paving and the marks of its surface. */
  private drawRoad(e: Entry, pts: Vec2[], real: number, k: number) {
    const edge = e.edge!;
    const fill = e.fill!;
    const px = 1 / this.zoom;
    const surface = roadSurface(e.path);
    const pal = SURFACE_COLORS[surface];
    const style = this.style;
    const paper = style && style.paperAmount >= PAPER_STYLE;
    const fillC = paper ? mix(pal.fill, style.paper, 0.55) : hexToNumber(pal.fill);
    const edgeC = paper ? hexToNumber(style.coastInk) : hexToNumber(pal.edge);
    const markC = paper ? mix(style.coastInk, style.paper, 0.35) : hexToNumber(pal.mark);
    const rim = Math.max(0.8 * px, real * 0.07);
    edge.alpha = fill.alpha = k;
    strokePolyline(edge, pts);
    edge.stroke({ width: real + 2 * rim, color: edgeC, cap: 'round', join: 'round' });
    strokePolyline(fill, pts);
    fill.stroke({ width: real, color: fillC, cap: 'round', join: 'round' });
    // the marks of the surface, once the road is wide enough on screen to show them
    if (real * this.zoom < 10) return;
    const mark = Math.max(0.6 * px, real * 0.035);
    // (marks are cut only near the view on a long road, as dashes are)
    const cut = <T,>(period: number, f: (q: Vec2[], closed: boolean, at: number) => T[]) => {
      const c = cutNearView(pts, false, period, this.view, f);
      if (c.window) e.window = c.window;
      return c.marks;
    };
    switch (surface) {
      case 'dirt': {
        // two wheel ruts
        for (const side of [-0.22, 0.22]) strokePolyline(fill, offsetLine(pts, real * side));
        fill.stroke({ width: mark * 1.4, color: markC, alpha: 0.7, cap: 'round', join: 'round' });
        break;
      }
      case 'gravel': {
        // scattered stones in three rows
        for (const side of [-0.28, 0, 0.28]) {
          const row = offsetLine(pts, real * side);
          const step = real * 0.22;
          // (each row a little out of step with the next, so the stones do not stand in lines across)
          const c = cutNearView(row, false, step, this.view, (q, closed, at) => dots(q, step, closed, at + side * step * 1.7));
          if (c.window) e.window = c.window;
          for (const [x, y] of c.marks) fill.circle(x, y, mark * 1.1);
        }
        fill.fill({ color: markC, alpha: 0.8 });
        break;
      }
      case 'stone': {
        // setts: joints across the road and two along it
        const step = real * 0.28;
        const across = cut(step, (q, c, at) => dots(q, step, c, at));
        // the direction of the road at each joint, from the line near it
        let j = 1;
        for (const [x, y] of across) {
          while (j < pts.length - 1 && (pts[j][0] - x) * (pts[j][0] - pts[j - 1][0]) + (pts[j][1] - y) * (pts[j][1] - pts[j - 1][1]) < 0) j++;
          const a = pts[j - 1];
          const b = pts[j];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const nx = (-(b[1] - a[1]) / l) * real * 0.46;
          const ny = ((b[0] - a[0]) / l) * real * 0.46;
          fill.moveTo(x - nx, y - ny).lineTo(x + nx, y + ny);
        }
        for (const side of [-0.16, 0.16]) strokePolyline(fill, offsetLine(pts, real * side));
        fill.stroke({ width: mark, color: markC, alpha: 0.75, cap: 'butt', join: 'round' });
        break;
      }
      case 'asphalt': {
        // a dashed line down the middle
        for (const seg of cut(real * 2.5, (q, c, at) => dashes(q, real * 1.2, real * 1.3, c, at))) strokePolyline(fill, seg);
        fill.stroke({ width: Math.max(0.8 * px, real * 0.05), color: markC, alpha: 0.9, cap: 'butt', join: 'round' });
        break;
      }
    }
  }
}
