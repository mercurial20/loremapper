import { forwardUnwrapped, type Projection } from '../../../core/projections';
import type { Vec2 } from '../../../model/types';
import { editor } from '../../Editor';
import { PI } from './source';

/**
 * Where the plane goes on the canvas: the whole map fitted to it (export), or
 * a view with its centre and scale (the live projected view).
 */
export interface PlaneView {
  cx: number;
  cy: number;
  /** canvas pixels per plane unit */
  scale: number;
}

/** Everything the vector pass needs to place things on the output canvas. */
export class Painter {
  readonly ctx: CanvasRenderingContext2D;
  readonly proj: Projection;
  readonly W: number;
  readonly H: number;
  /** Output pixels per world cell at the projection's centre. */
  readonly cell: number;
  /** Line widths and screen-sized symbols grow with the output, so big exports aren't hairline. */
  readonly u: number;
  private mapW: number;
  private mapH: number;

  private view: PlaneView;

  constructor(ctx: CanvasRenderingContext2D, proj: Projection, W: number, H: number, view?: PlaneView) {
    this.ctx = ctx;
    this.proj = proj;
    this.W = W;
    this.H = H;
    const m = editor.model!;
    this.mapW = m.W;
    this.mapH = m.H;
    this.view = view ?? { cx: (proj.x0 + proj.x1) / 2, cy: (proj.y0 + proj.y1) / 2, scale: W / (proj.x1 - proj.x0) };
    this.cell = this.view.scale * proj.k0 * ((2 * PI) / m.W);
    // exports thicken lines and symbols with their size; the live view keeps screen sizes
    this.u = view ? 1 : Math.max(1, W / 1800);
  }

  lonLat(x: number, y: number): [number, number] {
    return [(x / this.mapW) * 2 * PI - PI, PI / 2 - (y / this.mapH) * PI];
  }

  px([X, Y]: [number, number]): [number, number] {
    const v = this.view;
    return [(X - v.cx) * v.scale + this.W / 2, (v.cy - Y) * v.scale + this.H / 2];
  }

  /** Output pixel of a world point, or null where the projection hides it. */
  at(x: number, y: number): [number, number] | null {
    const [lon, lat] = this.lonLat(x, y);
    const f = this.proj.forward(lon, lat);
    return f ? this.px(f) : null;
  }

  /**
   * A world polyline as runs of visible output points, each with its position
   * along the line (0…1). Runs break where the line leaves the map, jumps
   * across a seam, or (on a double-sided map) crosses from one disk to the
   * other: there both runs end exactly on the shared rim.
   */
  runsT(pts: Vec2[]): { pt: [number, number]; t: number }[][] {
    const out: { pt: [number, number]; t: number }[][] = [];
    let cur: { pt: [number, number]; t: number }[] = [];
    const jump = Math.max(this.W, this.H) * 0.25;
    const two = this.proj.parts > 1;
    const n = Math.max(1, pts.length - 1);
    let prev: [number, number] | null = null;
    pts.forEach(([x, y], i) => {
      const t = i / n;
      const ll = this.lonLat(x, y);
      if (two && prev && Math.sign(ll[1]) !== Math.sign(prev[1]) && ll[1] !== 0) {
        // cross the equator: interpolate to it, finish on one rim and start on the other
        const f = prev[1] / (prev[1] - ll[1]);
        const lonE = prev[0] + Math.atan2(Math.sin(ll[0] - prev[0]), Math.cos(ll[0] - prev[0])) * f;
        const from = prev[1] < 0 ? 1 : 0;
        cur.push({ pt: this.px(this.proj.clamp(lonE, 0, from)), t });
        if (cur.length > 1) out.push(cur);
        cur = [{ pt: this.px(this.proj.clamp(lonE, 0, 1 - from)), t }];
      }
      prev = ll;
      const f = this.proj.forward(ll[0], ll[1]);
      const p = f ? this.px(f) : null;
      if (!p || (cur.length && Math.hypot(p[0] - cur[cur.length - 1].pt[0], p[1] - cur[cur.length - 1].pt[1]) > jump)) {
        if (cur.length > 1) out.push(cur);
        cur = p ? [{ pt: p, t }] : [];
        return;
      }
      cur.push({ pt: p, t });
    });
    if (cur.length > 1) out.push(cur);
    return out;
  }

  runs(pts: Vec2[]): [number, number][][] {
    return this.runsT(pts).map((r) => r.map((q) => q.pt));
  }

  /**
   * Fill a world polygon correctly clipped to the map: on world maps it's
   * drawn again shifted a full turn where it crosses the edge meridian; on
   * disks, hidden points are pulled to the rim.
   */
  fillPolygon(pts: Vec2[], fill: () => void) {
    const ctx = this.ctx;
    const proj = this.proj;
    const ll = pts.map(([x, y]) => this.lonLat(x, y));
    const lon0 = (proj.params.lon0 * PI) / 180;
    if (proj.wraps) {
      // longitudes relative to the centre, unwrapped along the outline
      const rel: number[] = [];
      let prev = 0;
      ll.forEach(([lon], i) => {
        let l = Math.atan2(Math.sin(lon - lon0), Math.cos(lon - lon0));
        if (i > 0) l = prev + Math.atan2(Math.sin(l - prev), Math.cos(l - prev));
        rel.push(l);
        prev = l;
      });
      const lo = Math.min(...rel);
      const hi = Math.max(...rel);
      const shifts = [0];
      if (hi > PI) shifts.push(-2 * PI);
      if (lo < -PI) shifts.push(2 * PI);
      ctx.save();
      this.clipTo(0);
      for (const s of shifts) {
        ctx.beginPath();
        rel.forEach((l, i) => {
          const [X, Y] = this.px(forwardUnwrapped(proj, l + s, ll[i][1]));
          if (i === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        });
        ctx.closePath();
        fill();
      }
      ctx.restore();
      return;
    }
    for (let part = 0; part < proj.parts; part++) {
      // skip a disk the shape never touches
      if (!ll.some(([lon, lat]) => (proj.parts > 1 ? (part === 0 ? lat >= 0 : lat < 0) : proj.forward(lon, lat) !== null))) continue;
      ctx.save();
      this.clipTo(part);
      ctx.beginPath();
      ll.forEach(([lon, lat], i) => {
        const [X, Y] = this.px(proj.clamp(lon, lat, part));
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      });
      ctx.closePath();
      fill();
      ctx.restore();
    }
  }

  /** Whether an output pixel lies on the map (inside its outline). */
  inside(x: number, y: number): boolean {
    const v = this.view;
    return this.proj.inverse(v.cx + (x - this.W / 2) / v.scale, v.cy - (y - this.H / 2) / v.scale) !== null;
  }

  clipTo(part: number) {
    const ctx = this.ctx;
    ctx.beginPath();
    this.proj.outline(part).forEach((p, i) => {
      const [X, Y] = this.px(p);
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    });
    ctx.closePath();
    ctx.clip();
  }

  strokeRuns(runs: [number, number][][]) {
    const ctx = this.ctx;
    ctx.beginPath();
    for (const r of runs) {
      ctx.moveTo(r[0][0], r[0][1]);
      for (let i = 1; i < r.length; i++) ctx.lineTo(r[i][0], r[i][1]);
    }
    ctx.stroke();
  }
}
