import { C, INK, pen } from './pen.mjs';

// Shores that stand up, and the things of worlds that are not like ours.

const lerp = (a, b, t) => a + (b - a) * t;

/** A length of cliff: a level top, a face of broken columns, rubble at its foot. */
export function crag(seed, tone = 'stone') {
  const p = pen(seed);
  const [W, H, base] = [150, 92, 84];
  const [light, mid, dark] = tone === 'basalt' ? ['#8d8378', '#665c54', '#453c37'] : ['#e6d8b5', C.stone, '#927f61'];
  const n = 7 + Math.floor(p.r() * 2);
  const left = 10;
  const right = 140;
  const tops = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    tops.push([lerp(left, right, t) + (i && i < n ? p.j(4) : 0), 20 + p.range(0, 14) + Math.pow(Math.abs(t - 0.5) * 2, 3) * 26]);
  }
  const feet = tops.map(([x], i) => [x + p.j(3), base - (i % 2 ? 0 : 4) + p.j(1.5)]);
  // the sod on its head
  const back = tops.map(([x, y]) => [x + 5, y - 9 - p.r() * 2]);
  p.fill([...tops, ...back.slice().reverse()], tone === 'basalt' ? '#7b7166' : '#b9b780');
  p.ink(back, 2, { press: 'even' });
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [tops[i], tops[i + 1], feet[i + 1], feet[i]];
    p.fill([a, b, c, d], i % 2 ? mid : light);
    p.fill([[lerp(a[0], b[0], 0.6), lerp(a[1], b[1], 0.6)], b, c, [lerp(d[0], c[0], 0.66), c[1]]], dark, i > n / 2 ? 0.7 : 0.45);
    for (let k = 0; k < 4; k++) {
      const t = p.range(0.12, 0.85);
      const y = lerp(a[1], d[1], t);
      const x = lerp(a[0], b[0], p.range(0.15, 0.6));
      p.ink([[x, y], [x + p.range(4, 9), y + p.j(1.5)]], 1.2, { alpha: 0.6 });
    }
    p.ink([a, [lerp(a[0], d[0], 0.5) + p.j(2), lerp(a[1], d[1], 0.5)], d], i ? 2 : 2.6, { press: 'down' });
  }
  p.ink([tops[n], feet[n]], 3, { press: 'down' });
  p.ink(tops, 2.6, { press: 'even', shake: 0.6 });
  for (let i = 0; i < 9; i++) {
    const x = p.range(16, 134);
    const r = p.range(2.6, 6);
    const y = base + p.range(-1, 3);
    const o = [[x - r, y], [x - r * 0.7, y - r * 0.9], [x + r * 0.2, y - r * 1.2], [x + r, y - r * 0.4], [x + r * 0.9, y]];
    p.fill(o, i % 2 ? light : mid);
    p.ink(o, 1.6, { press: 'even', straight: true });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

/** A pillar the sea has left standing. */
export function stack(seed) {
  const p = pen(seed);
  const [W, H, base] = [56, 92, 84];
  const L = [[13, base], [16, 62], [13, 44], [18, 22], [24, 12]];
  const R = [[45, base], [41, 64], [44, 46], [37, 24], [33, 11]].map(([x, y]) => [x + p.j(2), y]);
  p.fill([...L, ...R.slice().reverse()], C.stone);
  p.fill([[29, 12], [27, 40], [31, 62], [29, base], ...R.slice().reverse().reverse()].slice(0, 4).concat(R), '#927f61', 0.7);
  for (const y of [26, 38, 50, 61, 73]) p.ink([[17, y], [28, y + 2 + p.j(1)], [41, y - 1]], 1.4, { alpha: 0.65 });
  p.ink([[29, 13], [27, 40], [31, 62], [29, base]], 1.8, { press: 'down' });
  p.ink(L, 2.3, { press: 'even' });
  p.ink(R, 3, { press: 'even' });
  p.ink([L[4], R[4]], 2.3, { press: 'even' });
  for (const [x, s] of [[8, -1], [48, 1]]) p.ink([[x - 6, base + 2], [x, base], [x + 7, base + 3]], 1.4, { alpha: 0.6, color: s > 0 ? INK : '#5c7f7b' });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

/** A dune: one long back, its lee side in shade. */
export function dune(seed) {
  const p = pen(seed);
  const [W, H, base] = [150, 46, 40];
  const at = p.range(0.5, 0.64);
  const h = p.range(22, 30);
  const back = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    const v = t < at ? Math.pow(t / at, 1.5) : Math.pow(1 - (t - at) / (1 - at), 0.8);
    return [6 + 138 * t, base - h * v];
  });
  const k = Math.round(at * 12);
  p.fill(back, p.fade('#f0ddaa', base - h, base, 1, 0));
  p.fill([...back.slice(k), [back[k][0] + 10, base - 3], [back[k][0] + 16, base - h * 0.45]], p.fade('#b08d58', base - h, base, 0.75, 0.1));
  p.ink([back[k], [back[k][0] + 14, base - h * 0.5], [back[k][0] + 9, base - 3]], 1.7, { press: 'down' });
  for (let i = 0; i < 5; i++) {
    const x = p.range(20, 70);
    const y = base - p.range(3, 11);
    p.ink([[x, y], [x + 9, y - 2.5], [x + 18, y - 4]], 1.1, { alpha: 0.5 });
  }
  p.ink(back, 2.3);
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

/** Where a stone from the sky fell: a ring wall, its floor in shade on the lit side. It lies on the sheet. */
export function crater(seed, holds = 'dust') {
  const p = pen(seed);
  const [W, H] = [180, 130];
  const [cx, cy] = [90, 66];
  const ring = (rx, ry, shake) => Array.from({ length: 37 }, (_, i) => {
    const a = (i / 36) * Math.PI * 2;
    const k = i === 36 ? 1 : 1 + p.j(shake);
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  const close = (r) => ((r[36] = r[0]), r);
  const out = close(ring(76, 52, 0.035));
  const rim = close(ring(58, 38, 0.03));
  const floor = close(ring(38, 22, 0.04));
  p.fill(out, C.light, 0.55);
  // (the light falls from the upper left: the wall on that side is dark within and bright without)
  p.fill(rim, '#8d7350', 0.85);
  p.fill([...rim.slice(0, 16), ...floor.slice(0, 16).reverse()], C.paper, 0.9);
  p.fill(floor, holds === 'water' ? '#8fb3ab' : holds === 'lava' ? '#b8482a' : '#a88c63', holds === 'dust' ? 0.95 : 1);
  if (holds !== 'dust') {
    // (what fills it, with its ripples)
    const pool = close(ring(43, 25, 0.05));
    p.fill(pool, holds === 'water' ? '#8fb3ab' : '#c9582f');
    for (const [x, y, l] of [[-16, -7, 20], [4, 1, 24], [-10, 10, 18]]) p.ink([[cx + x, cy + y], [cx + x + l * 0.5, cy + y - 2.5], [cx + x + l, cy + y]], 1.5, { color: holds === 'water' ? '#4f7772' : '#f3b04f', alpha: 0.85 });
    p.ink(pool, 1.8, { press: 'even' });
  }
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + p.j(0.05);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const shade = c + s < 0.1;
    p.ink([[cx + c * 56, cy + s * 36.5], [cx + c * p.range(40, 46), cy + s * p.range(24, 28)]], shade ? 2 : 1, { press: 'down', alpha: shade ? 0.85 : 0.55 });
    if (i % 2) p.ink([[cx + c * 61, cy + s * 41], [cx + c * p.range(70, 82), cy + s * p.range(47, 55)]], shade ? 1 : 1.8, { press: 'down', alpha: 0.75 });
  }
  if (holds === 'dust' && p.r() < 0.6) {
    const o = [[cx - 9, cy + 5], [cx - 4, cy - 5], [cx + 1, cy - 9], [cx + 6, cy - 3], [cx + 11, cy + 5]];
    p.fill(o, C.light);
    p.fill([o[2], o[3], o[4], [cx + 2, cy + 5]], C.shade, 0.85);
    p.ink(o, 1.8);
  }
  p.ink(rim, 3, { press: 'even' });
  p.ink(floor, 1.4, { press: 'even', alpha: 0.6 });
  return { svg: p.svg(W, H), w: W, h: H, foot: 0.5 };
}

/** Crystals grown out of the ground. */
export function crystal(seed, tone = 'blue') {
  const p = pen(seed);
  const [W, H, base] = [84, 104, 97];
  const [light, mid, dark] = tone === 'rose' ? ['#f4d3dc', '#cf93ab', '#8f5878'] : ['#dcefee', '#8fb9c0', '#4d7784'];
  const one = (x, w, h, lean) => {
    const t = [x + lean * h, base - h];
    const [l, r] = [x - w / 2, x + w / 2];
    const sh = h * 0.8;
    const a = [l + lean * sh, base - sh];
    const c = [r + lean * sh, base - sh * 0.94];
    const m = [x + w * 0.12 + lean * sh, base - sh * 0.86];
    p.fill([[l, base], a, t, c, [r, base]], mid);
    p.fill([[l, base], a, t, m, [x + w * 0.1, base]], light, 0.95);
    p.fill([[x + w * 0.1, base], m, c, [r, base]], dark, 0.75);
    p.ink([a, m, c], 1.3, { press: 'even', straight: true });
    p.ink([t, m, [x + w * 0.1, base]], 1.4, { press: 'even', straight: true });
    p.ink([[l, base], a, t, c, [r, base]], 2.3, { press: 'even', straight: true });
  };
  one(58, 13, p.range(52, 66), 0.16);
  one(24, 12, p.range(40, 54), -0.2);
  one(41, 19, p.range(76, 88), p.j(0.04));
  one(66, 10, p.range(22, 32), 0.3);
  one(33, 10, p.range(20, 30), -0.1);
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

/** A mushroom as tall as a tree. */
export function toadstool(seed) {
  const p = pen(seed);
  const [W, H, base] = [104, 116, 109];
  const tone = [['#b65a43', '#7d3429', '#d98a6c'], ['#8d7aa6', '#5c4b77', '#b8a7cc'], ['#c99a4b', '#8f6527', '#e6c585']][Math.floor(p.r() * 3)];
  const one = (x, y, r, h) => {
    const b = y + h;
    p.fill([[x - r * 0.2, b], [x - r * 0.13, y + 4], [x + r * 0.13, y + 4], [x + r * 0.24, b]], '#efe3c4');
    p.fill([[x + r * 0.04, b], [x + r * 0.02, y + 4], [x + r * 0.13, y + 4], [x + r * 0.24, b]], '#b9a27c', 0.9);
    p.ink([[x - r * 0.13, y + 4], [x - r * 0.2, b]], 1.8, { press: 'even' });
    p.ink([[x + r * 0.13, y + 4], [x + r * 0.24, b]], 2.5, { press: 'even' });
    const cap = Array.from({ length: 13 }, (_, i) => {
      const a = Math.PI + (i / 12) * Math.PI;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r * 0.82];
    });
    const under = [[x + r, y], [x + r * 0.5, y + r * 0.2], [x, y + r * 0.25], [x - r * 0.5, y + r * 0.2], [x - r, y]];
    p.fill([...cap, ...under.slice(1)], tone[0]);
    p.fill([[x - r, y], [x - r * 0.5, y - r * 0.02], [x, y + r * 0.02], [x + r * 0.5, y - r * 0.02], ...under], '#e2cfa6');
    p.fill([cap[7], cap[8], cap[9], cap[10], cap[11], cap[12], [x + r * 0.45, y - r * 0.03]], tone[1], 0.75);
    p.fill([cap[2], cap[3], cap[4], cap[5], [x - r * 0.3, y - r * 0.45]], tone[2], 0.8);
    for (const [u, v, s] of [[-0.45, -0.35, 0.12], [0.02, -0.56, 0.14], [0.4, -0.3, 0.11], [-0.12, -0.2, 0.09]]) p.raw(`<ellipse cx="${(x + u * r).toFixed(1)}" cy="${(y + v * r).toFixed(1)}" rx="${(s * r).toFixed(1)}" ry="${(s * r * 0.7).toFixed(1)}" fill="#f5e8cb" stroke="${INK}" stroke-width=".9"/>`);
    for (let i = -4; i <= 4; i++) p.ink([[x + (i / 5) * r * 0.9, y + r * 0.01], [x + (i / 5) * r * 0.35, y + r * 0.19]], 0.9, { alpha: 0.6 });
    p.ink(cap, 2.6, { press: 'even', shake: 0.2 });
    p.ink(under, 1.9, { press: 'even', shake: 0.2 });
  };
  if (p.r() < 0.75) one(p.r() < 0.5 ? 22 : 82, 76, 15, base - 78);
  one(52 + p.j(4), 50, p.range(34, 40), base - 50);
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

/** Steam out of a hole in the ground. */
export function geyser(seed) {
  const p = pen(seed);
  const [W, H, base] = [64, 112, 104];
  p.raw(`<ellipse cx="32" cy="${base - 3}" rx="22" ry="6" fill="#c9b48c" stroke="${INK}" stroke-width="1.8"/><ellipse cx="32" cy="${base - 4}" rx="9" ry="2.6" fill="#6f8f8c"/>`);
  const puffs = [[32, 84, 7], [30, 68, 9], [35, 52, 11], [28, 37, 13], [38, 26, 13], [25, 20, 10]].map(([x, y, r]) => [x + p.j(3), y, r]);
  const draw = (g, c, a) => puffs.map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y}" r="${r + g}" fill="${c}" fill-opacity="${a}"/>`).join('');
  p.raw(draw(1.3, '#7e8a86', 0.9) + draw(-0.3, '#f4efe0', 1));
  for (const [x, y, r] of puffs) p.ink([[x + r * 0.1, y + r * 0.7], [x + r * 0.6, y + r * 0.35], [x + r * 0.7, y - r * 0.2]], 1.3, { alpha: 0.5, color: '#7e8a86' });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}
