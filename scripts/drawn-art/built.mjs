import { C, INK, pen } from './pen.mjs';

// Buildings as seen a little from above and from the front: the front wall upright, the roof's near slope over it.

const lerp = (a, b, t) => a + (b - a) * t;

/** Walls and roofs for one pen; `x` the left edge, `y` the foot. */
export function mason(p) {
  const o = { shake: 0.22, press: 'even' };
  const box = (pts, w = 2) => p.ink([...pts, pts[0]], w, { ...o, straight: true });
  const slit = (x, y, h = 6, w = 2.6) => p.raw(`<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h).toFixed(1)}" width="${w}" height="${h}" rx="${w / 2}" fill="${INK}"/>`);
  const courses = (x, y, w, h, n = 3) => {
    for (let i = 0; i < n; i++) {
      const a = x + p.range(0.06, 0.7) * w;
      const b = y - p.range(0.15, 0.85) * h;
      p.ink([[a, b], [a + Math.min(w * 0.2, 7), b]], 1, { alpha: 0.45 });
    }
  };
  /** A house with its ridge along the front: wall, near slope, its right end in shade. */
  const house = (x, y, w, h, rh, { roof = C.red, roofShade = C.redShade, door = true, wall = C.wall, chimney = false } = {}) => {
    const side = Math.min(12, w * 0.28);
    p.fill([[x, y], [x, y - h], [x + w, y - h], [x + w, y]], wall);
    const end = [[x + w, y], [x + w, y - h], [x + w + side * 0.5, y - h - rh * 0.62], [x + w + side, y - h - 3], [x + w + side, y - 3]];
    p.fill(end, C.wallShade);
    const near = [[x - 2.5, y - h + 1.5], [x + w + 1, y - h + 1.5], [x + w + side * 0.5, y - h - rh], [x + side * 0.5 - 1, y - h - rh]];
    if (chimney) {
      const cx = x + w * 0.3;
      p.fill([[cx, y - h - rh * 0.7], [cx, y - h - rh - 6], [cx + 5, y - h - rh - 6], [cx + 5, y - h - rh * 0.7]], C.stoneShade);
      box([[cx, y - h - rh * 0.7], [cx, y - h - rh - 6], [cx + 5, y - h - rh - 6], [cx + 5, y - h - rh * 0.7]], 1.4);
    }
    p.fill(near, roof);
    p.fill([[x + w * 0.55, y - h + 1.5], near[1], near[2], [x + w * 0.6 + side * 0.5, y - h - rh]], roofShade, 0.4);
    const far = [near[2], [x + w + side + 2, y - h - 2], [x + w + side * 0.5, y - h - rh]];
    p.fill([near[2], near[1], [x + w + 3, y - h], [x + w + side + 2, y - h - 2]], roofShade, 0.25);
    const n = Math.max(3, Math.round(w / 6));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      p.ink([[lerp(near[3][0], near[2][0], t), near[3][1] + 1.5], [lerp(near[0][0], near[1][0], t), near[0][1] - 1]], 0.95, { alpha: 0.55, press: 'down' });
    }
    p.ink([[x, y], [x, y - h]], 1.8, o);
    p.ink([[x + w, y - h], [x + w, y]], 1.8, o);
    p.ink([[x + w + side, y - h - 3], [x + w + side, y - 3], [x + w, y]], 1.8, { ...o, straight: true });
    p.ink([[x, y], [x + w, y]], 1.6, o);
    box(near, 2.1);
    p.ink(far, 2, { ...o, straight: true });
    if (door) p.raw(`<path d="M${(x + w * 0.2).toFixed(1)} ${y}v${(-h * 0.6).toFixed(1)}h${Math.min(6, w * 0.16).toFixed(1)}v${(h * 0.6).toFixed(1)}z" fill="${INK}"/>`);
    for (let i = 0; i < Math.floor(w / 15); i++) slit(x + w * (0.52 + i * 0.22), y - h * 0.34, h * 0.36, 3);
  };
  /** A round or square tower; its top a cone, or battlements. */
  const tower = (cx, y, w, h, { top = 'cone', roof = C.red, roofShade = C.redShade, rh = w * 1.25, flag = false, wall = C.wall, slits = 1 } = {}) => {
    const l = cx - w / 2;
    const r = cx + w / 2;
    p.fill([[l, y], [l, y - h], [r, y - h], [r, y]], wall);
    p.fill([[cx + w * 0.1, y], [cx + w * 0.1, y - h], [r, y - h], [r, y]], C.wallShade, 0.9);
    courses(l, y, w, h, Math.round(h / 12));
    for (let i = 0; i < slits; i++) slit(cx - w * 0.08, y - h * (0.46 + i * 0.28), Math.min(8, h * 0.18));
    p.ink([[l, y], [l, y - h]], 2, o);
    p.ink([[r, y - h], [r, y]], 2.6, o);
    p.ink([[l, y], [r, y]], 1.7, o);
    if (top === 'cone') {
      const a = [cx + p.j(0.8), y - h - rh];
      p.fill([[l - 3, y - h + 1], a, [r + 3, y - h + 1]], roof);
      p.fill([[cx + w * 0.08, y - h + 1], a, [r + 3, y - h + 1]], roofShade, 0.75);
      for (const t of [0.26, 0.5, 0.74]) p.ink([[a[0], a[1] + 5], [lerp(l - 3, r + 3, t), y - h]], 0.95, { alpha: 0.5 });
      box([[l - 3, y - h + 1], a, [r + 3, y - h + 1]], 2.1);
      if (flag) {
        p.ink([a, [a[0], a[1] - 15]], 1.5, o);
        p.fill([[a[0], a[1] - 15], [a[0] + 12, a[1] - 11.5], [a[0], a[1] - 7.5]], C.red);
        box([[a[0], a[1] - 15], [a[0] + 12, a[1] - 11.5], [a[0], a[1] - 7.5]], 1.2);
      }
    } else {
      const b = y - h;
      const n = Math.max(3, Math.round(w / 6.5));
      const s = (w + 5) / (2 * n - 1);
      const pts = [[l - 2.5, b + 4]];
      for (let i = 0; i < n; i++) {
        const u = l - 2.5 + i * 2 * s;
        pts.push([u, b - 5], [u + s, b - 5]);
        if (i < n - 1) pts.push([u + s, b - 1], [u + 2 * s, b - 1]);
      }
      pts.push([r + 2.5, b + 4]);
      p.fill(pts, wall);
      p.fill([[cx + w * 0.1, b + 4], [cx + w * 0.1, b - 1], [r + 2.5, b - 1], [r + 2.5, b + 4]], C.wallShade, 0.9);
      box(pts, 1.9);
      if (flag) {
        p.ink([[cx, b - 2], [cx, b - 22]], 1.6, o);
        p.fill([[cx, b - 22], [cx + 13, b - 18], [cx, b - 13.5]], C.red);
        box([[cx, b - 22], [cx + 13, b - 18], [cx, b - 13.5]], 1.2);
      }
    }
  };
  /** A wall with battlements, and a gate in it where asked. */
  const wall = (x, y, w, h, { gate = null, stone = C.wall } = {}) => {
    const n = Math.max(3, Math.round(w / 9));
    const s = w / (2 * n - 1);
    const pts = [[x, y], [x, y - h]];
    for (let i = 0; i < n; i++) {
      const u = x + i * 2 * s;
      pts.push([u, y - h - 4], [u + s, y - h - 4]);
      if (i < n - 1) pts.push([u + s, y - h], [u + 2 * s, y - h]);
    }
    pts.push([x + w, y]);
    p.fill(pts, stone);
    p.fill([[x, y], [x, y - h * 0.32], [x + w, y - h * 0.32], [x + w, y]], C.wallShade, 0.55);
    courses(x, y, w, h, Math.round(w / 12));
    box(pts, 1.9);
    if (gate !== null) {
      const g = x + w * gate;
      const gw = Math.min(8, h * 0.4);
      p.raw(`<path d="M${(g - gw).toFixed(1)} ${y}v${(-h * 0.42).toFixed(1)}a${gw} ${gw} 0 0 1 ${2 * gw} 0v${(h * 0.42).toFixed(1)}z" fill="${INK}"/>`);
    }
  };
  const church = (x, y, s = 1) => {
    house(x + 13 * s, y, 32 * s, 15 * s, 13 * s, { roof: C.slate, roofShade: C.slateShade, door: false });
    tower(x + 7 * s, y, 14 * s, 31 * s, { roof: C.slate, roofShade: C.slateShade, rh: 25 * s });
    const t = [x + 7 * s, y - 56 * s];
    p.ink([t, [t[0], t[1] - 8 * s]], 1.6, o);
    p.ink([[t[0] - 2.8 * s, t[1] - 5.4 * s], [t[0] + 2.8 * s, t[1] - 5.4 * s]], 1.6, o);
  };
  const tree = (x, y, s = 1) => {
    p.ink([[x, y], [x, y - 7 * s]], 2.4, o);
    p.raw(`<circle cx="${x}" cy="${y - 13 * s}" r="${8 * s}" fill="${C.leaf}" stroke="${INK}" stroke-width="1.7"/><path d="M${x + 1} ${y - 6.6 * s}a${7 * s} ${7 * s} 0 0 0 ${6 * s} ${-9 * s}" fill="none" stroke="${C.leafShade}" stroke-width="${3 * s}"/>`);
  };
  const ground = (x0, x1, y) => p.raw(`<ellipse cx="${(x0 + x1) / 2}" cy="${y}" rx="${(x1 - x0) / 2}" ry="${(x1 - x0) * 0.055}" fill="${C.deep}" fill-opacity=".24"/>`);
  return { house, tower, wall, church, tree, ground, box, slit, o };
}

const THATCH = { roof: C.straw, roofShade: C.strawShade };
const SLATE = { roof: C.slate, roofShade: C.slateShade };

const sheet = (w, h, foot, draw) => (seed) => {
  const p = pen(seed);
  draw(p, mason(p));
  return { svg: p.svg(w, h), w, h, foot: foot / h };
};

export const BUILT = {
  village: sheet(150, 92, 84, (p, m) => {
    m.ground(10, 144, 84);
    m.tree(16, 66, 0.9);
    m.house(86, 62, 24, 12, 12, THATCH);
    m.church(44, 64, 0.82);
    m.house(16, 82, 28, 13, 13, { ...THATCH, chimney: true });
    m.house(98, 83, 28, 13, 13);
    m.house(59, 84, 24, 12, 12, THATCH);
    m.tree(140, 72, 0.85);
  }),
  town: sheet(170, 120, 112, (p, m) => {
    m.ground(8, 164, 112);
    m.house(26, 76, 24, 14, 12);
    m.house(112, 76, 24, 14, 12, SLATE);
    m.church(62, 74, 1);
    m.house(36, 92, 26, 14, 13, { chimney: true });
    m.house(98, 92, 28, 15, 13);
    m.house(70, 94, 20, 13, 11, SLATE);
    m.wall(20, 111, 130, 17, { gate: 0.5 });
    m.tower(20, 112, 17, 29, { rh: 18 });
    m.tower(150, 112, 17, 29, { rh: 18 });
    m.tower(70, 112, 13, 24, { top: 'battle', slits: 1 });
    m.tower(100, 112, 13, 24, { top: 'battle', slits: 1 });
  }),
  capital: sheet(210, 170, 161, (p, m) => {
    m.ground(8, 202, 161);
    m.tower(84, 92, 18, 46, { rh: 26, flag: true, slits: 2 });
    m.tower(126, 92, 18, 42, { rh: 26, flag: true, slits: 2 });
    m.tower(105, 94, 30, 56, { top: 'battle', flag: true, slits: 2 });
    m.wall(62, 104, 86, 19);
    m.tower(62, 106, 15, 32, { rh: 20 });
    m.tower(148, 106, 15, 32, { rh: 20 });
    m.house(26, 124, 26, 14, 13);
    m.house(158, 124, 26, 14, 13, SLATE);
    m.church(64, 130, 0.92);
    m.house(114, 126, 26, 14, 13, { chimney: true });
    m.house(34, 142, 26, 14, 13, SLATE);
    m.house(94, 142, 24, 13, 12);
    m.house(146, 142, 28, 14, 13);
    m.wall(18, 160, 174, 19, { gate: 0.5 });
    for (const x of [18, 62, 148, 192]) m.tower(x, 161, 18, 33, { rh: 21 });
    m.tower(92, 161, 14, 28, { top: 'battle' });
    m.tower(118, 161, 14, 28, { top: 'battle' });
  }),
  castle: sheet(160, 150, 142, (p, m) => {
    m.ground(10, 150, 142);
    m.tower(54, 104, 20, 54, { rh: 28, flag: true, slits: 2 });
    m.tower(106, 104, 20, 48, { rh: 28, flag: true, slits: 2 });
    m.tower(80, 108, 32, 60, { top: 'battle', slits: 2 });
    m.wall(26, 141, 108, 30, { gate: 0.5 });
    m.tower(26, 142, 22, 46, { rh: 27, flag: true });
    m.tower(134, 142, 22, 46, { rh: 27, flag: true });
    m.tower(64, 142, 15, 37, { top: 'battle' });
    m.tower(96, 142, 15, 37, { top: 'battle' });
  }),
  fort: sheet(140, 94, 86, (p, m) => {
    m.ground(8, 132, 86);
    m.house(48, 62, 34, 13, 12, { roof: C.wood, roofShade: C.woodShade });
    const stakes = (x0, x1, y, h) => {
      for (let x = x0; x < x1; x += 6) {
        const t = h + p.j(1.6);
        p.fill([[x, y], [x, y - t], [x + 3, y - t - 5], [x + 6, y - t], [x + 6, y]], x > (x0 + x1) / 2 ? '#8a6641' : C.wood);
        p.ink([[x, y], [x, y - t], [x + 3, y - t - 5], [x + 6, y - t], [x + 6, y]], 1.5, { ...m.o, straight: true });
      }
    };
    stakes(16, 58, 85, 18);
    stakes(82, 124, 85, 18);
    for (const x of [20, 120]) {
      m.tower(x, 86, 17, 33, { wall: C.wood, roof: C.straw, roofShade: C.strawShade, rh: 15, flag: x > 60 });
    }
    m.tower(60, 86, 11, 28, { wall: C.wood, top: 'battle', slits: 0 });
    m.tower(81, 86, 11, 28, { wall: C.wood, top: 'battle', slits: 0 });
    p.fill([[66, 86], [66, 66], [75, 66], [75, 86]], INK);
  }),
  monastery: sheet(150, 112, 104, (p, m) => {
    m.ground(8, 142, 104);
    m.church(50, 80, 1.2);
    m.house(18, 92, 26, 13, 12, SLATE);
    m.house(108, 92, 22, 13, 12, SLATE);
    m.wall(16, 103, 116, 13, { gate: 0.5 });
    m.tower(16, 104, 13, 23, { rh: 14, ...SLATE });
    m.tower(132, 104, 13, 23, { rh: 14, ...SLATE });
  }),
  farm: sheet(140, 84, 76, (p, m) => {
    for (let i = 0; i < 6; i++) p.ink([[8 + i * 7, 78 - i * 1], [38 + i * 6, 54 - i * 1]], 1.7, { color: C.strawShade, alpha: 0.9 });
    m.ground(44, 134, 76);
    m.house(58, 58, 26, 13, 13, THATCH);
    m.house(84, 75, 34, 17, 16, { roof: C.wood, roofShade: C.woodShade });
    m.tree(52, 72, 0.9);
    p.raw(`<ellipse cx="66" cy="70" rx="8" ry="8" fill="${C.straw}" stroke="${INK}" stroke-width="1.6"/>`);
    for (let i = 0; i < 3; i++) p.ink([[61 + i * 4, 65 + i], [62 + i * 4, 75]], 1, { alpha: 0.7 });
  }),
  port: sheet(170, 112, 98, (p, m) => {
    m.ground(8, 120, 94);
    m.tower(24, 78, 15, 44, { rh: 14 });
    m.house(38, 80, 26, 16, 13);
    m.house(72, 80, 28, 18, 14, { ...SLATE });
    m.house(20, 94, 28, 13, 13, THATCH);
    m.house(58, 94, 30, 14, 13);
    p.fill([[94, 96], [156, 96], [156, 91], [94, 91]], C.wood);
    m.box([[94, 96], [156, 96], [156, 91], [94, 91]], 1.7);
    for (let x = 99; x < 156; x += 10) p.ink([[x, 96], [x, 106]], 2.4, m.o);
    const hull = [[112, 84], [150, 84], [144, 93], [119, 93]];
    p.fill(hull, C.wood);
    m.box(hull, 2);
    p.ink([[131, 84], [131, 42]], 2.4, m.o);
    const sail = [[133, 46], [150, 58], [150, 76], [133, 79]];
    p.fill(sail, C.paper);
    p.fill([[133, 64], [150, 70], [150, 76], [133, 79]], C.light);
    m.box(sail, 1.8);
  }),
  ruins: sheet(140, 92, 84, (p, m) => {
    m.ground(8, 132, 84);
    const piece = (x, w, hs) => {
      const pts = [[x, 83]];
      hs.forEach((h, i) => pts.push([x + (w * i) / (hs.length - 1) + p.j(1), 83 - h]));
      pts.push([x + w, 83]);
      p.fill(pts, C.stone);
      p.fill([[x + w * 0.6, 83], [x + w * 0.6, 83 - hs[hs.length - 2]], [x + w, 83 - hs[hs.length - 1]], [x + w, 83]], C.stoneShade, 0.8);
      for (let i = 0; i < w / 5; i++) {
        const a = x + p.range(0.05, 0.8) * w;
        const b = 83 - p.range(0.1, 0.6) * Math.min(...hs);
        p.ink([[a, b], [a + 5, b]], 1.1, { alpha: 0.55 });
      }
      m.box(pts, 2.1);
    };
    piece(16, 24, [58, 62, 48, 52, 34]);
    piece(44, 34, [26, 30, 18, 22, 12, 16]);
    piece(96, 20, [44, 36, 46, 28]);
    for (const [x, h] of [[84, 34], [124, 22]]) {
      p.fill([[x, 84], [x, 84 - h], [x + 7, 84 - h - 3], [x + 7, 84]], C.stone);
      m.box([[x, 84], [x, 84 - h], [x + 7, 84 - h - 3], [x + 7, 84]], 1.9);
    }
    m.slit(27, 56, 11, 5);
    for (const x of [62, 112]) for (const d of [-3, 0, 3]) p.ink([[x + d, 85], [x + d * 1.8, 78]], 1.5, { press: 'down', color: '#6b6e3c' });
  }),
  camp: sheet(130, 80, 72, (p, m) => {
    m.ground(8, 122, 72);
    const tent = (x, y, w, h, c) => {
      p.fill([[x - w / 2, y], [x - 2, y - h], [x + w / 2, y]], c);
      p.fill([[x + 1, y], [x - 2, y - h], [x + w / 2, y]], C.deep, 0.35);
      p.fill([[x - 5, y], [x - 2, y - h * 0.62], [x + 3, y]], INK);
      m.box([[x - w / 2, y], [x - 2, y - h], [x + w / 2, y]], 2);
      p.ink([[x - 2, y - h], [x - 4, y - h - 5]], 1.5, m.o);
    };
    tent(88, 54, 34, 30, C.paper);
    tent(46, 56, 34, 30, C.light);
    tent(30, 72, 34, 30, '#d8b98a');
    tent(98, 72, 38, 34, C.red);
    p.ink([[58, 70], [72, 64]], 2.6, m.o);
    p.ink([[58, 64], [72, 70]], 2.6, m.o);
    p.fill(p.hand([[60, 64], [62, 53], [66, 57], [68, 49], [72, 62]], 0.3), '#cf7a34');
  }),
  tower: sheet(60, 110, 102, (p, m) => {
    m.ground(8, 54, 102);
    m.tower(30, 102, 25, 62, { rh: 27, flag: true, slits: 2 });
  }),
  watch: sheet(60, 104, 96, (p, m) => {
    m.ground(8, 54, 96);
    m.tower(30, 96, 25, 60, { top: 'battle', flag: true, slits: 2 });
  }),
  lighthouse: sheet(76, 124, 114, (p, m) => {
    m.ground(8, 70, 114);
    p.raw('<path d="M2 22L30 33L2 42Z" fill="#e9c15e" fill-opacity=".5"/><path d="M74 22L46 33L74 42Z" fill="#e9c15e" fill-opacity=".5"/>');
    const body = [[26, 114], [31, 46], [45, 46], [50, 114]];
    p.fill(body, C.wall);
    p.fill([[28, 92], [29.4, 72], [46.8, 72], [48.4, 92]], C.red);
    p.fill([[40, 114], [39.5, 46], [45, 46], [50, 114]], C.deep, 0.34);
    m.box(body, 2.2);
    p.fill([[31, 44], [31, 30], [45, 30], [45, 44]], '#f0cf73');
    m.box([[31, 44], [31, 30], [45, 30], [45, 44]], 1.9);
    p.fill([[27, 30], [38, 16], [49, 30]], C.red);
    m.box([[27, 30], [38, 16], [49, 30]], 1.9);
    p.ink([[26, 46], [50, 46]], 3, m.o);
    m.slit(36, 64, 8);
    m.slit(36, 106, 9, 5);
  }),
  windmill: sheet(100, 112, 102, (p, m) => {
    m.ground(22, 84, 102);
    const body = [[36, 102], [41, 52], [61, 52], [66, 102]];
    p.fill(body, C.wall);
    p.fill([[54, 102], [53, 52], [61, 52], [66, 102]], C.wallShade);
    m.box(body, 2.2);
    p.fill([[38, 53], [51, 35], [64, 53]], C.wood);
    m.box([[38, 53], [51, 35], [64, 53]], 2);
    m.slit(47, 78, 8, 4);
    p.raw(`<path d="M45 102v-12h9v12z" fill="${INK}"/>`);
    for (let i = 0; i < 4; i++) {
      const a = 0.5 + (i * Math.PI) / 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const at = (u, v) => [51 + c * u - s * v, 50 + s * u + c * v];
      p.fill([at(9, 0), at(43, 0), at(43, 10), at(9, 8)], C.paper, 0.95);
      m.box([at(9, 0), at(43, 0), at(43, 10), at(9, 8)], 1.4);
      for (const u of [18, 26, 34]) p.ink([at(u, 0), at(u, 9)], 1, { alpha: 0.7 });
      p.ink([[51, 50], at(45, 0)], 2.5, m.o);
    }
  }),
  mine: sheet(110, 78, 70, (p, m) => {
    const hump = p.hand([[8, 70], [24, 36], [48, 14], [74, 24], [92, 46], [104, 70]], 0.8);
    p.fill(hump, C.stone);
    p.fill([[58, 16], [74, 24], [92, 46], [104, 70], [70, 70]], C.stoneShade, 0.8);
    for (let i = 0; i < 9; i++) {
      const x = p.range(68, 90);
      const y = p.range(32, 54);
      p.ink([[x, y], [x + 8, y + 9]], 1.5, { press: 'down', alpha: 0.8 });
    }
    p.ink(hump, 2.8);
    p.raw(`<path d="M38 70V44h26v26z" fill="${INK}"/>`);
    for (const b of [[[35, 71], [35, 42], [40, 42], [40, 71]], [[62, 71], [62, 42], [67, 42], [67, 71]], [[32, 43], [32, 37], [70, 37], [70, 43]]]) {
      p.fill(b, C.wood);
      m.box(b, 1.7);
    }
    p.ink([[48, 70], [44, 77]], 1.8, m.o);
    p.ink([[55, 70], [59, 77]], 1.8, m.o);
  }),
  stones: sheet(120, 74, 66, (p, m) => {
    m.ground(8, 112, 64);
    const slab = (x, y, w, h) => {
      const o = [[x, y], [x + 1.5, y - h], [x + w - 2, y - h - 2], [x + w, y]];
      p.fill(o, C.stone);
      p.fill([[x + w * 0.6, y], [x + w * 0.6, y - h - 1], o[2], o[3]], C.stoneShade, 0.85);
      m.box(o, 2);
    };
    slab(30, 48, 11, 27);
    slab(74, 48, 11, 27);
    p.fill([[26, 22], [27, 15], [90, 15], [90, 22]], C.stone);
    m.box([[26, 22], [27, 15], [90, 15], [90, 22]], 2);
    slab(12, 62, 12, 30);
    slab(44, 66, 13, 22);
    slab(94, 62, 12, 32);
  }),
};

export const DECOR = {
  ship: (seed) => {
    const p = pen(seed);
    const m = mason(p);
    const hull = [[18, 80], [34, 84], [96, 84], [120, 70], [110, 98], [98, 104], [42, 104], [26, 96]];
    for (const [x, t, b, w] of [[46, 22, 80, 26], [78, 12, 80, 32]]) {
      p.ink([[x, b + 3], [x, t - 8]], 2.6, m.o);
      for (const [y0, y1, k] of [[t, t + 22, 0.8], [t + 26, b - 6, 1]]) {
        const s = p.hand([[x - w * 0.5 * k, y0], [x + w * 0.5 * k, y0], [x + w * 0.62 * k, (y0 + y1) / 2], [x + w * 0.5 * k, y1], [x - w * 0.5 * k, y1], [x - w * 0.36 * k, (y0 + y1) / 2], [x - w * 0.5 * k, y0]], 0.15);
        p.fill(s, C.paper);
        p.fill([[x + 2, y0], [x + w * 0.5 * k, y0], [x + w * 0.62 * k, (y0 + y1) / 2], [x + w * 0.5 * k, y1], [x + 6, y1]], C.mid, 0.8);
        p.ink(s, 2, { press: 'even', shake: 0.1 });
      }
      p.fill([[x, t - 8], [x + 13, t - 5], [x, t - 1]], C.red);
      m.box([[x, t - 8], [x + 13, t - 5], [x, t - 1]], 1.2);
    }
    p.fill(hull, C.wood);
    p.fill([[26, 96], [110, 96], [98, 104], [42, 104]], C.woodShade);
    m.box(hull, 2.5);
    p.ink([[24, 89], [114, 88]], 1.5, { alpha: 0.8 });
    for (let x = 40; x < 100; x += 12) m.slit(x, 95, 3.4, 3.4);
    p.ink([[118, 71], [134, 60]], 2.2, m.o);
    for (const y of [108, 113]) p.ink([[10 + (y - 108) * 3, y], [40, y - 2], [70, y + 1], [102, y - 2], [130, y]], 1.6, { color: '#3f6663', alpha: 0.85 });
    return { svg: p.svg(142, 120), w: 142, h: 120, foot: 108 / 120 };
  },
  serpent: (seed) => {
    const p = pen(seed);
    const body = (pts, w) => {
      p.ink(pts, w + 4, { press: 'even', shake: 0.1 });
      p.ink(pts, w, { press: 'even', shake: 0.1, color: '#7d9560' });
      p.ink(pts.map(([x, y]) => [x + 2, y + 2]), w * 0.4, { press: 'both', shake: 0.1, color: '#b8bf83' });
    };
    body([[132, 66], [140, 50], [152, 48], [160, 66]], 8);
    body([[84, 66], [94, 38], [112, 38], [122, 66]], 12);
    body([[66, 66], [62, 44], [46, 34], [44, 18]], 12);
    const head = p.hand([[50, 14], [44, 6], [28, 10], [14, 20], [20, 25], [36, 25], [50, 24], [50, 14]], 0.2);
    p.fill(head, '#7d9560');
    p.ink(head, 2.6, { press: 'even' });
    p.ink([[15, 21], [34, 20]], 1.6);
    p.raw(`<circle cx="36" cy="14" r="2" fill="${INK}"/>`);
    p.ink([[46, 7], [56, 1]], 2.2, { press: 'down' });
    p.ink([[42, 7], [48, 0]], 2, { press: 'down' });
    for (const [x, y] of [[96, 33], [103, 31], [110, 33], [57, 36], [67, 48], [143, 45], [150, 44]]) p.ink([[x, y], [x + 2, y - 7]], 2.6, { press: 'down' });
    for (const y of [66, 72]) p.ink([[34, y], [60, y - 3], [90, y + 2], [124, y - 3], [168, y]], 2, { color: '#3f6663', alpha: 0.9 });
    return { svg: p.svg(178, 80), w: 178, h: 80, foot: 70 / 80 };
  },
  compass: (seed) => {
    const p = pen(seed);
    const c = 80;
    const ring = (r, w) => p.raw(`<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${INK}" stroke-width="${w}"/>`);
    p.raw(`<circle cx="${c}" cy="${c}" r="50" fill="${C.paper}" fill-opacity=".45"/>`);
    ring(50, 1.8);
    ring(46, 0.9);
    ring(29, 1);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r0 = i % 4 ? 48 : 46;
      p.raw(`<path d="M${(c + Math.cos(a) * r0).toFixed(1)} ${(c + Math.sin(a) * r0).toFixed(1)}L${(c + Math.cos(a) * 50).toFixed(1)} ${(c + Math.sin(a) * 50).toFixed(1)}" stroke="${INK}" stroke-width="1"/>`);
    }
    const star = (n, off, R, b, light, dark) => {
      for (let i = 0; i < n; i++) {
        const a = off + (i / n) * Math.PI * 2;
        const at = (r, t) => [c + Math.cos(t) * r, c + Math.sin(t) * r];
        const tip = at(R, a);
        const d = Math.PI / 4;
        p.fill([[c, c], at(b, a - d), tip], light);
        p.fill([[c, c], at(b, a + d), tip], dark);
        p.ink([at(b, a - d), tip, at(b, a + d)], 1.5, { press: 'even', shake: 0, straight: true });
        p.ink([[c, c], tip], 1.1, { press: 'even', straight: true });
      }
    };
    star(4, Math.PI / 4, 43, 11, C.paper, C.shade);
    star(4, -Math.PI / 2, 66, 13, C.paper, C.red);
    p.raw(`<circle cx="${c}" cy="${c}" r="4" fill="${C.gold}" stroke="${INK}" stroke-width="1.5"/>`);
    p.ink([[75, 11], [75, 1], [85, 11], [85, 1]], 2.4, { press: 'even', straight: true });
    return { svg: p.svg(160, 160), w: 160, h: 160, foot: 0.5 };
  },
  battle: (seed) => {
    const p = pen(seed);
    const m = mason(p);
    const sword = (d) => {
      const a = [40 - d * 26, 10];
      const b = [40 + d * 16, 56];
      p.ink([a, b], 7.5, { press: 'even', straight: true });
      p.ink([a, b], 4.2, { press: 'even', straight: true, color: '#d9dcd4' });
      p.ink([[b[0] - d * 8 - 3, b[1] + 4], [b[0] + d * 6 + 3, b[1] - 8]], 4.6, { ...m.o, straight: true });
      p.ink([b, [b[0] + d * 8, b[1] + 10]], 5, { ...m.o, straight: true, color: C.deep });
    };
    sword(1);
    sword(-1);
    return { svg: p.svg(80, 76), w: 80, h: 76, foot: 0.9 };
  },
  anchor: (seed) => {
    const p = pen(seed);
    p.raw(`<circle cx="36" cy="13" r="6" fill="none" stroke="${INK}" stroke-width="3.4"/>`);
    p.ink([[36, 18], [36, 70]], 5, { press: 'even' });
    p.ink([[22, 28], [50, 28]], 4, { press: 'even' });
    p.ink([[8, 50], [16, 64], [36, 71], [56, 64], [64, 50]], 5, { press: 'even' });
    for (const d of [-1, 1]) p.fill([[36 + d * 28, 44], [36 + d * 20, 56], [36 + d * 33, 57]], INK);
    return { svg: p.svg(72, 78), w: 72, h: 78, foot: 0.5 };
  },
};
