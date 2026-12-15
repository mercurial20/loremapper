import { C, INK, pen } from './pen.mjs';

const lerp = (a, b, t) => a + (b - a) * t;

/** One peak drawn into a pen: its outline broken by ledges, a spine wandering down its face, shade and hatching to the right of it. */
function peak(p, { x, base, w, h, lean = 0, snow = 0, shade = 1, spurs = 2 }) {
  const top = [x + lean * w, base - h];
  const side = (sx, n) => {
    const foot = [x + sx * (w / 2), base];
    const pts = [top];
    let wander = 0;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      wander = wander * 0.5 + p.j(w * 0.026);
      // (steep by the summit, spreading towards the foot; a ledge every other step)
      const out = Math.pow(t, 0.86);
      const ledge = i % 2 ? w * 0.018 : -w * 0.012;
      pts.push([lerp(top[0], foot[0], out) + sx * (wander + ledge), lerp(top[1], foot[1], Math.pow(t, 1.06)) + p.j(h * 0.012)]);
    }
    pts.push(foot);
    return pts;
  };
  const left = side(-1, 9);
  const right = side(1, 10);
  const spine = [top];
  const end = [x + lean * w * 0.4 + p.range(0.02, 0.13) * w, base - h * 0.05];
  for (let i = 1; i <= 7; i++) {
    const t = i / 7;
    spine.push([lerp(top[0], end[0], t) + (i % 2 ? 1 : -1) * w * 0.035 * (0.4 + t) + p.j(w * 0.012), lerp(top[1], end[1], t)]);
  }
  const foot = base - h * 0.22;
  p.fill([...left.slice().reverse(), ...right.slice(1)], p.fade(C.paper, foot, base, 1, 0));
  p.fill([...left.slice().reverse(), ...right.slice(1)], p.fade(C.light, base - h, base, 0.75, 0));
  const dark = [...spine, ...right.slice().reverse()];
  p.fill(dark, p.fade(C.shade, base - h * 0.5, base, 0.62 * shade, 0));
  // the spurs: lesser ridges off the lit side, each with its own shade
  for (let i = 0; i < spurs; i++) {
    const at = left[2 + i * 2 + (p.r() < 0.5 ? 0 : 1)];
    if (!at) continue;
    const len = h * p.range(0.22, 0.36);
    const e = [at[0] + w * p.range(0.07, 0.13), Math.min(base - h * 0.06, at[1] + len)];
    const m = [lerp(at[0], e[0], 0.5) + w * 0.03, lerp(at[1], e[1], 0.45)];
    p.fill([at, m, e, [e[0] + w * 0.07, e[1] - len * 0.1], [m[0] + w * 0.075, m[1] - len * 0.14]], C.shade, 0.3 * shade);
    p.ink([at, m, e], w * 0.0115, { press: 'down' });
    for (let k = 1; k < 4; k++) p.ink([[lerp(m[0], e[0], k / 4), lerp(m[1], e[1], k / 4)], [lerp(m[0], e[0], k / 4) + w * 0.05, lerp(m[1], e[1], k / 4) + h * 0.045]], w * 0.006, { press: 'down', alpha: 0.75 });
  }
  if (snow > 0) {
    // the cap: down to a ragged line, lower in the gullies
    const cut = (pts) => pts.filter((q) => q[1] < base - h * (1 - snow));
    const l = cut(left);
    const r = cut(right);
    const a = l[l.length - 1];
    const b = r[r.length - 1];
    const ragged = [];
    for (let i = 1; i < 8; i++) ragged.push([lerp(a[0], b[0], i / 8), lerp(a[1], b[1], i / 8) + (i % 2 ? h * p.range(0.05, 0.12) : -h * p.range(0.0, 0.05))]);
    p.fill([...l.slice().reverse(), ...r.slice(1), ...ragged.reverse()], C.snow);
    const s = cut(spine);
    const last = s[s.length - 1];
    p.fill([...s, [last[0] + w * 0.03, last[1] + h * 0.06], ...r.slice().reverse()], C.snowShade, 0.62);
    for (let i = 0; i < ragged.length - 1; i += 1) p.ink([ragged[i], ragged[i + 1]], w * 0.0055, { alpha: 0.5 });
  }
  // hatching down the shaded face, following its fall
  const n = Math.round(h / 8.5);
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1);
    const k = t * (spine.length - 1);
    const a = spine[Math.floor(k)];
    const b = spine[Math.min(spine.length - 1, Math.floor(k) + 1)];
    const s = [lerp(a[0], b[0], k % 1), lerp(a[1], b[1], k % 1)];
    if (snow > 0 && s[1] < base - h * (1 - snow * 0.75) && p.r() < 0.6) continue;
    const edge = lerp(top[0], x + w / 2, Math.pow(t, 0.86)) - s[0];
    const len = edge * p.range(0.42, 0.86);
    const drop = len * p.range(0.72, 0.95);
    if (s[1] + drop > base + 1) continue;
    p.ink([[s[0] + p.j(1), s[1]], [s[0] + len * 0.5, s[1] + drop * 0.42], [s[0] + len, s[1] + drop]], w * 0.0082, { press: 'down', alpha: 0.88 });
    if (edge > w * 0.2 && p.r() < 0.55) {
      const q = [s[0] + edge * p.range(0.5, 0.7), s[1] + edge * p.range(0.12, 0.3)];
      const l2 = edge * 0.24;
      if (q[1] + l2 < base) p.ink([q, [q[0] + l2, q[1] + l2 * 0.95]], w * 0.0065, { press: 'down', alpha: 0.75 });
    }
  }
  // a few strokes on the lit face, under the outline
  for (let i = 2; i < left.length - 1; i += 2) {
    const q = left[i];
    const l2 = h * p.range(0.05, 0.1);
    p.ink([[q[0] + w * 0.02, q[1] + 2], [q[0] + w * 0.012 + l2 * 0.2, q[1] + l2]], w * 0.0055, { press: 'down', alpha: 0.6 });
  }
  p.ink(spine, w * 0.0125, { press: 'down', shake: 0.7 });
  p.ink(left, w * 0.0135, { press: 'down', shake: 0.6 });
  p.ink(right, w * 0.0175, { press: 'down', shake: 0.6 });
}

export function mountain(seed, kind) {
  const p = pen(seed);
  const W = 260;
  const H = 190;
  const base = 180;
  const snow = kind === 'snow' ? p.range(0.3, 0.42) : 0;
  const t = p.r();
  if (t < 0.35) {
    peak(p, { x: 78, base: base - 5, w: 132, h: p.range(84, 108), lean: p.j(0.08), snow: snow * 0.8, spurs: 1 });
    peak(p, { x: 150, base, w: 206, h: p.range(148, 166), lean: p.j(0.07), snow, spurs: 2 });
  } else if (t < 0.7) {
    peak(p, { x: 190, base: base - 6, w: 128, h: p.range(88, 116), lean: p.j(0.08), snow: snow * 0.8, spurs: 1 });
    peak(p, { x: 112, base, w: 200, h: p.range(146, 168), lean: p.j(0.07), snow, spurs: 2 });
  } else {
    peak(p, { x: 66, base: base - 7, w: 112, h: p.range(72, 92), lean: p.j(0.06), snow: snow * 0.6, spurs: 1 });
    peak(p, { x: 202, base: base - 6, w: 106, h: p.range(66, 92), lean: p.j(0.06), snow: snow * 0.6, spurs: 1 });
    peak(p, { x: 132, base, w: 196, h: p.range(152, 170), lean: p.j(0.05), snow, spurs: 3 });
  }
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function volcano(seed) {
  const p = pen(seed);
  const base = 180;
  for (let i = 0; i < 9; i++) {
    const y = 46 - i * 3.6;
    const s = 6 + i * 1.15;
    p.raw(`<circle cx="${(130 + i * 4.2 + p.j(6)).toFixed(1)}" cy="${y.toFixed(1)}" r="${s.toFixed(1)}" fill="#cdbb97" fill-opacity=".5" stroke="${INK}" stroke-opacity=".35" stroke-width="1"/>`);
  }
  const left = [[112, 52], [96, 82], [72, 120], [38, 156], [10, base]];
  const right = [[150, 52], [166, 84], [190, 122], [222, 156], [250, base]];
  p.fill([...left.slice().reverse(), [122, 60], [140, 58], ...right], p.fade(C.paper, 130, base));
  p.fill([[140, 58], [138, 100], [150, 150], [160, base], ...right.slice().reverse()], p.fade(C.shade, 110, base, 0.62, 0));
  p.fill([[112, 52], [122, 60], [140, 58], [150, 52], [131, 46]], '#b2452c');
  p.ink([[126, 60], [122, 82], [130, 100], [124, 122]], 5, { press: 'down', color: '#c2532f' });
  p.ink([[140, 60], [148, 84], [146, 104]], 3.6, { press: 'down', color: '#c2532f' });
  for (let i = 0; i < 20; i++) {
    const t = p.range(0.1, 0.85);
    const x = lerp(144, 196, t);
    const y = lerp(62, 150, t) + p.j(8);
    p.ink([[x, y], [x + 12 + t * 10, y + 14 + t * 8]], 1.7, { press: 'down', alpha: 0.85 });
  }
  p.ink([[112, 52], [122, 60], [140, 58], [150, 52]], 2.2);
  p.ink(left, 3, { press: 'down' });
  p.ink(right, 4, { press: 'down' });
  return { svg: p.svg(260, 190), w: 260, h: 190, foot: base / 190 };
}

export function hill(seed) {
  const p = pen(seed);
  const W = 170;
  const H = 80;
  const base = 72;
  const one = (x, w, h) => {
    const arc = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      arc.push([x - w / 2 + w * t, base - h * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.92)), 0.85) + p.j(0.8)]);
    }
    p.fill(arc, p.fade(C.paper, base - h * 0.5, base, 1, 0));
    p.fill(arc, p.fade(C.light, base - h, base, 0.8, 0));
    p.fill([...arc.slice(5), [x + w * 0.12, base - 2]], p.fade(C.shade, base - h * 0.6, base, 0.5, 0));
    for (let i = 0; i < 11; i++) {
      const t = 0.5 + (i / 11) * 0.42;
      const q = arc[Math.min(10, Math.round(t * 10))];
      const l = h * p.range(0.2, 0.46) * (1 - i / 16);
      p.ink([[q[0] - 3 + p.j(2), q[1] + 4 + p.r() * h * 0.2], [q[0] + l * 0.35, q[1] + 4 + l]], 1.5, { press: 'down', alpha: 0.8 });
    }
    for (let i = 0; i < 3; i++) {
      const gx = x - w * p.range(0.05, 0.3);
      const gy = base - h * p.range(0.12, 0.45);
      for (const d of [-2.6, 0, 2.6]) p.ink([[gx + d, gy], [gx + d * 1.7, gy - 5]], 1.1, { press: 'down', alpha: 0.7 });
    }
    p.ink(arc, 2.6);
  };
  if (p.r() < 0.6) one(p.range(112, 122), p.range(78, 92), p.range(28, 38));
  one(p.range(66, 78), p.range(106, 126), p.range(44, 58));
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function conifer(seed, tone = 'fir') {
  const p = pen(seed);
  const W = 84;
  const H = 126;
  const base = 119;
  const cx = 42 + p.j(1.5);
  const tall = p.range(94, 106);
  const wide = p.range(25, 31);
  const tiers = 5 + (p.r() < 0.5 ? 1 : 0);
  const [a, b] = tone === 'snow' ? ['#dfe3d8', '#93a398'] : tone === 'autumn' ? [C.autumn, C.autumnShade] : [C.fir, C.firShade];
  p.fill([[cx - 3.4, base], [cx - 2.6, base - 16], [cx + 2.6, base - 16], [cx + 3.6, base]], C.wood);
  p.ink([[cx - 3.2, base - 14], [cx - 3.6, base]], 1.5);
  p.ink([[cx + 3, base - 14], [cx + 3.8, base]], 2);
  const top = base - 10 - tall;
  const L = [[cx, top]];
  const R = [[cx, top]];
  const tips = [];
  for (let i = 1; i <= tiers; i++) {
    const t = i / tiers;
    const y = top + tall * Math.pow(t, 0.92);
    const w = wide * (0.2 + 0.8 * t);
    const l = [cx - w + p.j(1.6), y + p.j(1.6)];
    const r = [cx + w + p.j(1.6), y + p.j(1.6)];
    L.push([cx - w * 0.6, y - tall * 0.07], l);
    R.push([cx + w * 0.6, y - tall * 0.07], r);
    tips.push([l, r, w, y]);
    if (i < tiers) {
      L.push([cx - w * 0.44, y - 1]);
      R.push([cx + w * 0.44, y - 1]);
    }
  }
  const foot = [];
  const last = tips[tips.length - 1];
  for (let i = 1; i < 6; i++) foot.push([lerp(last[0][0], last[1][0], i / 6), last[3] + (i % 2 ? 3.6 : -0.5)]);
  const body = [...L, ...foot, ...R.slice().reverse()];
  p.fill(body, a);
  p.fill([[cx + 1, top], [cx - wide * 0.06, top + tall * 0.4], [cx + wide * 0.02, top + tall * 0.75], [cx, last[3] + 2], ...foot.slice(3), ...R.slice().reverse()], b, 0.82);
  if (tone === 'snow') for (const [l, , w, y] of tips) p.fill([[l[0] + 2, y - 1], [cx - w * 0.3, y - 10], [cx + w * 0.2, y - 9], [cx + w * 0.1, y - 3], [cx - w * 0.4, y - 2]], '#ffffff', 0.85);
  for (const [l, r, w, y] of tips) {
    for (let k = 0; k < 4; k++) {
      const x = lerp(l[0] + 3, cx, k / 4);
      p.ink([[x + 2.5, y - 8 - k * 1.3], [x, y - 1.5]], 1.2, { press: 'down', alpha: 0.6 });
    }
    for (let k = 0; k < 5; k++) {
      const x = lerp(r[0] - 2, cx, k / 5);
      p.ink([[x - 3, y - 9 - k * 1.2], [x, y - 1]], 1.6, { press: 'down', alpha: 0.85 });
    }
    void w;
  }
  p.ink(L, 2.3, { shake: 0.25, press: 'even' });
  p.ink(R, 3, { shake: 0.25, press: 'even' });
  p.ink([last[0], ...foot, last[1]], 2, { shake: 0.2, press: 'even' });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function broadleaf(seed, tone = 'leaf') {
  const p = pen(seed);
  const W = 106;
  const H = 116;
  const base = 109;
  const cx = 53;
  const cy = 47;
  const [a, b, c] = tone === 'autumn' ? [C.autumn, C.autumnShade, '#d9a15c'] : tone === 'dark' ? ['#7c8a50', '#515f36', '#98a364'] : [C.leaf, C.leafShade, '#aeb36c'];
  p.fill([[cx - 6.5, base], [cx - 3.8, base - 24], [cx - 4.5, 70], [cx + 5, 70], [cx + 3.8, base - 24], [cx + 7.5, base]], C.wood);
  p.fill([[cx + 1, base], [cx + 1, 72], [cx + 5, 72], [cx + 3.8, base - 24], [cx + 7.5, base]], C.woodShade);
  p.ink([[cx - 4, 74], [cx - 3.8, base - 24], [cx - 7, base]], 2);
  p.ink([[cx + 4.6, 74], [cx + 3.8, base - 22], [cx + 8, base]], 2.8);
  const lobes = [];
  const n = 8;
  const rx = p.range(26, 30);
  const ry = p.range(22, 27);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2 + p.j(0.22);
    lobes.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry, p.range(13, 18)]);
  }
  lobes.push([cx, cy, 25]);
  const circles = (grow, color) => lobes.map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r + grow).toFixed(1)}" fill="${color}"/>`).join('');
  p.raw(circles(1.6, INK) + circles(-0.4, a));
  const id = 'b' + seed;
  p.raw(`<clipPath id="${id}">${lobes.map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r - 0.4).toFixed(1)}"/>`).join('')}</clipPath>`);
  p.group(`clip-path="url(#${id})"`, () => {
    p.raw(`<ellipse cx="${cx + 17}" cy="${cy + 17}" rx="33" ry="29" fill="${b}" fill-opacity=".8"/>`);
    p.raw(`<ellipse cx="${cx - 14}" cy="${cy - 15}" rx="19" ry="15" fill="${c}" fill-opacity=".85"/>`);
    for (const [x, y, r] of lobes) {
      const dark = x + y > cx + cy;
      const s = [];
      for (let k = 0; k <= 6; k++) {
        const t = (dark ? -0.2 : 0.5) + (k / 6) * 1.9;
        s.push([x + Math.cos(t) * r * 0.74, y + Math.sin(t) * r * 0.74]);
      }
      p.ink(s, dark ? 1.9 : 1.2, { alpha: dark ? 0.75 : 0.5 });
    }
    for (let i = 0; i < 18; i++) {
      const x = cx + p.j(34);
      const y = cy + p.j(28);
      p.ink([[x - 3, y], [x, y + 2.4], [x + 3, y - 0.4]], x + y > cx + cy ? 1.6 : 1, { alpha: 0.6 });
    }
  });
  return { svg: p.svg(W, H), w: W, h: H, foot: base / H };
}

export function bush(seed, tone = 'leaf') {
  const p = pen(seed);
  const [a, b] = tone === 'dry' ? ['#b59d5c', '#86703a'] : [C.leaf, C.leafShade];
  const lobes = [[20, 34, 12], [34, 25, 14], [50, 30, 13], [60, 37, 9], [36, 38, 14]].map(([x, y, r]) => [x + p.j(2), y + p.j(2), r + p.j(1.5)]);
  const draw = (g, c) => lobes.map(([x, y, r]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r + g).toFixed(1)}" fill="${c}"/>`).join('');
  p.raw(draw(1.5, INK) + draw(-0.4, a));
  p.raw(`<ellipse cx="48" cy="42" rx="20" ry="9" fill="${b}" fill-opacity=".75"/>`);
  for (let i = 0; i < 10; i++) {
    const x = p.range(16, 60);
    const y = p.range(22, 44);
    p.ink([[x - 3, y], [x, y + 2.4], [x + 3, y]], 1.3, { alpha: 0.65 });
  }
  return { svg: p.svg(78, 54), w: 78, h: 54, foot: 50 / 54 };
}

export function palm(seed) {
  const p = pen(seed);
  const top = [46 + p.j(5), 34];
  const trunk = [[38, 112], [36 + p.j(3), 84], [40, 56], top];
  p.ink(trunk, 8, { press: 'even', color: INK });
  p.ink(trunk, 5.4, { press: 'even', color: C.wood });
  for (let i = 0; i < 9; i++) p.ink([[36 + i * 0.7, 104 - i * 7.6], [42 + i * 0.6, 102 - i * 7.6]], 1.2, { alpha: 0.7 });
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI * (0.02 + (i / 7) * 0.96) + p.j(0.1);
    const l = p.range(28, 36);
    const m = [top[0] + Math.cos(a) * l * 0.6, top[1] + Math.sin(a) * l * 0.62 - 3];
    const e = [top[0] + Math.cos(a) * l, top[1] + Math.sin(a) * l * 0.35 + 12];
    const leaf = [top, [m[0], m[1] - 5], e, [m[0], m[1] + 4]];
    p.fill(p.hand(leaf, 0.2), Math.cos(a) > 0.1 ? C.leafShade : C.leaf);
    p.ink([top, m, e], 2.2, { press: 'down' });
    for (let k = 1; k < 5; k++) {
      const q = [lerp(m[0], e[0], k / 5), lerp(m[1], e[1], k / 5)];
      p.ink([q, [q[0] + p.j(1), q[1] + 7]], 1.2, { press: 'down', alpha: 0.8 });
    }
  }
  return { svg: p.svg(92, 118), w: 92, h: 118, foot: 112 / 118 };
}

export function deadTree(seed) {
  const p = pen(seed);
  const cx = 40;
  const limb = (a, ang, len, w, deep) => {
    const b = [a[0] + Math.cos(ang) * len, a[1] + Math.sin(ang) * len];
    p.ink([a, [lerp(a[0], b[0], 0.5) + p.j(2.5), lerp(a[1], b[1], 0.5) + p.j(2)], b], w, { press: 'down' });
    if (deep > 0) {
      limb([lerp(a[0], b[0], 0.6), lerp(a[1], b[1], 0.6)], ang - p.range(0.4, 0.8), len * 0.62, w * 0.6, deep - 1);
      limb(b, ang + p.range(0.2, 0.7), len * 0.55, w * 0.55, deep - 1);
    }
  };
  p.ink([[cx, 104], [cx - 2, 78], [cx + 1, 54]], 9, { press: 'down' });
  limb([cx, 72], -Math.PI * 0.74, 34, 4.4, 2);
  limb([cx + 1, 60], -Math.PI * 0.3, 32, 4, 2);
  limb([cx, 54], -Math.PI * 0.52, 28, 3.6, 2);
  return { svg: p.svg(84, 110), w: 84, h: 110, foot: 104 / 110 };
}

export function grass(seed, tone = 'green') {
  const p = pen(seed);
  const color = tone === 'dry' ? '#8a6a35' : tone === 'reed' ? '#55613a' : '#6b6e3c';
  const n = tone === 'reed' ? 7 : 8;
  for (let i = 0; i < n; i++) {
    const x = 18 + i * (24 / n) + p.j(1.5);
    const t = (i / (n - 1) - 0.5) * 2;
    const h = (tone === 'reed' ? 36 : 20) * p.range(0.65, 1) * (1 - Math.abs(t) * 0.25);
    p.ink([[x, 44], [x + t * 4, 44 - h * 0.6], [x + t * 11, 44 - h]], 2.6, { press: 'down', color });
    if (tone === 'reed' && i % 2) p.ink([[x + t * 9.5, 46 - h], [x + t * 11.5, 38 - h]], 4.4, { press: 'even', color: C.woodShade });
  }
  return { svg: p.svg(60, 48), w: 60, h: 48, foot: 44 / 48 };
}

export function cactus(seed) {
  const p = pen(seed);
  const limb = (pts, w) => {
    p.ink(pts, w + 3, { press: 'even', shake: 0.2 });
    p.ink(pts, w, { press: 'even', shake: 0.2, color: '#8b9657' });
  };
  limb([[34, 84], [34, 48], [35, 16]], 12);
  limb([[34, 60], [18, 58], [15, 38]], 8);
  limb([[35, 50], [52, 47], [54, 28]], 8);
  for (const x of [31, 37]) p.ink([[x, 82], [x, 22]], 1.2, { alpha: 0.6 });
  return { svg: p.svg(70, 90), w: 70, h: 90, foot: 84 / 90 };
}

export function rock(seed, tone = 'stone') {
  const p = pen(seed);
  const [mid, dark, light] = tone === 'dark' ? ['#7b7068', '#463d38', '#a39a8e'] : [C.stone, C.stoneShade, C.paper];
  const edge = (pts, w, o = {}) => p.ink(pts, w, { press: 'even', straight: true, ...o });
  const stone = (x, w, h) => {
    const b = 52;
    const o = [[-0.5, 0], [-0.46, 0.42], [-0.3, 0.78], [-0.08, 1], [0.2, 0.9], [0.4, 0.52], [0.5, 0]].map(([u, v]) => [x + u * w + p.j(2), b - v * h + (v ? p.j(2.4) : 0)]);
    const crown = [x + w * p.range(-0.08, 0.06), b - h * p.range(0.5, 0.62)];
    const low = [x + w * p.range(0.02, 0.12), b];
    p.fill(o, mid);
    p.fill([o[2], o[3], o[4], crown], light, 0.75);
    p.fill([crown, o[4], o[5], o[6], low], dark, 0.92);
    edge([o[2], crown, o[4]], 1.5);
    edge([crown, low], 1.7);
    for (let i = 0; i < 5; i++) {
      const t = 0.16 + i * 0.15;
      const q = [lerp(crown[0], o[5][0], t) + 1, lerp(crown[1], o[5][1], t) + 3];
      p.ink([q, [q[0] + w * 0.05, Math.min(b - 2, q[1] + h * 0.3)]], 1.3, { press: 'down', alpha: 0.8 });
    }
    p.ink([[x - w * 0.34, b - h * 0.34], [x - w * 0.26, b - h * 0.2], [x - w * 0.3, b - h * 0.08]], 1.2, { alpha: 0.6 });
    edge(o, 2.5);
  };
  if (p.r() < 0.7) stone(62, 28, p.range(16, 24));
  stone(32, p.range(44, 54), p.range(32, 42));
  return { svg: p.svg(84, 58), w: 84, h: 58, foot: 53 / 58 };
}
