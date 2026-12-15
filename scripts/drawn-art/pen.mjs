// The pen the starter drawings are made with: a nib that swells and thins, a hand that is never
// quite straight, washes under the line. Light falls from the upper left, shade lies to the right.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const INK = '#3a2717';
export const C = {
  paper: '#f1e3bd',
  light: '#e9d7a9',
  mid: '#d2b888',
  shade: '#a98a60',
  deep: '#7a5b3b',
  wall: '#eedfba',
  wallShade: '#c9ae82',
  stone: '#d9cba8',
  stoneShade: '#a99878',
  red: '#b0523a',
  redShade: '#7f3628',
  slate: '#76858a',
  slateShade: '#515f66',
  straw: '#cfa655',
  strawShade: '#9a7434',
  wood: '#9a7248',
  woodShade: '#6c4c2e',
  fir: '#75814f',
  firShade: '#4c5a3a',
  leaf: '#939a55',
  leafShade: '#66703c',
  autumn: '#bd7f42',
  autumnShade: '#8a5529',
  snow: '#fbf7ea',
  snowShade: '#b9c2c0',
  sea: '#7fa39c',
  gold: '#d9a441',
};

const f = (v) => (Math.round(v * 10) / 10).toString();
export const path = (pts, close = true) => 'M' + pts.map(([x, y]) => f(x) + ' ' + f(y)).join('L') + (close ? 'Z' : '');

/** A pen that draws into a list of SVG elements. */
export function pen(seed) {
  const r = rng(seed);
  const out = [];
  const defs = [];
  let ids = 0;
  const j = (a) => (r() - 0.5) * 2 * a;

  /** The points of a line with a hand's tremble, smoothed, about 3 units apart. */
  const hand = (pts, shake = 0.5) => {
    const o = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i - 1] ?? pts[i];
      const b = pts[i];
      const c = pts[i + 1];
      const d = pts[i + 2] ?? c;
      const n = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / 3.5));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const q = (m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t * t * t);
        o.push([q(0) + (k ? j(shake) : 0), q(1) + (k ? j(shake) : 0)]);
      }
    }
    o.push(pts[pts.length - 1]);
    return o;
  };

  /** A line of the nib: thick where it is pressed, thin at its ends. `press`: 'both' ends thin, 'down' thick at the start, 'even'. */
  const ink = (pts, w = 2, { press = 'both', color = INK, alpha = 1, shake = 0.45, straight = false } = {}) => {
    const p = straight ? pts : hand(pts, shake);
    const L = [];
    const R = [];
    const n = p.length - 1;
    for (let i = 0; i <= n; i++) {
      const a = p[Math.max(0, i - 1)];
      const b = p[Math.min(n, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const t = n ? i / n : 0;
      const k = press === 'even' ? 0.85 + 0.15 * Math.sin(Math.PI * t) : press === 'down' ? 1 - 0.85 * Math.pow(t, 1.3) : 0.28 + 0.72 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.6);
      const h = (w / 2) * k * (0.9 + 0.2 * r());
      const nx = -(b[1] - a[1]) / l;
      const ny = (b[0] - a[0]) / l;
      L.push([p[i][0] + nx * h, p[i][1] + ny * h]);
      R.push([p[i][0] - nx * h, p[i][1] - ny * h]);
    }
    out.push(`<path d="${path([...L, ...R.reverse()])}" fill="${color}"${alpha < 1 ? ` fill-opacity="${alpha}"` : ''}/>`);
  };

  const fill = (pts, color, alpha = 1, extra = '') => out.push(`<path d="${path(pts)}" fill="${color}"${alpha < 1 ? ` fill-opacity="${alpha}"` : ''}${extra}/>`);
  const raw = (s) => out.push(s);

  /** A wash that thins away towards the foot, so a drawing stands on the paper without an edge. */
  const fade = (color, y0, y1, a0 = 1, a1 = 0) => {
    const id = 'g' + seed.toString(36) + ids++;
    defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${f(y0)}" x2="0" y2="${f(y1)}"><stop offset="0" stop-color="${color}" stop-opacity="${a0}"/><stop offset="1" stop-color="${color}" stop-opacity="${a1}"/></linearGradient>`);
    return `url(#${id})`;
  };
  const clip = (pts) => {
    const id = 'c' + seed.toString(36) + ids++;
    defs.push(`<clipPath id="${id}"><path d="${path(pts)}"/></clipPath>`);
    return id;
  };
  const group = (attrs, draw) => {
    out.push(`<g ${attrs}>`);
    draw();
    out.push('</g>');
  };
  const svg = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${out.join('')}</svg>\n`;
  return { r, j, hand, ink, fill, raw, fade, clip, group, svg, range: (a, b) => a + (b - a) * r() };
}
