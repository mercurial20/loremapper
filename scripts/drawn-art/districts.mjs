import { C, INK } from './pen.mjs';
import { mason } from './built.mjs';
import { plate } from './plate.mjs';

const straw = { roof: C.straw, roofShade: C.strawShade };
const slate = { roof: C.slate, roofShade: C.slateShade };
const blue = { roof: C.sea, roofShade: C.slateShade };

function place(height, draw) {
  return ['places', 2, height, (seed, variant) => {
    const p = plate(seed);
    p.ground(88, 110, 80);
    const m = mason(p);
    const peaks = (snow) => {
      for (const [x, y] of [[44, 32], [118, 24], [80, 11]]) {
        const t = x + p.j(12);
        p.shape([[x - 40, 86], [t - 10, y + 22], [t, y], [t + 16, y + 21], [x + 38, 86]], C.stone);
        p.fill([[t, y], [t + 16, y + 21], [x + 37, 85], [t - 1, 68], [t + 7, y + 25]], C.stoneShade);
        if (snow) p.fill([[t - 9, y + 21], [t, y + 2], [t + 14, y + 21], [t + 4, y + 16], [t, y + 24], [t - 3, y + 16]], C.snow);
        for (let k = 0; k < 5; k++) p.line([[t + 12 + k, y + 28 + k * 3], [t + 5 + k, y + 37 + k * 3]], 0.9);
      }
    };
    const waves = (y) => {
      for (let i = 0; i < 3; i++) p.curve(`M${10 + i * 4} ${y + 5 * i}q10 4 18 0t18 0t18 0t18 0t18 0t18 0t18 0t18 0`, 'none', 1.7, i === 1 ? INK : C.sea);
    };
    const village = (snow) => {
      for (let j = 0; j < 2; j++) for (let i = 0; i < 3 + j; i++) {
        const x = (j ? 15 : 31) + i * 35 + p.j(4);
        m.house(x, 83 + j * 25 + p.j(3), 24 + p.j(4), 13 + p.j(4), (snow ? 23 : 12) + p.j(3), snow ? { roof: C.snow, roofShade: C.snowShade, wall: C.wood, chimney: true } : (i + j + variant) % 2 ? straw : {});
      }
    };
    draw(p, m, variant, { peaks, waves, village });
    return p.finish(176, 124, 110);
  }];
}

export const districts = {
  'fishing-village': place(32, (p, m, v, { waves }) => {
    const mast = v ? 48 : 116;
    p.line([[mast, 100], [mast, 22]], 2);
    p.shape([[mast + 2, 26], [mast + 31, 68], [mast + 2, 74]], C.paper);
    p.shape([[mast - 27, 79], [mast + 32, 79], [mast + 20, 90], [mast - 17, 90]], C.wood);
    for (let k = 0; k < 5; k++) p.line([[16 + k * 33, 84], [16 + k * 33, 110]], 4);
    for (let k = 0; k < 3; k++) m.house(12 + (v ? 65 : 0) + 31 * k, 87, 23, 20 + p.j(8), 18, k === 1 ? slate : straw);
    p.shape([[9, 87], [162, 87], [158, 94], [10, 94]], C.wood);
    waves(103);
  }),
  'mountain-village': place(70, (p, m, v, { peaks, village }) => {
    peaks(true);
    m.tower(v ? 110 : 64, 77, 14, 32, slate);
    village(false);
  }),
  'oasis-city': place(65, (p, m, v) => {
    p.oval(87, 106, 67, 13, C.sea);
    for (const x of [57, 114]) m.tower(x, 81, 10, 49 + p.j(9), { ...blue, rh: 14 });
    for (const x of [80, 49, 116]) {
      const h = x === 80 ? 43 : 25 + p.j(5);
      p.oval(x, 88 - h, 19, 18, v ? C.gold : C.sea);
      m.wall(x - 22, 97, 44, h, { gate: 0.5 });
    }
    for (const x of [21, 150]) {
      p.line([[x + 5, 103], [x, 58]], 5, C.woodShade);
      for (const s of [-1, 1]) for (const y of [-12, 3, 19]) p.curve(`M${x} 58q${s * 14} -16 ${s * 19} ${y}q${-s * 7} -10 ${-s * 19} ${-y}`, C.leaf, 1);
    }
  }),
  'nomad-camp': place(22, (p, m, v) => {
    m.tower(v ? 92 : 56, 70, 27, 16, { ...straw, flag: true, rh: 24 });
    for (const [x, y] of [[34, 81], [133, 79], [81, 88], [51, 109], [118, 110]]) {
      p.oval(x, y - 13, 23, 18, C.paper);
      p.shape([[x - 23, y - 16], [x + 23, y - 16], [x + 23, y], [x - 23, y]], C.wall);
      p.line([[x - 22, y - 11], [x + 22, y - 11]], 3, v ? C.sea : C.red);
      m.slit(x, y, 11, 8);
      p.oval(x, y - 30, 6, 2.5, C.deep);
    }
  }),
  'northern-village': place(38, (p, m, v, { village }) => {
    for (let k = 0; k < 8; k++) {
      const x = 19 + 19 * k;
      const y = 13 + p.r() * 28;
      p.shape([[x, y], [x - 9, y + 25], [x - 4, y + 22], [x - 15, 80], [x + 15, 80], [x + 5, y + 22], [x + 9, y + 25]], C.fir);
      p.line([[x - 8, y + 25], [x, y], [x + 7, y + 21]], 3, C.snow);
    }
    village(true);
  }),
  'mountain-fort': place(85, (p, m, v, { peaks }) => {
    peaks(false);
    m.wall(23, 106, 126, 30, { gate: 0.5, stone: C.stone });
    for (const x of [30, 63, 114, 146]) m.tower(x, 109, 18, 46 + p.j(12), { ...slate, top: v ? 'cone' : 'flat', slits: 2 });
  }),
  citadel: place(65, (p, m, v) => {
    m.tower(84, 86, 42, 65, { top: 'flat', slits: 2 });
    for (const x of [48, 120]) m.tower(x, 90, 22, 48 + p.j(4), { ...slate, flag: true, rh: 17 });
    m.wall(24, 109, 127, 37, { gate: 0.5 });
    for (const x of [25, 70, 104, 151]) m.tower(x, 111, 19, 43 + p.j(7), { top: v ? 'flat' : 'cone', rh: 16 });
  }),
  'cliff-temple': place(95, (p, m, v) => {
    p.shape([[13, 110], [39, 83], [30, 52], [140, 52], [128, 81], [160, 111]], C.stone);
    for (let i = 0; i < 7; i++) p.shape([[38 + i * 14, 55], [50 + i * 14, 55], [32 + i * 18, 108]], C.stoneShade, 0.8);
    for (let i = 0; i < 9; i++) p.line([[75 - i * 2, 58 + i * 6], [97 + i * 2, 58 + i * 6]], 4, C.paper);
    for (const x of [34, 49, 64, 99, 114, 129]) m.slit(x, 52, 22, 6);
    p.shape([[21, 31], [82, 7], [143, 31]], v ? C.red : C.stone);
    p.line([[27, 34], [137, 34]], 3);
    if (v) for (const x of [40, 121]) m.tower(x, 52, 11, 26, { ...straw, rh: 13 });
  }),
  'flooded-ruins': place(28, (p, m, v, { waves }) => {
    p.oval(86, 93, 79, 19, C.sea, 0);
    p.group(`transform="rotate(${v ? 15 : -14} 84 86)"`, () => m.tower(81, 90, 26, 60, { top: 'flat', wall: C.stone, slits: 2 }));
    m.wall(28, 95, 55, 21, { gate: 0.48 });
    for (const x of [19, 119, 145]) m.tower(x, 94, 12, 28 + p.j(14), { top: 'flat' });
    waves(94);
  }),
  'mage-academy': place(75, (p, m, v) => {
    for (const [x, h] of [[80, 65], [51, 44], [112, 53], [25, 29], [142, 33]]) m.tower(x, 96, 15, h + p.j(6), { ...blue, slits: 2, rh: 22 });
    m.house(48, 108, 67, 28, 20, v ? slate : blue);
    if (v) m.tower(122, 108, 14, 36, { ...blue, rh: 19 });
    p.oval(88, 83, 9, 9, C.gold);
    p.curve('M88 76l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z', C.paper, 1);
  }),
  'tree-city': place(78, (p, m, v) => {
    for (const [x, y] of [[87, 29], [42, 53], [130, 57]]) {
      p.curve(`M${x - 17} 110q18 -21 9 ${y - 110}h16q-8 48 10 ${110 - y}Z`, C.wood);
      for (let i = 0; i < 7; i++) p.oval(x + p.j(21), y + p.j(10), 17 + p.j(5), 13, i % 2 ? C.leaf : C.fir);
      m.tower(x, y + 38, 13, 19, { ...(v ? blue : straw), rh: 21, flag: v && x === 87 });
      p.line([[x - 17, y + 40], [x + 17, y + 40]], 3);
    }
    p.curve('M40 89Q72 93 88 64Q110 94 139 92', 'none', 3);
  }),
  'underground-city': place(54, (p, m, v, { peaks }) => {
    peaks(false);
    p.curve('M11 111L34 64 69 45 98 38 148 62 163 111Z', C.stoneShade);
    p.curve('M48 110V72L86 42 126 72V110Z', C.stone, 3);
    p.curve('M61 110V76L86 55 112 76V110Z', INK);
    for (const x of [37, 135]) m.tower(x, 110, 14, 39, { top: 'flat' });
    for (const x of [58, 86, 114]) p.curve(`M${x} 58l5 6-5 6-5-6Z`, v ? C.gold : C.sea);
    for (let i = 0; i < 4; i++) p.line([[66 - i * 3, 98 + 5 * i], [106 + i * 3, 98 + 5 * i]], 3, C.mid);
  }),
};
