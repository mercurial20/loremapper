import { C, INK, pen } from './pen.mjs';

// What is seen only from near: what grows and lies about on the ground, and what people leave about
// their houses and keep on their plots. Drawn with a bolder line than the rest, for it is seen small.

const TAU = Math.PI * 2;
const done = (p, w, h, foot) => ({ svg: p.svg(w, h), w, h, foot: foot / h });
const ring = (x, y, rx, ry, n = 14, a0 = 0) => Array.from({ length: n }, (_, i) => [x + Math.cos(a0 + (i / n) * TAU) * rx, y + Math.sin(a0 + (i / n) * TAU) * ry]);
const oval = (p, x, y, rx, ry, fill, w = 2, alpha = 1) => p.raw(`<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fill}"${alpha < 1 ? ` fill-opacity="${alpha}"` : ''}${w ? ` stroke="${INK}" stroke-width="${w}"` : ''}/>`);
const line = (p, pts, w, o = {}) => p.ink(pts, w, { press: 'even', shake: 0.25, ...o });
const box = (p, pts, fill, w = 2) => {
  p.fill(pts, fill);
  line(p, [...pts, pts[0]], w, { straight: true });
};
/** The shade a thing throws to its right. */
const shade = (p, x, y, rx, ry) => oval(p, x, y, rx, ry, INK, 0, 0.18);

// ---------------------------------------------------------------- what grows

const blades = (p, x, base, n, h, color, spread = 11, w = 3) => {
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? (i / (n - 1) - 0.5) * 2 : 0;
    const l = h * p.range(0.6, 1) * (1 - Math.abs(t) * 0.22);
    p.ink([[x + t * spread * 0.35, base], [x + t * spread * 0.7, base - l * 0.6], [x + t * spread * 1.5, base - l]], w, { press: 'down', color });
  }
};

const tuft = (seed, dry) => {
  const p = pen(seed);
  blades(p, 30, 42, 7, 32, dry ? '#a5803f' : '#7f8a42', 12, 4);
  blades(p, 30, 42, 5, 24, dry ? '#7b5c2a' : '#58622f', 10, 2.6);
  return done(p, 60, 46, 42);
};

const PETALS = ['#f6efd8', '#e2b23c', '#b4523f', '#7d7fb0', '#d79aa0', '#f0ddb0'];
const flower = (seed) => {
  const p = pen(seed);
  const color = PETALS[Math.floor(seed / 101) % PETALS.length];
  blades(p, 30, 54, 5, 18, '#6b7539', 12, 3);
  for (const [dx, h] of [[-9, p.range(26, 32)], [2, p.range(36, 42)], [12, p.range(22, 30)]]) {
    const x = 30 + dx;
    const y = 54 - h;
    p.ink([[30 + dx * 0.3, 54], [x - 1, y + h * 0.4], [x, y]], 2.4, { press: 'even', color: '#586232' });
    for (let k = 0; k < 5; k++) oval(p, x + Math.cos((k / 5) * TAU) * 3.8, y + Math.sin((k / 5) * TAU) * 3.4, 3.2, 3, color, 0.9);
    oval(p, x, y, 2.1, 2, C.gold, 0.9);
  }
  return done(p, 60, 58, 54);
};

const fern = (seed) => {
  const p = pen(seed);
  for (const t of [-1, -0.5, 0.05, 0.55, 1]) {
    const l = p.range(27, 34);
    const e = [34 + t * l, 44 - l * (1 - Math.abs(t) * 0.55)];
    const m = [34 + t * l * 0.45, 44 - l * 0.72];
    p.ink([[34, 46], m, e], 2.2, { press: 'down', color: '#4f5a2c' });
    for (let k = 2; k < 9; k++) {
      const u = k / 9;
      const q = [34 * (1 - u) ** 2 + 2 * u * (1 - u) * m[0] + u * u * e[0], 46 * (1 - u) ** 2 + 2 * u * (1 - u) * m[1] + u * u * e[1]];
      const s = 7 * (1 - u * 0.75);
      p.ink([q, [q[0] - s * 0.8, q[1] - s * 0.45]], 2.6, { press: 'down', color: '#73803d' });
      p.ink([q, [q[0] + s * 0.8, q[1] - s * 0.45]], 2.6, { press: 'down', color: '#66723a' });
    }
  }
  return done(p, 70, 50, 46);
};

const mushroom = (seed) => {
  const p = pen(seed);
  const red = seed % 2;
  shade(p, 30, 43, 18, 4);
  const one = (x, y, s) => {
    box(p, [[x - 3 * s, y], [x - 2.4 * s, y - 13 * s], [x + 2.4 * s, y - 13 * s], [x + 3.4 * s, y]], C.snow, 1.8);
    const cap = [];
    for (let k = 0; k <= 10; k++) cap.push([x - Math.cos((k / 10) * Math.PI) * 11 * s, y - 12 * s - Math.sin((k / 10) * Math.PI) * 11 * s]);
    p.fill(cap, red ? '#b4523a' : '#a9783f');
    line(p, [...cap, cap[0]], 2);
    if (red) for (const [a, b] of [[-5, 4], [1, 7], [5, 3]]) oval(p, x + a * s, y - (12 + b) * s, 1.5 * s, 1.3 * s, C.snow, 0);
  };
  one(38, 42, 0.8);
  one(24, 44, 1.15);
  return done(p, 60, 48, 44);
};

const leaves = (seed) => {
  const p = pen(seed);
  for (let i = 0; i < 9; i++) {
    const x = p.range(8, 52);
    const y = p.range(7, 33);
    const a = p.range(0, TAU);
    const l = p.range(5, 8);
    const e = [x + Math.cos(a) * l, y + Math.sin(a) * l * 0.7];
    const n = [-Math.sin(a) * 2.4, Math.cos(a) * 2.2];
    p.fill([[x, y], [(x + e[0]) / 2 + n[0], (y + e[1]) / 2 + n[1]], e, [(x + e[0]) / 2 - n[0], (y + e[1]) / 2 - n[1]]], ['#b0763c', '#96602f', '#c39350', '#8b7a40'][i % 4], 0.9);
    p.ink([[x, y], e], 1, { alpha: 0.7 });
  }
  return done(p, 60, 40, 20);
};

const lily = (seed) => {
  const p = pen(seed);
  for (const [x, y, r] of [[20, 20, 13], [43, 14, 10], [44, 30, 11]]) {
    const a = p.range(0, TAU);
    const pad = [[x, y]];
    for (let k = 0; k <= 14; k++) pad.push([x + Math.cos(a + 0.3 + (k / 14) * (TAU - 0.6)) * r, y + Math.sin(a + 0.3 + (k / 14) * (TAU - 0.6)) * r * 0.62]);
    p.fill(pad, '#7f9150');
    line(p, [...pad, pad[0]], 1.7);
    for (let k = 1; k < 5; k++) p.ink([[x, y], [x + Math.cos(a + k * 1.25) * r * 0.75, y + Math.sin(a + k * 1.25) * r * 0.46]], 1, { alpha: 0.5 });
  }
  if (seed % 2) {
    for (let k = 0; k < 6; k++) oval(p, 20 + Math.cos((k / 6) * TAU) * 4.2, 17 + Math.sin((k / 6) * TAU) * 2.8, 3.1, 2.4, C.snow, 1);
    oval(p, 20, 16.5, 2, 1.6, C.gold, 0.8);
  }
  return done(p, 62, 44, 22);
};

// ---------------------------------------------------------------- what lies about

const stone = (p, x, y, rx, ry, fill = C.stone) => {
  const o = ring(x, y, rx, ry, 9, p.r()).map(([a, b]) => [a + p.j(rx * 0.12), b + p.j(ry * 0.12)]);
  p.fill(o, fill);
  p.fill([[x, y - ry * 0.2], [x + rx * 0.9, y - ry * 0.1], [x + rx * 0.6, y + ry * 0.75], [x - rx * 0.3, y + ry * 0.85]], C.stoneShade, 0.75);
  line(p, [...o, o[0]], 2);
};
const pebble = (seed) => {
  const p = pen(seed);
  shade(p, 33, 26, 24, 6);
  stone(p, 41, 20, p.range(9, 13), p.range(6, 8));
  stone(p, 20, 22, p.range(11, 15), p.range(8, 10), C.light);
  if (seed % 2) stone(p, 52, 27, 5, 3.6);
  return done(p, 62, 34, 28);
};

const crack = (seed) => {
  const p = pen(seed);
  const run = (x, y, a, n, w) => {
    const pts = [[x, y]];
    for (let k = 0; k < n; k++) {
      a += p.j(0.75);
      pts.push([pts[k][0] + Math.cos(a) * 9, pts[k][1] + Math.sin(a) * 5.4]);
      if (w > 2 && k % 2) run(pts[k + 1][0], pts[k + 1][1], a + (p.r() < 0.5 ? 1 : -1), 2, w * 0.6);
    }
    p.ink(pts, w, { press: 'down', color: '#5b432f', alpha: 0.85 });
  };
  run(8, 14, 0.2, 6, 3.4);
  return done(p, 70, 40, 20);
};

const ripple = (seed) => {
  const p = pen(seed);
  for (let i = 0; i < 4; i++) {
    const y = 7 + i * 7;
    const x = 6 + (i % 2) * 9 + p.r() * 5;
    const l = p.range(30, 48);
    p.ink([[x, y], [x + l * 0.3, y - 2.6], [x + l * 0.7, y + 1.6], [x + l, y - 1]], 2.1, { color: '#8d683a', alpha: 0.6 });
  }
  return done(p, 72, 34, 17);
};

const drift = (seed) => {
  const p = pen(seed);
  for (let i = 0; i < 3; i++) {
    const y = 10 + i * 9;
    const x = 5 + (i % 2) * 12 + p.r() * 4;
    const l = p.range(34, 46);
    p.fill([[x, y], [x + l * 0.4, y - 5], [x + l, y], [x + l * 0.5, y + 2]], '#ffffff', 0.8);
    p.ink([[x, y], [x + l * 0.45, y + 2.2], [x + l, y - 0.6]], 2, { color: '#8197a0', alpha: 0.7 });
  }
  return done(p, 72, 36, 18);
};

const puddle = (seed) => {
  const p = pen(seed);
  const o = ring(36, 18, 28, 12, 12, p.r()).map(([x, y]) => [x + p.j(3), y + p.j(2)]);
  p.fill(o, '#8fada1');
  line(p, [...o, o[0]], 1.7);
  p.ink([[22, 15], [32, 13.5], [42, 15]], 1.4, { color: '#5c7f7b' });
  p.ink([[32, 22], [43, 21], [52, 22]], 1.4, { color: '#5c7f7b' });
  return done(p, 72, 36, 18);
};

const wave = (seed) => {
  const p = pen(seed);
  for (const [x, y, l] of [[6, 11, p.range(28, 36)], [p.range(22, 30), 21, p.range(24, 32)]])
    p.ink(Array.from({ length: 9 }, (_, k) => [x + (l * k) / 8, y - Math.sin((k / 8) * TAU * 1.5 - 0.4) * 2.1]), 2.2, { color: '#4d7471', alpha: 0.7, shake: 0.1 });
  return done(p, 70, 30, 16);
};

const stump = (seed) => {
  const p = pen(seed);
  shade(p, 34, 40, 24, 6);
  const o = [[14, 20], [12, 38], [7, 42], [22, 42], [30, 44], [40, 42], [52, 41], [46, 37], [44, 20]];
  p.fill(o, C.wood);
  p.fill([[34, 20], [34, 43], [52, 41], [46, 37], [44, 20]], C.woodShade);
  line(p, [...o, o[0]], 2.2);
  oval(p, 29, 19, 15, 7.5, C.paper, 2.2);
  oval(p, 29, 19, 9, 4.2, 'none', 1.1);
  oval(p, 28.5, 19, 4, 1.8, 'none', 1.1);
  return done(p, 60, 48, 42);
};

const trunk = (p, x, y, l, r) => {
  const o = [[x, y - r], [x + l, y - r], [x + l, y + r], [x, y + r]];
  p.fill(o, C.wood);
  p.fill([[x, y + r * 0.1], [x + l, y + r * 0.1], [x + l, y + r], [x, y + r]], C.woodShade, 0.85);
  line(p, [[x, y - r], [x + l, y - r]], 2);
  line(p, [[x, y + r], [x + l, y + r]], 2.4);
  oval(p, x + l, y, r * 0.6, r, C.woodShade, 1.8);
  oval(p, x, y, r * 0.6, r, C.paper, 1.8);
  oval(p, x, y, r * 0.28, r * 0.48, 'none', 1);
};
const log = (seed) => {
  const p = pen(seed);
  shade(p, 46, 26, 40, 5);
  trunk(p, 12, 18, 62, 8);
  for (let i = 0; i < 4; i++) p.ink([[24 + i * 12, 14 + p.j(2)], [32 + i * 12, 14 + p.j(2)]], 1.2, { alpha: 0.6 });
  if (seed % 2) line(p, [[50, 11], [55, 3]], 3.4, { press: 'down' });
  return done(p, 86, 32, 26);
};

const bone = (seed) => {
  const p = pen(seed);
  if (seed % 2) {
    const o = [[14, 12], [22, 6], [34, 6], [42, 12], [41, 22], [34, 25], [33, 32], [23, 32], [22, 25], [15, 22]];
    p.fill(o, C.snow);
    line(p, [...o, o[0]], 2.2);
    oval(p, 22, 17, 3.4, 3.8, INK, 0);
    oval(p, 34, 17, 3.4, 3.8, INK, 0);
    p.ink([[14, 11], [5, 7], [4, 1]], 3.4, { press: 'down' });
    p.ink([[42, 11], [51, 7], [52, 1]], 3.4, { press: 'down' });
  } else
    for (let i = 0; i < 5; i++) {
      p.ink([[10 + i * 9, 32], [8 + i * 9, 16], [14 + i * 9, 6]], 5, { press: 'down' });
      p.ink([[10 + i * 9, 31], [8 + i * 9, 16], [14 + i * 9, 7]], 2.6, { press: 'down', color: C.snow });
    }
  return done(p, 58, 36, 32);
};

const shell = (seed) => {
  const p = pen(seed);
  const a = ring(20, 18, 12, 10, 12);
  p.fill(a, seed % 2 ? '#e8c9a6' : C.snow);
  line(p, [...a, a[0]], 2.2);
  for (let k = 0; k < 5; k++) p.ink([[20, 28], [11 + k * 4.5, 11]], 1.3, { alpha: 0.7 });
  return done(p, 40, 34, 28);
};

// ---------------------------------------------------------------- about the house

const barrel = (seed) => {
  const p = pen(seed);
  const one = (x, y) => {
    shade(p, x + 5, y, 13, 4);
    const o = [[x - 9, y - 26], [x - 11.5, y - 13], [x - 9, y], [x + 9, y], [x + 11.5, y - 13], [x + 9, y - 26]];
    p.fill(o, C.wood);
    p.fill([[x + 2, y - 26], [x + 3, y], [x + 9, y], [x + 11.5, y - 13], [x + 9, y - 26]], C.woodShade, 0.85);
    for (const d of [-4, 2]) line(p, [[x + d, y - 25], [x + d * 1.2, y - 1]], 1, { alpha: 0.6 });
    line(p, [[x - 10.6, y - 19], [x + 10.6, y - 19]], 2.2);
    line(p, [[x - 10.6, y - 7], [x + 10.6, y - 7]], 2.2);
    line(p, [...o, o[0]], 2.2);
    oval(p, x, y - 26, 9, 3.4, C.straw, 1.9);
  };
  if (seed % 2) {
    one(38, 38);
    one(17, 43);
  } else one(26, 42);
  return done(p, 56, 48, 43);
};

const crate = (seed) => {
  const p = pen(seed);
  const one = (x, y, s) => {
    box(p, [[x, y - s], [x + 6, y - s - 7], [x + s + 6, y - s - 7], [x + s, y - s]], C.straw, 1.9);
    box(p, [[x + s, y], [x + s, y - s], [x + s + 6, y - s - 7], [x + s + 6, y - 6]], C.woodShade, 1.9);
    box(p, [[x, y], [x, y - s], [x + s, y - s], [x + s, y]], C.wood, 2.1);
    line(p, [[x, y - s * 0.66], [x + s, y - s * 0.66]], 1.1, { alpha: 0.7 });
    line(p, [[x, y - s * 0.33], [x + s, y - s * 0.33]], 1.1, { alpha: 0.7 });
  };
  shade(p, 34, 44, 24, 4);
  one(10, 44, 22);
  if (seed % 2) one(37, 46, 13);
  return done(p, 62, 50, 45);
};

const woodpile = (seed) => {
  const p = pen(seed);
  shade(p, 42, 40, 34, 5);
  for (let r = 0; r < 4; r++)
    for (let i = 0; i < 7 - r; i++) {
      const x = 12 + r * 4.6 + i * 9.2;
      const y = 36 - r * 8;
      oval(p, x + p.j(0.6), y + p.j(0.5), 4.8, 4.6, [C.paper, C.mid, C.light][(i + r) % 3], 1.8);
      oval(p, x, y, 1.8, 1.7, 'none', 0.8);
    }
  return done(p, 80, 46, 41);
};

const cart = (seed) => {
  const p = pen(seed);
  shade(p, 44, 45, 36, 5);
  line(p, [[56, 31], [88, 40]], 3.2);
  if (seed % 2) {
    const heap = [[14, 23], [22, 10], [36, 5], [50, 10], [60, 23]];
    p.fill(p.hand(heap, 0.4), C.straw);
    p.ink(heap, 2.2, { press: 'even' });
    for (let i = 0; i < 9; i++) p.ink([[20 + i * 4, 20 - (i % 3) * 3], [24 + i * 4, 15 - (i % 3) * 3]], 1.2, { alpha: 0.6 });
  }
  box(p, [[10, 22], [64, 22], [60, 35], [14, 35]], C.wood, 2.2);
  for (const x of [24, 37, 50]) line(p, [[x, 22], [x, 35]], 1.3);
  oval(p, 37, 36, 11, 11, 'none', 3.2);
  for (let k = 0; k < 4; k++) line(p, [[37 + Math.cos((k / 4) * Math.PI) * 10, 36 + Math.sin((k / 4) * Math.PI) * 10], [37 - Math.cos((k / 4) * Math.PI) * 10, 36 - Math.sin((k / 4) * Math.PI) * 10]], 1.6);
  return done(p, 92, 52, 47);
};

const stall = (seed) => {
  const p = pen(seed);
  const color = ['#b4523a', '#5f7f86', '#c79a3c'][Math.floor(seed / 101) % 3];
  shade(p, 44, 60, 38, 5);
  for (const x of [10, 70]) line(p, [[x, 60], [x, 22]], 3);
  box(p, [[8, 44], [72, 44], [72, 57], [8, 57]], C.wood, 2);
  for (let i = 0; i < 8; i++) oval(p, 14 + i * 7.4, 42 - (i % 2), 3.4, 3, ['#b4523a', '#d9a441', '#8b9a4a'][i % 3], 1.2);
  for (let i = 0; i < 6; i++) p.fill([[4 + i * 12, 26], [12 + i * 9.6, 8], [12 + (i + 1) * 9.6, 8], [4 + (i + 1) * 12, 26], [4 + (i + 0.5) * 12, 31]], i % 2 ? C.paper : color);
  line(p, [[4, 26], [12, 8], [70, 8], [76, 26]], 2.3, { straight: true });
  line(p, Array.from({ length: 13 }, (_, i) => [4 + i * 6, i % 2 ? 31 : 26]), 1.8);
  return done(p, 84, 66, 60);
};

const hay = (seed) => {
  const p = pen(seed);
  shade(p, 40, 52, 28, 6);
  const o = [[10, 50], [11, 34], [18, 18], [31, 6], [44, 17], [52, 33], [53, 50], [32, 54]];
  p.fill(p.hand([...o, o[0]], 0.4), C.straw);
  p.fill(p.hand([[33, 6], [44, 17], [52, 33], [53, 50], [34, 54], [38, 30], [33, 6]], 0.3), C.strawShade, 0.6);
  for (let i = 0; i < 16; i++) {
    const x = p.range(16, 46);
    const y = p.range(20, 48);
    p.ink([[x, y], [x + (x - 31) * 0.16, y + 7]], 1.4, { alpha: 0.55 });
  }
  line(p, [[31, 7], [31, 1]], 2.2);
  p.ink([...o, o[0]], 2.4, { press: 'even', shake: 0.5 });
  return done(p, 64, 58, 52);
};

const sheaf = (seed) => {
  const p = pen(seed);
  for (let i = 0; i < 9; i++) {
    const t = (i / 8 - 0.5) * 2;
    p.ink([[20 + t * 9, 44], [20 + t * 2.4, 25], [20 + t * 12, 6]], 4, { press: 'even', color: i % 2 ? C.straw : '#e2c077' });
    p.ink([[20 + t * 9, 44], [20 + t * 2.4, 25], [20 + t * 12, 6]], 1.1, { alpha: 0.6 });
  }
  line(p, [[14, 26], [20, 28], [27, 26]], 3, { color: C.woodShade });
  return done(p, 40, 48, 44);
};

const wheat = (seed) => {
  const p = pen(seed);
  for (let i = 0; i < 8; i++) {
    const x = 7 + i * 6.4 + p.j(1.4);
    const h = p.range(30, 38);
    const s = p.j(4);
    p.ink([[x, 46], [x + s * 0.4, 46 - h * 0.6], [x + s, 46 - h]], 2, { press: 'even', color: '#b58d3c' });
    for (let k = 0; k < 4; k++) for (const d of [-1, 1]) p.ink([[x + s, 46 - h + k * 3.4 + 2], [x + s + d * 3, 46 - h + k * 3.4 - 1.6]], 2.4, { press: 'down', color: k % 2 ? '#d7ac4e' : '#a97f34' });
  }
  return done(p, 60, 50, 46);
};

const cabbage = (seed) => {
  const p = pen(seed);
  shade(p, 23, 30, 15, 4);
  oval(p, 20, 21, 14, 11, '#7f9350', 2.1);
  oval(p, 20, 19, 8.6, 7, '#a7b56c', 1.5);
  for (let k = 0; k < 6; k++) p.ink([[20 + Math.cos(k * 1.05) * 4, 19 + Math.sin(k * 1.05) * 3], [20 + Math.cos(k * 1.05) * 12.5, 21 + Math.sin(k * 1.05) * 9.4]], 1.2, { alpha: 0.6 });
  return done(p, 42, 36, 30);
};

const vine = (seed) => {
  const p = pen(seed);
  line(p, [[30, 50], [30, 8]], 3.4, { color: C.woodShade });
  p.ink([[28, 49], [33, 34], [27, 22], [31, 12]], 4, { press: 'down' });
  for (let i = 0; i < 10; i++) oval(p, 30 + p.j(15), 18 + p.j(10), 5.2, 4.4, i % 2 ? '#7f8d46' : '#99a557', 1.4);
  for (const [x, y] of [[20, 29], [39, 28]]) for (let k = 0; k < 5; k++) oval(p, x + (k % 3) * 2.8 - 2.8, y + Math.floor(k / 3) * 3 + (k % 2), 2, 2, '#6e4660', 0.8);
  return done(p, 60, 54, 50);
};

const hive = (seed) => {
  const p = pen(seed);
  shade(p, 28, 46, 18, 4);
  for (const x of [13, 35]) line(p, [[x, 48], [x, 40]], 3);
  box(p, [[7, 38], [41, 38], [41, 42], [7, 42]], C.wood, 1.8);
  for (let i = 0; i < 5; i++) oval(p, 24, 34 - i * 6, 14.5 - i * i * 0.65, 4.8, i % 2 ? C.strawShade : C.straw, 1.7);
  oval(p, 24, 35, 3, 2.4, INK, 0);
  return done(p, 50, 52, 48);
};

const grave = (seed) => {
  const p = pen(seed);
  shade(p, 28, 45, 18, 4);
  if (seed % 2) {
    const o = [[12, 46], [12, 18], [16, 10], [24, 7], [32, 10], [36, 18], [36, 46]];
    p.fill(o, C.stone);
    p.fill([[28, 8], [32, 10], [36, 18], [36, 46], [28, 46]], C.stoneShade, 0.8);
    line(p, [...o, o[0]], 2.3);
    line(p, [[24, 17], [24, 29]], 2);
    line(p, [[19, 21], [29, 21]], 2);
  } else {
    box(p, [[20, 46], [20, 24], [11, 24], [11, 17], [20, 17], [20, 7], [27, 7], [27, 17], [36, 17], [36, 24], [27, 24], [27, 46]], C.stone, 2.2);
  }
  blades(p, 12, 48, 4, 9, '#6b7539', 6, 2.4);
  return done(p, 48, 52, 47);
};

const well = (seed) => {
  const p = pen(seed);
  shade(p, 38, 56, 26, 6);
  box(p, [[12, 40], [52, 40], [50, 56], [32, 60], [14, 56]], C.stone, 2.2);
  for (let i = 0; i < 6; i++) line(p, [[16 + i * 6, 46 + (i % 2) * 6], [21 + i * 6, 46 + (i % 2) * 6]], 1.2, { alpha: 0.7 });
  oval(p, 32, 40, 20, 6, C.stoneShade, 2.2);
  oval(p, 32, 41, 14, 3.8, '#3f4f4e', 1.4);
  for (const x of [14, 50]) line(p, [[x, 40], [x, 18]], 3);
  box(p, [[6, 20], [18, 6], [46, 6], [58, 20]], C.red, 2.2);
  line(p, [[32, 20], [32, 36]], 1.4);
  return done(p, 64, 64, 58);
};

// ---------------------------------------------------------------- beasts and a boat

const beast = (seed, kind) => {
  const p = pen(seed);
  const cow = kind === 'cow';
  const coat = cow ? ['#a8693c', '#e9dcc0', '#6b4a33'][Math.floor(seed / 101) % 3] : C.snow;
  shade(p, 34, 43, 24, 4);
  for (const x of cow ? [16, 22, 40, 46] : [20, 25, 38, 43]) line(p, [[x, 28], [x, 43]], cow ? 4 : 3.2);
  if (cow) {
    const o = [[12, 14], [46, 13], [51, 20], [48, 31], [15, 32], [11, 24]];
    p.fill(p.hand([...o, o[0]], 0.3), coat);
    line(p, [...o, o[0]], 2.3);
    if (coat !== '#e9dcc0') oval(p, 28, 21, 7, 5, '#e9dcc0', 0);
    else oval(p, 24, 20, 7, 5, '#7a5238', 0);
    line(p, [[12, 15], [7, 28]], 2);
    box(p, [[48, 14], [60, 11], [64, 19], [59, 23], [50, 21]], coat, 2.1);
    line(p, [[54, 11], [52, 5]], 2.2);
    line(p, [[59, 11], [62, 6]], 2.2);
  } else {
    for (const [x, y, r] of [[18, 22, 8], [27, 18, 9], [37, 18, 9], [44, 23, 8], [31, 26, 11]]) oval(p, x, y, r + 1.6, r + 1, INK, 0);
    for (const [x, y, r] of [[18, 22, 8], [27, 18, 9], [37, 18, 9], [44, 23, 8], [31, 26, 11]]) oval(p, x, y, r, r - 0.4, coat, 0);
    for (let i = 0; i < 7; i++) p.ink([[18 + i * 4, 22 + (i % 3) * 3], [21 + i * 4, 24 + (i % 3) * 3], [24 + i * 4, 22 + (i % 3) * 3]], 1.2, { alpha: 0.45 });
    oval(p, 54, 19, 5.4, 4.6, '#5b4536', 1.6);
  }
  return done(p, 70, 48, 43);
};

const boat = (seed) => {
  const p = pen(seed);
  const o = [[4, 16], [14, 30], [62, 31], [78, 13], [60, 20], [18, 20]];
  p.fill(o, C.wood);
  p.fill([[14, 30], [62, 31], [78, 13], [66, 22], [13, 25]], C.woodShade, 0.8);
  p.fill([[8, 17], [18, 21], [60, 21], [73, 15], [58, 16], [20, 16]], C.deep);
  line(p, [...o, o[0]], 2.4);
  for (const x of [26, 42]) line(p, [[x, 16], [x + 2, 21]], 3, { color: C.light });
  p.ink([[2, 35], [20, 33], [40, 36], [60, 33], [80, 35]], 1.8, { color: '#4d7471', alpha: 0.7 });
  return done(p, 84, 40, 31);
};

/** Role: [how many variants, its true height in metres, the drawing, whether it lies flat]. */
export const SMALL = {
  tuft: [4, 0.4, (s) => tuft(s)],
  'tuft-dry': [3, 0.45, (s) => tuft(s, true)],
  flower: [6, 0.45, flower],
  fern: [3, 0.7, fern],
  mushroom: [2, 0.25, mushroom],
  leaves: [3, 0.6, leaves, true],
  lily: [2, 0.8, lily, true],
  pebble: [4, 0.22, pebble],
  crack: [3, 1.2, crack, true],
  ripple: [3, 1.1, ripple, true],
  drift: [3, 1.1, drift, true],
  puddle: [2, 1, puddle, true],
  wave: [4, 1.2, wave, true],
  shell: [2, 0.15, shell],
  bone: [2, 0.4, bone],
  stump: [2, 0.55, stump],
  log: [2, 0.5, log],
  barrel: [2, 1.1, barrel],
  crate: [2, 1.1, crate],
  woodpile: [2, 1.3, woodpile],
  cart: [2, 1.7, cart],
  stall: [3, 2.6, stall],
  hay: [3, 3, hay],
  sheaf: [2, 1.2, sheaf],
  wheat: [3, 1, wheat],
  cabbage: [2, 0.4, cabbage],
  vine: [3, 1.6, vine],
  hive: [2, 1.1, hive],
  grave: [2, 1.1, grave],
  well: [1, 3, well],
  cow: [3, 1.5, (s) => beast(s, 'cow')],
  sheep: [2, 0.95, (s) => beast(s, 'sheep')],
  boat: [2, 1.3, boat],
};
