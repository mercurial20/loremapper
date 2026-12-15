import { C, INK, pen } from './pen.mjs';

// Trees of other lands, each told from the rest by its outline alone: a pine's flat crowns on a
// bare stem, a birch's white one, a cypress's flame, an acacia's table, a jungle giant's tower.

const lerp = (a, b, t) => a + (b - a) * t;
const n1 = (v) => v.toFixed(1);

/** A crown of round clumps: the pen about all of them, one wash over, light from the upper left, shade under. */
function crown(p, lobes, [color, shade, light], { strokes = 10, dots = true } = {}) {
  const ring = (g, c) => lobes.map(([x, y, rx, ry]) => `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(rx + g)}" ry="${n1((ry ?? rx) + g)}" fill="${c}"/>`).join('');
  p.raw(ring(1.6, INK) + ring(-0.4, color));
  for (const [x, y, rx, r2] of lobes) {
    const ry = r2 ?? rx;
    p.raw(`<ellipse cx="${n1(x + rx * 0.22)}" cy="${n1(y + ry * 0.42)}" rx="${n1(rx * 0.72)}" ry="${n1(ry * 0.5)}" fill="${shade}" fill-opacity=".72"/>`);
    p.raw(`<ellipse cx="${n1(x - rx * 0.28)}" cy="${n1(y - ry * 0.36)}" rx="${n1(rx * 0.5)}" ry="${n1(ry * 0.4)}" fill="${light}" fill-opacity=".8"/>`);
    const s = [];
    for (let k = 0; k <= 5; k++) {
      const t = 0.15 + (k / 5) * 1.8;
      s.push([x + Math.cos(t) * rx * 0.78, y + Math.sin(t) * ry * 0.74]);
    }
    p.ink(s, 1.5, { alpha: 0.65 });
  }
  if (dots)
    for (let i = 0; i < strokes; i++) {
      const [x, y, rx, r2] = lobes[Math.floor(p.r() * lobes.length)];
      const [a, b] = [x + p.j(rx * 0.6), y + p.j((r2 ?? rx) * 0.55)];
      p.ink([[a - 2.6, b], [a, b + 2], [a + 2.6, b - 0.3]], 1.2, { alpha: 0.6 });
    }
}

/** A stem of a colour, with the pen on both its sides and shade on the right. */
function stem(p, pts, w0, w1, color, shade, pen = 1.8) {
  const n = pts.length - 1;
  const L = [];
  const R = [];
  pts.forEach(([x, y], i) => {
    const w = lerp(w0, w1, i / n) / 2;
    L.push([x - w, y]);
    R.push([x + w, y]);
  });
  p.fill([...L, ...R.slice().reverse()], color);
  p.fill([...pts.map(([x, y], i) => [x + lerp(w0, w1, i / n) * 0.1, y]), ...R.slice().reverse()], shade, 0.85);
  p.ink(L, pen, { press: 'even', shake: 0.2 });
  p.ink(R, pen * 1.35, { press: 'even', shake: 0.2 });
}

export function pine(seed) {
  const p = pen(seed);
  const [W, H, base] = [92, 138, 131];
  const cx = 45 + p.j(3);
  const lean = p.j(5);
  const top = [cx + lean, 34];
  const sway = p.j(3);
  const way = (t) => [lerp(cx, top[0], t) + Math.sin(t * 3) * sway, lerp(base, top[1], t)];
  stem(p, [0, 0.25, 0.5, 0.75, 1].map(way), 8, 3.6, '#b57a4c', '#85512f');
  // (bare boughs, then the flat crowns they bear)
  const tiers = [[0.6, p.r() < 0.5 ? -1 : 1, 22], [0.72, 1, 20], [0.8, -1, 24]];
  const crowns = [];
  for (const [t, s, l] of tiers) {
    const a = way(t);
    const e = [a[0] + s * l * p.range(0.85, 1.1), a[1] - p.range(4, 9)];
    p.ink([a, [lerp(a[0], e[0], 0.55), a[1] - 1], e], 3, { press: 'down' });
    crowns.push([e[0], e[1] - 4, p.range(13, 17), p.range(6.5, 8.5)]);
  }
  crowns.push([top[0] - 10, top[1] - 1, 15, 8], [top[0] + 9, top[1] - 3, 15, 8.5], [top[0] + p.j(3), top[1] - 12, 17, 10]);
  crown(p, crowns, ['#7f8c57', '#4f5f3b', '#a3ab70'], { strokes: 16 });
  for (let i = 0; i < 5; i++) {
    const q = way(0.08 + i * 0.1);
    p.ink([[q[0] - 2, q[1]], [q[0] + 1.5, q[1] - 2]], 1, { alpha: 0.6 });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function birch(seed, tone = 'green') {
  const p = pen(seed);
  const [W, H, base] = [78, 128, 121];
  const cx = 39 + p.j(2);
  const lean = p.j(4);
  const way = (t) => [cx + lean * t * t, lerp(base, 26, t)];
  const tones = tone === 'gold' ? ['#dcae4c', '#a9772c', '#f0cf80'] : ['#b0b865', '#7f8a43', '#ccd08a'];
  const back = [];
  for (let i = 0; i < 6; i++) {
    const t = 0.42 + i * 0.1;
    const q = way(t);
    back.push([q[0] + (i % 2 ? 1 : -1) * lerp(15, 5, i / 5) + p.j(2), q[1] + p.j(2), lerp(11.5, 8, i / 5), lerp(14, 11, i / 5)]);
  }
  back.push([...way(0.98), 8, 12]);
  crown(p, back, tones, { strokes: 14 });
  stem(p, [0, 0.3, 0.55, 0.8].map(way), 6.6, 2.4, '#f6efdc', '#cfc3a5', 1.5);
  for (let i = 0; i < 9; i++) {
    const q = way(0.04 + i * 0.075);
    const s = i % 2 ? 1 : -1;
    p.ink([[q[0] + s * 2.8, q[1]], [q[0] + s * 0.2, q[1] + 0.6]], 1.9, { press: 'down' });
  }
  // (its thin boughs hang)
  for (let i = 0; i < 9; i++) {
    const [x, y, rx, ry] = back[i % back.length];
    const a = [x + p.j(rx), y + ry * 0.5];
    p.ink([a, [a[0] + p.j(1.5), a[1] + 6], [a[0] + p.j(2), a[1] + p.range(10, 15)]], 1.5, { press: 'down', color: tones[1] });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function cypress(seed) {
  const p = pen(seed);
  const [W, H, base] = [44, 132, 126];
  const cx = 22;
  p.fill([[cx - 2.4, base], [cx - 2, base - 14], [cx + 2, base - 14], [cx + 2.8, base]], C.wood);
  p.ink([[cx - 2.4, base - 12], [cx - 2.8, base]], 1.5);
  p.ink([[cx + 2.2, base - 12], [cx + 3, base]], 2);
  const wide = p.range(10.5, 13.5);
  const side = (s) => Array.from({ length: 11 }, (_, i) => {
    const t = i / 10;
    return [cx + s * wide * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.75) * (i ? 1 : 0) + (i % 2 ? s * 1.1 : 0) + p.j(0.5), lerp(7, base - 8, t)];
  });
  const [L, R] = [side(-1), side(1)];
  p.fill([...L, ...R.slice().reverse()], '#6b7a4a');
  p.fill([[cx + 1, 8], [cx + 1, base * 0.5], [cx - 1, base - 9], ...R.slice(1).reverse()], '#46553a', 0.85);
  p.fill(L.slice(2, 8).concat([[cx - wide * 0.25, 80], [cx - wide * 0.2, 40]]), '#8b9863', 0.6);
  for (let i = 0; i < 18; i++) {
    const t = p.range(0.12, 0.92);
    const x = cx + p.j(wide * 0.7);
    const y = lerp(10, base - 10, t);
    p.ink([[x, y + 6], [x + p.j(1), y]], x > cx ? 1.5 : 1.1, { press: 'down', alpha: 0.7 });
  }
  p.ink(L, 2, { shake: 0.2, press: 'even' });
  p.ink(R, 2.7, { shake: 0.2, press: 'even' });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function olive(seed) {
  const p = pen(seed);
  const [W, H, base] = [92, 78, 72];
  const cx = 45;
  stem(p, [[cx - 2, base], [cx + p.j(4), base - 14], [cx + 2, base - 28]], 11, 6, '#a98e68', '#775c3e');
  p.ink([[cx, base - 24], [cx - 15, base - 38]], 4, { press: 'down' });
  p.ink([[cx + 2, base - 24], [cx + 17, base - 36]], 4, { press: 'down' });
  crown(p, [[26, 33, 16, 12], [66, 32, 16, 12], [46, 23, 19, 14], [45, 38, 17, 10]].map(([x, y, a, b]) => [x + p.j(2), y + p.j(2), a, b]), ['#a3a77e', '#737a55', '#c4c69f'], { strokes: 20 });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function acacia(seed) {
  const p = pen(seed);
  const [W, H, base] = [138, 98, 91];
  const cx = 68 + p.j(5);
  const fork = [cx + p.j(4), base - 34];
  stem(p, [[cx, base], [cx + p.j(3), base - 18], fork], 8, 5.5, '#94714c', '#654730');
  for (const x of [26, 48, 76, 110]) p.ink([fork, [lerp(fork[0], x, 0.5), lerp(fork[1], 36, 0.62)], [x, 34]], 3.6, { press: 'down' });
  // (a table of leaves, flat below)
  const lobes = [[24, 29, 18, 8], [46, 24, 21, 10], [70, 20, 23, 11], [94, 24, 21, 10], [115, 29, 17, 8]].map(([x, y, a, b]) => [x + p.j(2), y + p.j(1.5), a, b]);
  crown(p, lobes, ['#9ea158', '#6c7139', '#bdbd7a'], { strokes: 22 });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function jungle(seed) {
  const p = pen(seed);
  const [W, H, base] = [126, 156, 148];
  const cx = 62 + p.j(3);
  // (roots like boards, a tall grey stem, one broad crown above the rest)
  p.fill([[cx - 17, base], [cx - 6, base - 24], [cx - 4.5, 60], [cx + 4.5, 60], [cx + 6, base - 24], [cx + 18, base], [cx + 6, base - 5], [cx - 4, base - 4]], '#a5906c');
  p.fill([[cx + 1, base - 4], [cx + 1, 60], [cx + 4.5, 60], [cx + 6, base - 24], [cx + 18, base], [cx + 6, base - 5]], '#6f5a3e', 0.9);
  p.ink([[cx - 4.5, 62], [cx - 6, base - 24], [cx - 17, base]], 2, { press: 'even' });
  p.ink([[cx + 4.5, 62], [cx + 6, base - 24], [cx + 18, base]], 2.8, { press: 'even' });
  p.ink([[cx - 1, base - 34], [cx - 3, base - 4]], 1.6, { press: 'down' });
  const dark = ['#5f7a45', '#39522f', '#86a05c'];
  crown(p, [[cx - 33, 62, 15, 10], [cx + 34, 58, 16, 11], [cx - 10, 74, 13, 8]].map(([x, y, a, b]) => [x + p.j(3), y + p.j(3), a, b]), ['#55703f', '#33482a', '#7a9455'], { strokes: 8 });
  crown(p, [[cx - 36, 42, 19, 14], [cx + 36, 40, 20, 14], [cx - 18, 28, 22, 17], [cx + 18, 26, 23, 17], [cx, 40, 25, 15]].map(([x, y, a, b]) => [x + p.j(3), y + p.j(2), a, b]), dark, { strokes: 22 });
  // (lianas)
  for (let i = 0; i < 5; i++) {
    const x = cx - 40 + i * 19 + p.j(4);
    const l = p.range(22, 46);
    p.ink([[x, 52], [x + p.j(3), 52 + l * 0.6], [x + p.j(4), 52 + l]], 1.7, { press: 'down', color: '#42562f' });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function mangrove(seed) {
  const p = pen(seed);
  const [W, H, base] = [100, 88, 82];
  const cx = 50;
  for (const [x, w] of [[16, 3], [29, 3.4], [40, 3.6], [60, 3.6], [72, 3.4], [86, 3]]) p.ink([[cx + (x - cx) * 0.12, 46], [cx + (x - cx) * 0.62, 54], [x + p.j(2), base + p.j(1.5)]], w, { press: 'even', color: '#5f4530' });
  stem(p, [[cx, 56], [cx + p.j(3), 38]], 7, 5, '#8c6c4b', '#5f4530');
  crown(p, [[24, 33, 17, 12], [76, 33, 17, 12], [39, 21, 19, 14], [62, 20, 19, 14], [50, 33, 19, 11]].map(([x, y, a, b]) => [x + p.j(2), y + p.j(2), a, b]), ['#75894f', '#4b5f37', '#9aab6a'], { strokes: 18 });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function willow(seed) {
  const p = pen(seed);
  const [W, H, base] = [112, 106, 99];
  const cx = 55;
  stem(p, [[cx, base], [cx - 2 + p.j(3), base - 24], [cx + p.j(3), 44]], 12, 7, '#8f7450', '#614a31');
  const tones = ['#a3aa62', '#727c40', '#c2c688'];
  crown(p, [[32, 34, 19, 15], [78, 34, 19, 15], [55, 24, 25, 17]].map(([x, y, a, b]) => [x + p.j(2), y, a, b]), tones, { dots: false });
  for (let i = 0; i < 30; i++) {
    const t = i / 29;
    const x = lerp(13, 98, t) + p.j(1.5);
    const y = 34 - Math.sin(Math.PI * t) * 12 + p.j(3);
    const l = p.range(34, 52) * (0.75 + 0.25 * Math.abs(t - 0.5) * 2);
    const out = (t - 0.5) * 9;
    const strand = [[x, y], [x + out * 0.7, y + l * 0.5], [x + out + p.j(1.5), y + l]];
    p.ink(strand, 5, { press: 'down', color: INK, alpha: 0.75 });
    p.ink(strand, 3.4, { press: 'down', color: i % 3 ? tones[0] : tones[t > 0.5 ? 1 : 2] });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function blossom(seed) {
  const p = pen(seed);
  const [W, H, base] = [110, 102, 95];
  const cx = 54;
  stem(p, [[cx, base], [cx + p.j(5), base - 20], [cx - 1, base - 36]], 9, 5.5, '#7d5a48', '#543a30');
  for (const x of [26, 44, 70, 88]) p.ink([[cx - 1, base - 32], [lerp(cx, x, 0.5), 50], [x, 38]], 3.2, { press: 'down' });
  crown(p, [[24, 40, 16, 13], [86, 40, 16, 13], [40, 25, 19, 15], [68, 24, 20, 15], [54, 40, 19, 12]].map(([x, y, a, b]) => [x + p.j(2), y + p.j(2), a, b]), ['#e3a9a5', '#b97478', '#f7d4cd'], { strokes: 18 });
  for (let i = 0; i < 22; i++) p.raw(`<circle cx="${n1(p.range(14, 96))}" cy="${n1(p.range(16, 52))}" r="1.5" fill="#fff0ea"/>`);
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function baobab(seed) {
  const p = pen(seed);
  const [W, H, base] = [128, 124, 116];
  const cx = 64;
  const L = [[cx - 24, base], [cx - 19, base - 22], [cx - 18, 66], [cx - 11, 46]];
  const R = [[cx + 25, base], [cx + 19, base - 22], [cx + 18, 66], [cx + 11, 46]];
  p.fill([...L, ...R.slice().reverse()], '#b69a74');
  p.fill([[cx + 4, base], [cx + 3, 80], [cx + 4, 48], ...R.slice().reverse()], '#806545', 0.85);
  p.ink(L, 2.4, { press: 'even' });
  p.ink(R, 3.2, { press: 'even' });
  for (const x of [-9, -2, 8]) p.ink([[cx + x, 60], [cx + x + p.j(2), base - 10]], 1.4, { alpha: 0.6 });
  for (const [x, y] of [[20, 24], [42, 14], [66, 10], [90, 15], [110, 26]]) {
    const a = [cx + (x - cx) * 0.22, 50];
    p.ink([a, [lerp(a[0], x, 0.6), lerp(a[1], y, 0.45)], [x, y + 4]], 5.2, { press: 'down' });
    crown(p, [[x + p.j(2), y, p.range(11, 14), 7.5]], ['#97a05c', '#697340', '#b9bf80'], { strokes: 4 });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function charred(seed) {
  const p = pen(seed);
  const [W, H, base] = [64, 110, 103];
  const cx = 31;
  const top = [cx + p.j(5), 18];
  p.ink([[cx, base], [cx + p.j(3), 66], top], 9, { press: 'down', color: '#2c211b' });
  p.ink([[cx - 2, base - 4], [cx - 1, 70]], 1.6, { color: '#c5562e', alpha: 0.85 });
  for (const [t, s, l] of [[0.35, -1, 18], [0.5, 1, 20], [0.68, -1, 13], [0.78, 1, 10]]) {
    const a = [lerp(cx, top[0], t), lerp(base, top[1], t)];
    p.ink([a, [a[0] + s * l * 0.6, a[1] - l * 0.35], [a[0] + s * l, a[1] - l * 0.95]], 3.4 - t * 2, { press: 'down', color: '#2c211b' });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}
