import { execFileSync } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { rng } from './pen.mjs';

// Ground textures, 512 by 512, that repeat without a seam.

export const SIZE = 512;

/** Smooth noise that repeats every `n` cells of the picture's side, 0 … 1. */
function periodic(n, seed) {
  const r = rng(seed);
  const g = Float32Array.from({ length: n * n }, r);
  return (x, y) => {
    const u = (x / SIZE) * n;
    const v = (y / SIZE) * n;
    const i = Math.floor(u);
    const k = Math.floor(v);
    const s = (t) => t * t * (3 - 2 * t);
    const a = s(u - i);
    const b = s(v - k);
    const at = (p, q) => g[(((q % n) + n) % n) * n + (((p % n) + n) % n)];
    return (at(i, k) * (1 - a) + at(i + 1, k) * a) * (1 - b) + (at(i, k + 1) * (1 - a) + at(i + 1, k + 1) * a) * b;
  };
}
const fbm = (seed, from, octaves, gain = 0.55) => {
  const ns = Array.from({ length: octaves }, (_, o) => periodic(from * 2 ** o, seed + o * 31));
  return (x, y) => {
    let s = 0;
    let w = 1;
    let t = 0;
    for (const n of ns) {
      s += w * n(x, y);
      t += w;
      w *= gain;
    }
    return s / t;
  };
};

class Sheet {
  constructor(color) {
    this.px = new Float32Array(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) this.px.set(color, i * 3);
  }
  each(f) {
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const k = (y * SIZE + x) * 3;
      f(x, y, this.px, k);
    }
    return this;
  }
  /** Lighter and darker by a noise about its middle. */
  mottle(n, amount) {
    return this.each((x, y, p, k) => {
      const m = 1 + (n(x, y) - 0.5) * 2 * amount;
      p[k] *= m;
      p[k + 1] *= m;
      p[k + 2] *= m;
    });
  }
  /** Towards a colour where a noise is high. */
  wash(n, color, from, to, amount) {
    return this.each((x, y, p, k) => {
      const t = Math.min(1, Math.max(0, (n(x, y) - from) / (to - from))) * amount;
      for (let c = 0; c < 3; c++) p[k + c] += (color[c] - p[k + c]) * t;
    });
  }
  /** A line of the pen, going round the edges. */
  line(pts, w, color, alpha) {
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, ay] = pts[s];
      const [bx, by] = pts[s + 1];
      const ex = bx - ax;
      const ey = by - ay;
      const ll = ex * ex + ey * ey || 1;
      for (let y = Math.floor(Math.min(ay, by) - w - 1); y <= Math.max(ay, by) + w + 1; y++)
        for (let x = Math.floor(Math.min(ax, bx) - w - 1); x <= Math.max(ax, bx) + w + 1; x++) {
          const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / ll));
          const d = Math.hypot(x - ax - ex * t, y - ay - ey * t);
          const a = Math.max(0, Math.min(1, w / 2 + 0.6 - d)) * alpha;
          if (a <= 0) continue;
          const k = ((((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)) * 3;
          for (let c = 0; c < 3; c++) this.px[k + c] += (color[c] - this.px[k + c]) * a;
        }
    }
    return this;
  }
  png() {
    const raw = Buffer.alloc(SIZE * (SIZE * 3 + 1));
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE * 3; x++) raw[y * (SIZE * 3 + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(this.px[y * SIZE * 3 + x])));
    const table = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc = (b) => {
      let c = 0xffffffff;
      for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (name, data) => {
      const b = Buffer.concat([Buffer.from(name), data]);
      const o = Buffer.alloc(b.length + 8);
      o.writeUInt32BE(data.length, 0);
      b.copy(o, 4);
      o.writeUInt32BE(crc(b), b.length + 4);
      return o;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(SIZE, 0);
    head.writeUInt32BE(SIZE, 4);
    head.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
}

/** Marks set about evenly over the sheet, each by its place. */
function strew(seed, n, draw) {
  const r = rng(seed);
  const side = Math.round(Math.sqrt(n));
  const s = SIZE / side;
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) draw((i + 0.15 + 0.7 * r()) * s, (j + 0.15 + 0.7 * r()) * s, r);
}

const tuft = (sheet, x, y, r, h, color, alpha, w = 1.3) => {
  for (const d of [-1, 0, 1]) sheet.line([[x + d * 1.8, y], [x + d * 1.8 + d * h * 0.28 + (r() - 0.5) * 2, y - h * (d ? 0.75 : 1)]], w, color, alpha);
};

const DRAW = {
  paper: () => {
    const s = new Sheet([238, 222, 180]);
    s.wash(fbm(3, 3, 4), [214, 186, 132], 0.46, 0.78, 0.55).wash(fbm(9, 5, 4), [248, 238, 208], 0.5, 0.8, 0.6).mottle(fbm(5, 32, 4, 0.8), 0.06);
    const r = rng(77);
    for (let i = 0; i < 420; i++) {
      const x = r() * SIZE;
      const y = r() * SIZE;
      const a = r() * Math.PI;
      const l = 5 + r() * 16;
      s.line([[x, y], [x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 + r() * 3], [x + Math.cos(a) * l, y + Math.sin(a) * l]], 0.7, r() < 0.5 ? [150, 116, 70] : [255, 248, 226], 0.16);
    }
    return s;
  },
  sea: () => {
    const s = new Sheet([139, 172, 162]);
    s.wash(fbm(21, 3, 4), [108, 148, 145], 0.42, 0.78, 0.75).wash(fbm(25, 4, 4), [178, 196, 176], 0.52, 0.85, 0.55).mottle(fbm(27, 32, 4, 0.8), 0.045);
    strew(8, 150, (x, y, r) => {
      const l = 12 + r() * 30;
      const p = [];
      for (let k = 0; k <= 8; k++) p.push([x + (l * k) / 8, y + Math.sin(k * 1.25 + r()) * 1.1]);
      s.line(p, 1, [66, 106, 106], 0.2 + r() * 0.2);
      if (r() < 0.35) s.line(p.slice(2, 7).map(([a, b]) => [a + 3, b + 4.5]), 0.9, [66, 106, 106], 0.22);
    });
    return s;
  },
  grass: () => {
    const s = new Sheet([186, 187, 116]);
    s.wash(fbm(31, 4, 4), [150, 160, 88], 0.4, 0.75, 0.75).wash(fbm(33, 5, 4), [214, 204, 140], 0.52, 0.8, 0.6).mottle(fbm(35, 40, 3, 0.8), 0.06);
    strew(12, 330, (x, y, r) => tuft(s, x, y, r, 6 + r() * 4, [98, 104, 52], 0.42));
    return s;
  },
  forest: () => {
    const s = new Sheet([146, 148, 88]);
    s.wash(fbm(41, 5, 4), [108, 114, 64], 0.4, 0.72, 0.8).wash(fbm(43, 6, 4), [172, 146, 92], 0.55, 0.82, 0.55).mottle(fbm(45, 40, 3, 0.8), 0.09);
    strew(14, 420, (x, y, r) => {
      const a = r() * Math.PI * 2;
      s.line([[x, y], [x + Math.cos(a) * 4, y + Math.sin(a) * 3]], 1.6, r() < 0.5 ? [84, 84, 44] : [150, 112, 62], 0.45);
    });
    return s;
  },
  sand: () => {
    const s = new Sheet([232, 203, 142]);
    s.wash(fbm(51, 3, 4), [214, 176, 112], 0.42, 0.78, 0.65).mottle(fbm(53, 64, 2, 0.9), 0.05);
    strew(16, 70, (x, y, r) => {
      const l = 26 + r() * 36;
      const p = [];
      for (let k = 0; k <= 8; k++) p.push([x + (l * k) / 8, y - Math.sin((k / 8) * Math.PI) * (5 + r() * 2)]);
      s.line(p, 1.2, [168, 124, 68], 0.42);
    });
    strew(18, 800, (x, y, r) => s.line([[x, y], [x + 1, y]], 1.2, [150, 112, 62], 0.2 + r() * 0.3));
    return s;
  },
  swamp: () => {
    const s = new Sheet([154, 160, 118]);
    s.wash(fbm(61, 5, 4), [112, 138, 122], 0.48, 0.62, 0.85).wash(fbm(63, 6, 4), [128, 122, 74], 0.55, 0.8, 0.6).mottle(fbm(65, 40, 3, 0.8), 0.07);
    strew(20, 130, (x, y, r) => {
      const l = 14 + r() * 20;
      s.line([[x, y], [x + l, y]], 1.2, [62, 86, 78], 0.5);
      if (r() < 0.6) s.line([[x + l * 0.2, y + 4], [x + l * 0.8, y + 4]], 1.1, [62, 86, 78], 0.4);
      tuft(s, x + l * 0.5, y, r, 9 + r() * 4, [74, 78, 42], 0.6, 1.4);
    });
    return s;
  },
  rock: () => {
    const s = new Sheet([190, 176, 146]);
    s.wash(fbm(71, 5, 5), [146, 130, 104], 0.44, 0.72, 0.8).wash(fbm(73, 7, 4), [216, 204, 176], 0.54, 0.8, 0.7).mottle(fbm(75, 40, 3, 0.8), 0.09);
    strew(22, 190, (x, y, r) => {
      const n = 2 + Math.floor(r() * 3);
      const l = 8 + r() * 9;
      for (let k = 0; k < n; k++) s.line([[x + k * 4, y - k], [x + k * 4 + l * 0.6, y + l - k]], 1.2, [96, 78, 54], 0.5);
      if (r() < 0.5) s.line([[x - 3, y + 1], [x + 4, y - 4], [x + n * 4 + 3, y - 3]], 1.4, [96, 78, 54], 0.55);
    });
    return s;
  },
  snow: () => {
    const s = new Sheet([244, 242, 232]);
    s.wash(fbm(81, 3, 4), [204, 214, 214], 0.45, 0.78, 0.8).mottle(fbm(83, 40, 3, 0.8), 0.025);
    strew(24, 60, (x, y, r) => {
      const l = 22 + r() * 34;
      const p = [];
      for (let k = 0; k <= 7; k++) p.push([x + (l * k) / 7, y + Math.sin((k / 7) * Math.PI) * 4]);
      s.line(p, 1.1, [140, 158, 164], 0.4);
    });
    return s;
  },
  soil: () => {
    const s = new Sheet([160, 126, 82]);
    s.wash(fbm(91, 5, 4), [124, 92, 56], 0.42, 0.75, 0.75).mottle(fbm(93, 48, 3, 0.85), 0.12);
    strew(26, 520, (x, y, r) => s.line([[x, y], [x + 2 + r() * 3, y + r()]], 1.5, r() < 0.5 ? [98, 70, 40] : [186, 152, 104], 0.5));
    return s;
  },
  steppe: () => {
    const s = new Sheet([216, 194, 128]);
    s.wash(fbm(101, 4, 4), [190, 166, 94], 0.42, 0.75, 0.7).wash(fbm(103, 5, 4), [232, 214, 158], 0.52, 0.8, 0.6).mottle(fbm(105, 40, 3, 0.8), 0.055);
    strew(28, 210, (x, y, r) => tuft(s, x, y, r, 7 + r() * 5, [138, 106, 52], 0.5));
    return s;
  },
  wasteland: () => {
    const s = new Sheet([150, 128, 112]);
    s.wash(fbm(111, 5, 4), [108, 88, 80], 0.4, 0.75, 0.8).mottle(fbm(113, 40, 3, 0.8), 0.1);
    strew(30, 110, (x, y, r) => {
      let a = r() * Math.PI * 2;
      const p = [[x, y]];
      for (let k = 0; k < 5; k++) {
        a += (r() - 0.5) * 1.5;
        p.push([p[k][0] + Math.cos(a) * 8, p[k][1] + Math.sin(a) * 8]);
      }
      s.line(p, 1.4, [62, 46, 42], 0.65);
    });
    return s;
  },
  // (a paved street's stones, seen from near: eight metres to a side)
  cobble: () => {
    const s = new Sheet([206, 186, 146]);
    s.mottle(fbm(121, 24, 3, 0.8), 0.09);
    const r = rng(122);
    const n = 26;
    const c = SIZE / n;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5 + (j % 2) * 0.5 + (r() - 0.5) * 0.16) * c;
        const y = (j + 0.5 + (r() - 0.5) * 0.14) * c;
        const a = c * (0.4 + r() * 0.07);
        const b = c * (0.37 + r() * 0.06);
        const tone = r();
        s.line([[x - a * 0.3, y], [x + a * 0.3, y]], b * 1.5, tone < 0.3 ? [224, 208, 170] : tone < 0.6 ? [188, 168, 130] : [208, 190, 152], 0.75);
        const o = [];
        for (let k = 0; k <= 8; k++) o.push([x + Math.cos((k / 8) * Math.PI * 2) * a, y + Math.sin((k / 8) * Math.PI * 2) * b]);
        s.line(o, 1.5, [116, 92, 62], 0.6);
      }
    return s;
  },
  // (a road's beaten earth, as broad)
  track: () => {
    const s = new Sheet([220, 196, 147]);
    s.wash(fbm(131, 6, 4), [190, 160, 108], 0.45, 0.78, 0.7).mottle(fbm(133, 48, 3, 0.85), 0.07);
    strew(32, 500, (x, y, r) => {
      const w = 1.4 + r() * 3;
      s.line([[x, y], [x + r() * 2, y]], w + 1.4, [128, 98, 62], 0.4);
      s.line([[x - 0.4, y - 0.5], [x + r() * 2, y - 0.5]], w, [236, 218, 178], 0.75);
    });
    return s;
  },
  // (pale sand with the sea's marks on it: lines of wrack, shells)
  beach: () => {
    const s = new Sheet([243, 224, 178]);
    s.wash(fbm(141, 3, 4), [228, 200, 146], 0.44, 0.78, 0.6).wash(fbm(143, 5, 4), [252, 241, 212], 0.5, 0.8, 0.7).mottle(fbm(145, 64, 2, 0.9), 0.045);
    strew(34, 1100, (x, y, r) => s.line([[x, y], [x + 0.8, y]], 1.1, r() < 0.7 ? [176, 140, 88] : [255, 251, 236], 0.25 + r() * 0.35));
    strew(36, 46, (x, y, r) => {
      const l = 24 + r() * 40;
      const p = [];
      for (let k = 0; k <= 8; k++) p.push([x + (l * k) / 8, y + Math.sin(k * 1.1 + r() * 0.8) * 2.2]);
      s.line(p, 1, [190, 150, 96], 0.32);
    });
    strew(38, 40, (x, y, r) => {
      const c = r() < 0.5 ? [214, 138, 110] : [250, 244, 228];
      for (const d of [-2, 0, 2]) s.line([[x, y], [x + d, y - 3.4]], 1.5, c, 0.8);
      s.line([[x - 3, y - 3.6], [x, y + 0.6], [x + 3, y - 3.6]], 0.8, [140, 104, 70], 0.55);
    });
    return s;
  },
  shingle: () => {
    const s = new Sheet([196, 186, 162]);
    s.mottle(fbm(151, 6, 4), 0.08);
    const tones = [[222, 212, 188], [176, 166, 146], [150, 142, 128], [206, 188, 156], [186, 170, 146]];
    strew(40, 900, (x, y, r) => {
      const w = 4 + r() * 7;
      const t = tones[Math.floor(r() * tones.length)];
      s.line([[x, y + 0.9], [x + w * 0.5, y + 0.9]], w + 1.6, [104, 92, 74], 0.55);
      s.line([[x, y], [x + w * 0.5, y]], w, t, 0.95);
      s.line([[x - w * 0.1, y - w * 0.22], [x + w * 0.3, y - w * 0.22]], w * 0.25, [244, 236, 214], 0.5);
    });
    return s;
  },
  // (a rock face looked down upon: ledge under ledge)
  cliff: () => {
    const s = new Sheet([186, 168, 136]);
    s.wash(fbm(161, 4, 5), [132, 114, 88], 0.42, 0.72, 0.85).wash(fbm(163, 6, 4), [222, 208, 176], 0.52, 0.78, 0.75).mottle(fbm(165, 40, 3, 0.8), 0.08);
    strew(42, 90, (x, y, r) => {
      const l = 30 + r() * 44;
      const p = [];
      for (let k = 0; k <= 6; k++) p.push([x + (l * k) / 6, y + (r() - 0.5) * 7]);
      s.line(p, 2, [84, 66, 46], 0.6);
      for (let k = 0; k < 7; k++) {
        const q = p[k];
        const d = 6 + r() * 12;
        s.line([[q[0], q[1] + 1], [q[0] + (r() - 0.5) * 3, q[1] + d]], 1.2, [84, 66, 46], 0.45);
      }
      s.line(p.map(([a, b]) => [a, b - 2.2]), 1.6, [240, 228, 198], 0.55);
    });
    return s;
  },
  jungle: () => {
    const s = new Sheet([104, 124, 70]);
    s.wash(fbm(171, 5, 4), [70, 92, 50], 0.4, 0.72, 0.85).wash(fbm(173, 6, 4), [142, 152, 84], 0.55, 0.8, 0.6).mottle(fbm(175, 40, 3, 0.8), 0.1);
    strew(44, 420, (x, y, r) => {
      const a = r() * Math.PI * 2;
      const [c, d] = [Math.cos(a), Math.sin(a)];
      const l = 6 + r() * 5;
      s.line([[x, y], [x + c * l, y + d * l]], 3.4, r() < 0.5 ? [78, 104, 52] : [134, 148, 78], 0.6);
      s.line([[x, y], [x + c * l, y + d * l]], 0.9, [46, 60, 34], 0.6);
    });
    return s;
  },
  // (a black crust, and the fire in its cracks)
  lava: () => {
    const s = new Sheet([74, 62, 58]);
    s.wash(fbm(181, 5, 4), [48, 40, 40], 0.42, 0.75, 0.8).mottle(fbm(183, 40, 3, 0.8), 0.14);
    const r = rng(184);
    const n = 9;
    const c = SIZE / n;
    const g = Array.from({ length: n * n }, () => [r() * 0.8 - 0.4, r() * 0.8 - 0.4, r()]);
    const at = (i, j) => {
      const q = g[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
      return [(i + 0.5 + q[0]) * c, (j + 0.5 + q[1]) * c, q[2]];
    };
    // (cracks run where two plates are as near as one another)
    s.each((x, y, p, k) => {
      let [a, b] = [1e9, 1e9];
      const [ci, cj] = [Math.floor(x / c), Math.floor(y / c)];
      for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) {
        const q = at(i, j);
        const d = Math.hypot(x - q[0], y - q[1]);
        if (d < a) [a, b] = [d, a];
        else if (d < b) b = d;
      }
      const e = b - a;
      const glow = Math.max(0, 1 - e / 9);
      const core = Math.max(0, 1 - e / 2.6);
      const to = (q, col, t) => (p[k + q] += (col[q] - p[k + q]) * t);
      for (let q = 0; q < 3; q++) {
        to(q, [196, 74, 34], glow * glow * 0.85);
        to(q, [250, 190, 92], core * 0.95);
      }
    });
    return s;
  },
  ash: () => {
    const s = new Sheet([136, 130, 124]);
    s.wash(fbm(191, 4, 4), [104, 98, 94], 0.42, 0.76, 0.75).wash(fbm(193, 5, 4), [170, 164, 154], 0.54, 0.82, 0.5).mottle(fbm(195, 64, 2, 0.9), 0.08);
    strew(46, 620, (x, y, r) => s.line([[x, y], [x + 1 + r() * 2, y]], 1.6, r() < 0.6 ? [66, 60, 58] : [196, 190, 180], 0.45));
    strew(48, 50, (x, y, r) => {
      const l = 20 + r() * 34;
      s.line([[x, y], [x + l * 0.5, y - 3], [x + l, y]], 1.1, [82, 76, 72], 0.4);
    });
    return s;
  },
  ice: () => {
    const s = new Sheet([204, 226, 230]);
    s.wash(fbm(201, 3, 4), [166, 200, 212], 0.42, 0.78, 0.8).wash(fbm(203, 4, 4), [240, 248, 248], 0.52, 0.8, 0.75).mottle(fbm(205, 40, 3, 0.8), 0.02);
    strew(50, 46, (x, y, r) => {
      let a = r() * Math.PI * 2;
      const p = [[x, y]];
      for (let k = 0; k < 6; k++) {
        a += (r() - 0.5) * 0.9;
        p.push([p[k][0] + Math.cos(a) * 13, p[k][1] + Math.sin(a) * 13]);
      }
      s.line(p, 1.5, [112, 152, 170], 0.6);
      s.line(p.map(([u, v]) => [u + 1.6, v + 1.6]), 1.2, [250, 254, 254], 0.7);
      const m = p[3];
      s.line([m, [m[0] + Math.cos(a + 1.3) * 18, m[1] + Math.sin(a + 1.3) * 18]], 1.1, [112, 152, 170], 0.5);
    });
    return s;
  },
  // (dust of an airless world, with small pits)
  dust: () => {
    const s = new Sheet([188, 172, 148]);
    s.wash(fbm(211, 3, 4), [158, 140, 116], 0.42, 0.78, 0.7).wash(fbm(213, 5, 4), [212, 198, 172], 0.52, 0.8, 0.6).mottle(fbm(215, 48, 3, 0.85), 0.07);
    strew(52, 64, (x, y, r) => {
      const a = 3 + r() * r() * 16;
      const o = (g, f, t, dy = 0) => {
        const p = [];
        for (let k = 0; k <= 14; k++) {
          const q = f + ((t - f) * k) / 14;
          p.push([x + Math.cos(q) * a * g, y + dy + Math.sin(q) * a * 0.82 * g]);
        }
        return p;
      };
      s.line([[x - a * 0.2, y], [x + a * 0.2, y]], a * 1.3, [140, 122, 98], 0.6);
      s.line(o(1, Math.PI * 0.85, Math.PI * 1.75), 2, [92, 74, 54], 0.7);
      s.line(o(1.04, -0.35, Math.PI * 0.8), 1.8, [238, 226, 200], 0.8);
      s.line(o(1, 0, Math.PI * 2), 0.8, [92, 74, 54], 0.4);
    });
    return s;
  },
  moss: () => {
    const s = new Sheet([132, 130, 128]);
    s.wash(fbm(221, 4, 4), [98, 102, 112], 0.42, 0.74, 0.8).wash(fbm(223, 6, 4), [158, 146, 122], 0.54, 0.8, 0.65).mottle(fbm(225, 40, 3, 0.8), 0.09);
    strew(54, 260, (x, y, r) => {
      const a = 2 + r() * 4.5;
      s.line([[x, y], [x + 0.1, y]], a * 2 + 1.4, [58, 56, 68], 0.4);
      s.line([[x, y], [x + 0.1, y]], a * 2, r() < 0.6 ? [112, 116, 128] : [176, 148, 168], 0.7);
      s.line([[x - a * 0.3, y - a * 0.3], [x, y - a * 0.4]], a * 0.5, [216, 208, 206], 0.45);
    });
    return s;
  },
  salt: () => {
    const s = new Sheet([240, 232, 214]);
    s.wash(fbm(231, 3, 4), [222, 208, 184], 0.44, 0.78, 0.7).mottle(fbm(233, 48, 3, 0.85), 0.025);
    const r = rng(234);
    const n = 10;
    const c = SIZE / n;
    const g = Array.from({ length: n * n }, () => [(r() - 0.5) * 0.6, (r() - 0.5) * 0.6]);
    const at = (i, j) => {
      const q = g[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
      return [(i + 0.5 * (j % 2 ? 1 : 0) + q[0]) * c, (j + q[1]) * c];
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = at(i, j);
      for (const [u, v] of j % 2 ? [[1, 0], [1, 1]] : [[1, 0], [0, 1]]) {
        const b = at(i + u, j + v);
        s.line([a, [(a[0] + b[0]) / 2 + (r() - 0.5) * 6, (a[1] + b[1]) / 2 + (r() - 0.5) * 6], b], 1.6, [176, 156, 124], 0.5);
      }
    }
    return s;
  },
};

/** Draw every texture into a folder as JPEG. */
export function textures(dir) {
  const files = {};
  for (const [id, draw] of Object.entries(DRAW)) {
    const png = `${dir}/${id}.png`;
    writeFileSync(png, draw().png());
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', png, '--out', `${dir}/${id}.jpg`], { stdio: 'ignore' });
    unlinkSync(png);
    files[id] = `textures/${id}.jpg`;
  }
  return files;
}
