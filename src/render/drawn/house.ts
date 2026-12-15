import { COVER_TONES, isWall, kindOf, onFigure, ROOF_PITCH, ROUND_SIDES, STOREY_M, type Building, type BuildingPart, type RoofKind } from '../../model/buildings';
import type { DrawnStyle } from './styles';

/*
 * A building drawn standing up. The map is seen from right above and a building a little from the
 * south: its plan lies true on the ground, and whatever is higher is drawn further up the sheet.
 * So a house turned any way stands right, its street runs where it was drawn, and one drawing is
 * not needed for every turn. The walls that look south are seen, and the roof's slopes with the
 * light on them from the upper left.
 */

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface HouseView {
  /** The tile's corner, metres, and how many pixels there are to a metre and to a css pixel. */
  x0: number;
  y0: number;
  ppm: number;
  u: number;
  /** How far up the sheet a metre of height is drawn, as a share of a metre along it. */
  rise: number;
  style: DrawnStyle;
}

const whole: BuildingPart = { u: 0, v: 0, w: 1, d: 1, storeys: 0, roof: 'gable' };
/** Towers of a church, a town hall: a steep cap, not a house's roof. */
const SPIRES = new Set(['church', 'townhall', 'chapel', 'monastery', 'lighthouse']);

/** What is built to be held: it has slits to shoot from and no windows. A castle's hall and keep have theirs. */
const FORTS = new Set(['tower', 'roundtower', 'watchtower', 'gatehouse', 'castle']);
/** A gate's way through: its breadth and its height to the top of the arch, metres. */
const ARCH_M = [4.2, 4.4];

const shades = new Map<string, string>();
/** A colour (#rrggbb, or what this gave) lit by `k`: 1 as it is, less darker, more lighter. */
export function lit(color: string, k: number): string {
  const key = color + k.toFixed(2);
  let c = shades.get(key);
  if (!c) {
    // (a colour already lit may be lit again)
    const v = color[0] === '#' ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : color.match(/\d+/g)!.map(Number);
    // (shade goes towards brown, light towards cream, as a wash does)
    const to = k < 1 ? [58, 36, 22] : [255, 246, 220];
    const a = Math.min(0.85, Math.abs(1 - k));
    c = `rgb(${v.map((x, i) => Math.round(x + (to[i] - x) * a)).join(',')})`;
    shades.set(key, c);
  }
  return c;
}

/** The height it reaches up the sheet, metres: what a tile must look below itself for. */
export const tallM = (b: Building, rise: number) => {
  let top = b.storeys;
  for (const p of kindOf(b.kind ?? '')?.parts ?? []) top = Math.max(top, p.storeys);
  return (top * STOREY_M + Math.max(b.w, b.d)) * rise;
};

type P3 = [number, number, number];

/** The path of the ground a thing's shadow covers: its foot, and all the way over which the light carries it. */
function cast(ctx: Ctx, foot: [number, number][], dx: number, dy: number) {
  ctx.beginPath();
  const face = (pts: [number, number][]) => {
    // (all turned one way: two faces over one another are not a hole)
    let turn = 0;
    pts.forEach(([x, y], i) => {
      const [p, q] = pts[(i + 1) % pts.length];
      turn += x * q - p * y;
    });
    const list = turn < 0 ? pts.reverse() : pts;
    list.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  face(foot.map(([x, y]) => [x + dx, y + dy]));
  foot.forEach(([x, y], i) => {
    const [p, q] = foot[(i + 1) % foot.length];
    face([[x, y], [p, q], [p + dx, q + dy], [x + dx, y + dy]]);
  });
}

export function drawBuilding(ctx: Ctx, b: Building, o: HouseView) {
  const { ppm, u, rise, style } = o;
  const big = Math.max(b.w, b.d) * ppm;
  const cos = Math.cos(b.rot);
  const sin = Math.sin(b.rot);
  const ox = (b.x - o.x0) * ppm;
  const oy = (b.y - o.y0) * ppm;
  const at = (a: number, c: number, z: number): [number, number] => {
    const [s, t] = onFigure(b, a, c);
    return [ox + (s * cos - t * sin) * ppm, oy + (s * sin + t * cos) * ppm - z * rise * ppm];
  };
  const trace = (pts: [number, number][]) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };
  const tone = (b.tone ?? 0) % COVER_TONES;
  const ruin = b.state === 'ruin';
  const site = b.state === 'site';

  if (big < 5 * u) {
    // (from afar: a roof and its shade, no more)
    const z = b.storeys * STOREY_M;
    const c = [at(-b.w / 2, -b.d / 2, z), at(b.w / 2, -b.d / 2, z), at(b.w / 2, b.d / 2, z), at(-b.w / 2, b.d / 2, z)];
    const g = [at(b.w / 2, -b.d / 2, 0), at(b.w / 2, b.d / 2, 0), at(-b.w / 2, b.d / 2, 0), at(-b.w / 2, -b.d / 2, 0)];
    ctx.fillStyle = style.ink;
    ctx.globalAlpha = 0.5;
    trace(g);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = style.roofs[b.cover][tone];
    trace(c);
    ctx.fill();
    ctx.strokeStyle = style.ink;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.5 * u;
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }

  const kind = kindOf(b.kind ?? '');
  const gate = b.kind === 'gatehouse';
  const parts = (kind?.parts ?? [{ ...whole, storeys: b.storeys, roof: b.roof, figure: b.figure }]).map((part) => {
    // (between a gate's towers the wall goes on over the arch, with its battlements: from aside a roof there makes a house of it)
    const p: BuildingPart = gate && part.u === 0 ? { ...part, storeys: 3, roof: 'flat' } : part;
    const w = p.w * b.w;
    const d = p.d * b.d;
    const cu = p.u * b.w;
    const cv = p.v * b.d;
    const roof: RoofKind = b.flat && p.roof !== 'dome' ? 'flat' : p.roof;
    // (a part's own frame: along its ridge, across it)
    const along = p.across ? d : w;
    const deep = p.across ? w : d;
    const put = (a: number, c: number, z: number) => (p.across ? at(cu - c, cv + a, z) : at(cu + a, cv + c, z));
    const foot = put(0, 0, 0);
    return { p, along, deep, put, roof, front: foot[1], round: p.figure === 'round' || (!kind && b.figure === 'round'), eaves: Math.max(0.6, p.storeys) * STOREY_M * (ruin ? 0.45 : 1) };
  });
  parts.sort((a, c) => a.front - c.front);

  /** A door's planks, or a window's bars and shutters, seen from near. */
  const opening = (q: [number, number][], door: boolean) => {
    const on = (t: number, v: number): [number, number] => [q[0][0] + (q[1][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * t + (q[3][1] - q[0][1]) * v];
    const quad = (a: number, c: number, v0: number, v1: number) => trace([on(a, v0), on(c, v0), on(c, v1), on(a, v1)]);
    const was = ctx.globalAlpha;
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(0.6 * u, ink * 0.5);
    ctx.fillStyle = lit(style.walls.shade, door ? 0.62 : 0.74);
    if (door) {
      quad(0.08, 0.92, 0, 0.95);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      for (const t of [0.3, 0.5, 0.7]) {
        ctx.moveTo(...on(t, 0));
        ctx.lineTo(...on(t, 0.95));
      }
      ctx.stroke();
    } else {
      for (const [a, c] of [[-0.55, -0.05], [1.05, 1.55]]) {
        quad(a, c, -0.04, 1.04);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = style.walls.light;
      ctx.beginPath();
      ctx.moveTo(...on(0.5, 0));
      ctx.lineTo(...on(0.5, 1));
      ctx.moveTo(...on(0, 0.5));
      ctx.lineTo(...on(1, 0.5));
      ctx.stroke();
      ctx.strokeStyle = style.ink;
    }
    ctx.lineWidth = ink;
    ctx.globalAlpha = was;
    ctx.fillStyle = lit(style.ink, 1.08);
  };
  /** Slits to shoot from, above the ground floor. */
  const slits = (a: [number, number], c: [number, number], lm: number, up: number, storeys: number) => {
    if (lm < 1.6) return;
    const bays = Math.max(1, Math.round(lm / 4));
    const sh = up / storeys;
    ctx.fillStyle = lit(style.ink, 1.08);
    ctx.globalAlpha = 0.8;
    for (let f = 1; f < storeys; f++)
      for (let k = 0; k < bays; k++) {
        const t = (k + 0.5) / bays;
        const h = 0.15 / lm;
        const on = (v: number, z: number): [number, number] => [a[0] + (c[0] - a[0]) * v, a[1] + (c[1] - a[1]) * v - z];
        trace([on(t - h, sh * (f + 0.3)), on(t + h, sh * (f + 0.3)), on(t + h, sh * (f + 0.78)), on(t - h, sh * (f + 0.78))]);
        ctx.fill();
      }
    ctx.globalAlpha = 1;
  };
  /** The way through a gate: a dark arch with its stones about it, and the grating drawn up in it. */
  const archway = (a: [number, number], c: [number, number], lm: number) => {
    const half = Math.min(0.44, ARCH_M[0] / lm / 2);
    const top = ARCH_M[1] * rise * ppm;
    const on = (t: number, z: number): [number, number] => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - z];
    const arch = (wide: number, high: number): [number, number][] => {
      const spring = high * 0.55;
      return [on(0.5 - wide, 0), ...Array.from({ length: 13 }, (_, i) => on(0.5 - wide * Math.cos((i / 12) * Math.PI), spring + (high - spring) * Math.sin((i / 12) * Math.PI))), on(0.5 + wide, 0)];
    };
    ctx.fillStyle = lit(style.walls.light, 0.8);
    trace(arch(half * 1.2, top * 1.12));
    ctx.fill();
    ctx.lineWidth = ink * 0.7;
    ctx.stroke();
    const way = arch(half, top);
    ctx.fillStyle = lit(style.ink, 0.9);
    trace(way);
    ctx.fill();
    ctx.stroke();
    if (top > 14 * u) {
      ctx.save();
      trace(way);
      ctx.clip();
      ctx.strokeStyle = lit(style.walls.shade, 0.75);
      ctx.lineWidth = Math.max(0.7 * u, 0.12 * ppm);
      ctx.beginPath();
      for (let i = 1; i < 7; i++) {
        const t = 0.5 - half + (half * 2 * i) / 7;
        ctx.moveTo(...on(t, top));
        ctx.lineTo(...on(t, top * 0.6));
      }
      for (const z of [0.68, 0.84]) {
        ctx.moveTo(...on(0.5 - half, top * z));
        ctx.lineTo(...on(0.5 + half, top * z));
      }
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = style.ink;
    ctx.lineWidth = ink;
  };
  /** A wall's footing of stone, and the timbers of an upper storey. */
  const frame = (a: [number, number], c: [number, number], sh: number, storeys: number, lm: number, timber: boolean) => {
    const on = (t: number, z: number): [number, number] => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - z];
    ctx.lineWidth = ink * 0.6;
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = lit(style.walls.shade, 0.7);
    trace([on(0, 0), on(1, 0), on(1, sh * 0.13), on(0, sh * 0.13)]);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (!timber || storeys < 2) return;
    const n = Math.max(2, Math.round(lm / 1.6));
    ctx.strokeStyle = lit(style.ink, 1.22);
    ctx.lineWidth = Math.max(0.8 * u, 0.16 * ppm);
    ctx.beginPath();
    for (let f = 1; f < storeys; f++) {
      for (let k = 0; k <= n; k += Math.max(1, Math.floor(n / Math.max(2, Math.floor(lm / 3.2))))) {
        ctx.moveTo(...on(k / n, sh * f));
        ctx.lineTo(...on(k / n, sh * (f + 1)));
      }
      ctx.moveTo(...on(0, sh * (f + 0.9)));
      ctx.lineTo(...on(Math.min(0.5, 1 / n), sh * f));
      ctx.moveTo(...on(1, sh * (f + 0.9)));
      ctx.lineTo(...on(1 - Math.min(0.5, 1 / n), sh * f));
    }
    ctx.stroke();
    ctx.strokeStyle = style.ink;
    ctx.lineWidth = ink;
  };

  const ink = Math.max(0.55 * u, Math.min(1.5 * u, big * 0.022));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // its shadow on the ground, away from the light
  ctx.fillStyle = style.ink;
  ctx.globalAlpha = 0.2;
  for (const q of parts) {
    const len = q.eaves * 0.55 * ppm;
    const ends = q.round ? Array.from({ length: ROUND_SIDES }, (_, k) => [Math.cos((k / ROUND_SIDES) * 2 * Math.PI), Math.sin((k / ROUND_SIDES) * 2 * Math.PI)]) : [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const f: [number, number][] = ends.map(([a, c]) => q.put((a * q.along) / 2, (c * q.deep) / 2, 0));
    for (const s of [0.5, 1]) {
      cast(ctx, f, len * s, len * 0.42 * s);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = style.ink;
  ctx.lineWidth = ink;

  for (const q of parts) {
    const { along, deep, put, eaves, p } = q;
    const hw = along / 2;
    const hd = deep / 2;
    const plan: [number, number][] = q.round ? Array.from({ length: ROUND_SIDES }, (_, k): [number, number] => [Math.cos((k / ROUND_SIDES) * 2 * Math.PI) * hw, Math.sin((k / ROUND_SIDES) * 2 * Math.PI) * hd]) : [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    const cover = p.cover ?? b.cover;
    const roofColor = style.roofs[cover][(p.tone ?? tone) % COVER_TONES];
    const tent = cover === 'canvas' || cover === 'felt';
    const stone = cover === 'slate' || isWall(b) || b.kind === 'castle' || b.kind === 'tower' || b.kind === 'gatehouse';
    const wall = tent ? roofColor : cover === 'shingle' && !stone ? lit(style.walls.shade, 0.9) : cover === 'clay' ? lit(roofColor, 1.1) : style.walls.light;
    // ---- the walls that look this way
    const n = plan.length;
    const seen: { a: [number, number]; c: [number, number]; light: number; side: number }[] = [];
    for (let i = 0; i < n; i++) {
      const a = put(plan[i][0], plan[i][1], 0);
      const c = put(plan[(i + 1) % n][0], plan[(i + 1) % n][1], 0);
      const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      const nx = (c[1] - a[1]) / l;
      const ny = -(c[0] - a[0]) / l;
      if (ny <= 0.02) continue;
      seen.push({ a, c, light: 0.93 - 0.36 * nx - 0.05 * ny, side: i });
    }
    const up = eaves * rise * ppm;
    if (up > 0.6) {
      seen.sort((s, t) => s.a[1] + s.c[1] - t.a[1] - t.c[1]);
      for (const s of seen) {
        ctx.fillStyle = lit(wall, s.light);
        trace([s.a, s.c, [s.c[0], s.c[1] - up], [s.a[0], s.a[1] - up]]);
        ctx.fill();
        if (!q.round) ctx.stroke();
      }
      if (q.round && seen.length) {
        ctx.beginPath();
        const row = plan.map((v) => put(v[0], v[1], 0)).filter((v) => v[1] >= put(0, 0, 0)[1] - 0.01).sort((a, c) => a[0] - c[0]);
        ctx.moveTo(row[0][0], row[0][1] - up);
        for (const v of row) ctx.lineTo(v[0], v[1]);
        ctx.lineTo(row[row.length - 1][0], row[row.length - 1][1] - up);
        ctx.stroke();
      }
      // doors and windows, once there is room to see them
      if (!tent && !isWall(b) && !ruin && up > 4 * u && big > 20 * u)
        for (const s of seen) {
          const l = Math.hypot(s.c[0] - s.a[0], s.c[1] - s.a[1]);
          const lm = l / ppm;
          if (gate && p.u === 0) {
            if (s.side % 2 === 0) archway(s.a, s.c, lm);
            continue;
          }
          if (FORTS.has(b.kind ?? '') && (b.kind !== 'castle' || q.round || q.roof === 'flat')) {
            slits(s.a, s.c, lm, up, Math.max(1, Math.round(p.storeys)));
            continue;
          }
          if (lm < 2.6 || q.round) continue;
          const bays = Math.max(1, Math.floor(lm / 3.2));
          const storeys = Math.max(1, Math.round(p.storeys));
          const sh = up / storeys;
          const spot = (t: number, w: number, y0: number, y1: number): [number, number][] => {
            const x = (k: number) => s.a[0] + (s.c[0] - s.a[0]) * k;
            const y = (k: number) => s.a[1] + (s.c[1] - s.a[1]) * k;
            const h = w / lm / 2;
            return [[x(t - h), y(t - h) - y0], [x(t + h), y(t + h) - y0], [x(t + h), y(t + h) - y1], [x(t - h), y(t - h) - y1]];
          };
          ctx.fillStyle = lit(style.ink, 1.08);
          ctx.globalAlpha = 0.82;
          for (let f = 0; f < storeys; f++)
            for (let k = 0; k < bays; k++) {
              const t = (k + 0.5) / bays;
              const door = f === 0 && k === Math.floor(bays / 2) && lm > 4;
              trace(door ? spot(t, 1.15, 0, sh * 0.72) : spot(t, 0.8, sh * (f + 0.38), sh * (f + 0.76)));
              ctx.fill();
              if (sh > 22 * u) opening(door ? spot(t, 1.15, 0, sh * 0.72) : spot(t, 0.8, sh * (f + 0.38), sh * (f + 0.76)), door);
            }
          ctx.globalAlpha = 1;
          if (sh > 14 * u) frame(s.a, s.c, sh, storeys, lm, cover !== 'slate' && cover !== 'clay' && cover !== 'plaster');
          // (an upper storey's beam)
          if (storeys > 1 && cover !== 'slate' && sh > 5 * u) {
            ctx.globalAlpha = 0.5;
            ctx.lineWidth = ink * 0.7;
            for (let f = 1; f < storeys; f++) {
              ctx.beginPath();
              ctx.moveTo(s.a[0], s.a[1] - sh * f);
              ctx.lineTo(s.c[0], s.c[1] - sh * f);
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
            ctx.lineWidth = ink;
          }
        }
    }
    // ---- the roof
    const top: [number, number][] = plan.map((v) => put(v[0], v[1], eaves));
    if (ruin || site) {
      ctx.fillStyle = lit(style.walls.shade, 0.72);
      trace(top);
      ctx.fill();
      ctx.stroke();
      if (site)
        for (let k = 0; k <= 5; k++) {
          const a = -hw + (2 * hw * k) / 5;
          const r = [put(a, -hd, eaves), put(a, 0, eaves + hd * ROOF_PITCH), put(a, hd, eaves)];
          ctx.beginPath();
          ctx.moveTo(...r[0]);
          ctx.lineTo(...r[1]);
          ctx.lineTo(...r[2]);
          ctx.stroke();
        }
      continue;
    }
    if (q.roof === 'flat') {
      ctx.fillStyle = lit(isWall(b) || stone ? style.walls.light : roofColor, 0.97);
      trace(top);
      ctx.fill();
      ctx.stroke();
      // battlements along a wall's and a tower's edge
      const tooth = 1.6 * ppm;
      const [mx, my] = [top.reduce((s, v) => s + v[0], 0) / n, top.reduce((s, v) => s + v[1], 0) / n];
      /** Which way the middle of the roof is from one of its edges, square to the edge. */
      const inward = (a: [number, number], c: [number, number]): [number, number] => {
        const l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
        const s = (mx - a[0]) * -(c[1] - a[1]) + (my - a[1]) * (c[0] - a[0]) < 0 ? -1 : 1;
        return [(-(c[1] - a[1]) / l) * s, ((c[0] - a[0]) / l) * s];
      };
      if ((isWall(b) || stone) && tooth > 3.4 * u) {
        ctx.fillStyle = lit(style.walls.light, 0.9);
        ctx.lineWidth = ink * 0.75;
        for (let i = 0; i < n; i++) {
          const a = top[i];
          const c = top[(i + 1) % n];
          const l = Math.hypot(c[0] - a[0], c[1] - a[1]);
          const m = Math.floor(l / (2 * tooth));
          for (let k = 0; k < m; k++) {
            const t0 = (k + 0.25) / m;
            const t1 = (k + 0.75) / m;
            const e: [number, number] = [a[0] + (c[0] - a[0]) * t0, a[1] + (c[1] - a[1]) * t0];
            const f: [number, number] = [a[0] + (c[0] - a[0]) * t1, a[1] + (c[1] - a[1]) * t1];
            const z = 1.3 * rise * ppm;
            // (as thick as the parapet, inwards: along a wall that runs up the sheet only their tops are seen)
            const thick = Math.min(0.75, Math.min(hw, hd) * 0.4) * ppm;
            const [ix, iy] = inward(a, c);
            const raised = ([x, y]: [number, number], by: number): [number, number] => [x + ix * thick * by, y + iy * thick * by - z];
            ctx.fillStyle = lit(style.walls.light, 1.06);
            trace([raised(e, 0), raised(f, 0), raised(f, 1), raised(e, 1)]);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = lit(style.walls.light, 0.9);
            const [p, q]: [[number, number], [number, number]] = iy < 0 ? [e, f] : [raised(e, 1), raised(f, 1)].map(([x, y]): [number, number] => [x, y + z]) as [[number, number], [number, number]];
            if (Math.abs(f[0] - e[0]) > 0.8 * u) {
              trace([p, q, [q[0], q[1] - z], [p[0], p[1] - z]]);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
        ctx.lineWidth = ink;
      }
      continue;
    }
    if (q.roof === 'dome' || (q.round && tent)) {
      const c = put(0, 0, eaves);
      const r = Math.min(hw, hd) * ppm;
      const h = r * (tent ? 0.5 : 0.35) + r * rise * (tent ? 0.55 : 0.95);
      const grad = ctx.createRadialGradient(c[0] - r * 0.35, c[1] - h * 0.55, r * 0.1, c[0], c[1], r * 1.25);
      grad.addColorStop(0, lit(roofColor, 1.22));
      grad.addColorStop(0.55, roofColor);
      grad.addColorStop(1, lit(roofColor, 0.62));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(c[0], c[1], r, h, 0, Math.PI, 2 * Math.PI);
      ctx.ellipse(c[0], c[1], r, r * 0.92, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      continue;
    }
    if (q.round) {
      // (a cone)
      const tip = put(0, 0, eaves + Math.min(hw, hd) * 1.5);
      const order = top.map((v, i) => ({ v, w: top[(i + 1) % n], y: v[1] })).sort((a, c) => a.y - c.y);
      for (const e of order) {
        const mx = (e.v[0] + e.w[0]) / 2 - tip[0];
        ctx.fillStyle = lit(roofColor, 1.02 - 0.34 * Math.max(-0.6, Math.min(1, mx / (hw * ppm))));
        trace([e.v, e.w, tip]);
        ctx.fill();
      }
      const row = top.slice().sort((a, c) => a[0] - c[0]);
      ctx.beginPath();
      ctx.moveTo(...row[0]);
      ctx.lineTo(...tip);
      ctx.lineTo(...row[row.length - 1]);
      for (const v of top.filter((v) => v[1] >= row[0][1]).sort((a, c) => c[0] - a[0])) ctx.lineTo(...v);
      ctx.closePath();
      ctx.stroke();
      continue;
    }
    // (the ridge runs along the part; a hipped roof draws its ends in)
    const spire = SPIRES.has(b.kind ?? '') && p.storeys >= 5 && Math.max(along, deep) < 9;
    const over = tent ? 0 : 0.35;
    const W = hw + over;
    const D = hd + over;
    const half = q.roof === 'hip' ? Math.min(W, D) : D;
    const z = eaves + (spire ? half * 3.1 : half * ROOF_PITCH);
    const rx = q.roof === 'hip' ? Math.max(0, W - D) : W;
    const ry = q.roof === 'hip' ? Math.max(0, D - W) : 0;
    const A: P3 = [-W, -D, eaves];
    const B: P3 = [W, -D, eaves];
    const C: P3 = [W, D, eaves];
    const E: P3 = [-W, D, eaves];
    const R0: P3 = ry ? [0, -ry, z] : [-rx, 0, z];
    const R1: P3 = ry ? [0, ry, z] : [rx, 0, z];
    const faces: { pts: P3[]; nx: number; ny: number; gable?: boolean }[] = ry
      ? [
          { pts: [A, B, R0], nx: 0, ny: -1 },
          { pts: [B, C, R1, R0], nx: 1, ny: 0 },
          { pts: [C, E, R1], nx: 0, ny: 1 },
          { pts: [E, A, R0, R1], nx: -1, ny: 0 },
        ]
      : [
          { pts: [A, B, R1, R0], nx: 0, ny: -1 },
          { pts: [B, C, R1], nx: 1, ny: 0, gable: q.roof === 'gable' },
          { pts: [C, E, R0, R1], nx: 0, ny: 1 },
          { pts: [E, A, R0], nx: -1, ny: 0, gable: q.roof === 'gable' },
        ];
    const turn = p.across ? b.rot + Math.PI / 2 : b.rot;
    const shown = faces
      .map((f) => {
        const s = f.pts.map((v) => put(v[0], v[1], v[2]));
        let area = 0;
        for (let i = 0; i < s.length; i++) {
          const a = s[i];
          const c = s[(i + 1) % s.length];
          area += a[0] * c[1] - c[0] * a[1];
        }
        const wx = f.nx * Math.cos(turn) - f.ny * Math.sin(turn);
        const wy = f.nx * Math.sin(turn) + f.ny * Math.cos(turn);
        return { ...f, s, area, wx, wy, y: s.reduce((m, v) => m + v[1], 0) / s.length };
      })
      .filter((f) => f.area > 0.3)
      .sort((a, c) => a.y - c.y);
    for (const f of shown) {
      const light = 0.98 - 0.2 * f.wx - 0.16 * f.wy + (f.wy < 0 && f.wx < 0.3 ? 0.08 : 0);
      ctx.fillStyle = f.gable ? lit(wall, 0.93 - 0.36 * f.wx) : lit(roofColor, light);
      trace(f.s);
      ctx.fill();
      // its courses, from the ridge to the eaves
      if (!f.gable && !tent && big > 13 * u) {
        const [e0, e1] = [f.s[0], f.s[1]];
        const r0 = f.s[f.s.length - 1];
        const r1 = f.s.length === 4 ? f.s[2] : r0;
        const len = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
        // (as many as there are, or as there is room for)
        const m = Math.min(Math.max(26, Math.round(len / ppm / (cover === 'thatch' ? 0.3 : 0.4))), Math.round(len / (3.4 * u)));
        ctx.globalAlpha = cover === 'thatch' ? 0.34 : 0.27;
        ctx.lineWidth = Math.max(0.4 * u, ink * 0.55);
        ctx.beginPath();
        for (let k = 1; k < m; k++) {
          const t = k / m;
          const from = cover === 'thatch' ? 0.12 + 0.3 * ((k * 7) % 5) * 0.2 : 0;
          const ex = e0[0] + (e1[0] - e0[0]) * t;
          const ey = e0[1] + (e1[1] - e0[1]) * t;
          const qx = r0[0] + (r1[0] - r0[0]) * t;
          const qy = r0[1] + (r1[1] - r0[1]) * t;
          ctx.moveTo(ex + (qx - ex) * from, ey + (qy - ey) * from);
          ctx.lineTo(ex + (qx - ex) * 0.94, ey + (qy - ey) * 0.94);
        }
        if (cover !== 'thatch' && big > 40 * u)
          for (let k = 1, rows = Math.max(4, Math.min(Math.round(half / 0.42), Math.round(Math.hypot(r0[0] - e0[0], r0[1] - e0[1]) / (4 * u)))); k < rows; k++) {
            const t = k / rows;
            ctx.moveTo(e0[0] + (r0[0] - e0[0]) * t, e0[1] + (r0[1] - e0[1]) * t);
            ctx.lineTo(e1[0] + (r1[0] - e1[0]) * t, e1[1] + (r1[1] - e1[1]) * t);
          }
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = ink;
        trace(f.s);
      }
      ctx.stroke();
    }
    if (!spire && !tent && !kind && big > 16 * u && along > 5 && cover !== 'shingle') {
      // (a chimney by the ridge, on the side its tone says)
      const side = tone % 2 ? -1 : 1;
      const x = side * Math.max(0, rx - 1.4);
      const [w2, d2, t0, t1] = [0.42, 0.42, z - 0.5, z + 1.1];
      const top: [number, number][] = [put(x - w2, -d2, t1), put(x + w2, -d2, t1), put(x + w2, d2, t1), put(x - w2, d2, t1)];
      const low: [number, number][] = [put(x - w2, -d2, t0), put(x + w2, -d2, t0), put(x + w2, d2, t0), put(x - w2, d2, t0)];
      ctx.fillStyle = lit(style.walls.shade, 0.86);
      for (let i = 0; i < 4; i++) {
        const k = (i + 1) % 4;
        // (the sides that look down the sheet)
        if ((top[k][0] - top[i][0]) * (low[i][1] - top[i][1]) >= 0) continue;
        trace([top[i], top[k], low[k], low[i]]);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = lit(style.ink, 1.12);
      trace(top);
      ctx.fill();
      ctx.stroke();
    }
    if (spire && b.kind !== 'townhall' && big > 12 * u) {
      const t = put(0, 0, z);
      const s = 2.2 * ppm;
      ctx.beginPath();
      ctx.moveTo(t[0], t[1]);
      ctx.lineTo(t[0], t[1] - s);
      ctx.moveTo(t[0] - s * 0.32, t[1] - s * 0.66);
      ctx.lineTo(t[0] + s * 0.32, t[1] - s * 0.66);
      ctx.stroke();
    }
  }
}
