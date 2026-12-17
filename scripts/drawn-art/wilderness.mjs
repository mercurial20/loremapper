import { C, INK } from './pen.mjs';
import { plate } from './plate.mjs';

function plant(height, draw) {
  return ['plants', 3, height, (seed, v) => {
    const p = plate(seed);
    p.ground(61, 123, 32);
    draw(p, v);
    return p.finish(124, 132, 123);
  }];
}

function crown(p, v, light, shade, magic = false) {
  const bend = (v - 1) * 10;
  p.curve(`M47 124Q65 109 ${49 + bend} 51L${69 + bend} 51Q54 103 76 124L61 119Z`, C.wood);
  p.curve('M54 120Q63 107 58 81M64 112L62 97', 'none', 1);
  const bough = (x, y, r) => {
    p.curve(`M60 98Q${x} 83 ${x} ${y}`, 'none', 4, C.woodShade);
    const edge = Array.from({ length: 36 }, (_, i) => {
      const a = Math.PI * i / 18;
      const d = r * (0.88 + p.j(0.14));
      return [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9];
    });
    p.shape(edge, light, 1.8);
    p.fill([...edge.slice(0, 16), [x - 3, y + r * 0.3], [x + r * 0.35, y + 2], [x + r * 0.58, y - r * 0.45]], shade, 0.76);
    for (let i = 0; i < 19; i++) {
      const u = x + p.j(r * 0.59);
      const t = y + p.j(r * 0.52);
      p.line([[u - 2, t - 1], [u, t + 2], [u + 3, t - 2]], 1.1, i % 3 ? shade : C.paper);
    }
    if (magic) for (let k = 0; k < 5; k++) {
      const u = x + p.j(r * 0.6);
      p.line([[u, y + 5], [u, y + r * 1.17]], 0.9, C.gold);
      p.oval(u, y + r * 1.17, 2, 3, C.snow, 0.7);
    }
  };
  bough(32, 59 + p.j(10), 29);
  bough(88, 55 + p.j(12), 31);
  bough(60 + bend, 34, 32);
  bough(55 + p.j(8), 61, 23);
}

function fronds(p, v, fern) {
  for (let i = -5; i <= 5; i++) {
    const x = 62 + i * 10 + p.j(4);
    const y = 23 + Math.abs(i) * 14 + p.j(7) + v;
    const side = i < 0 ? -1 : 1;
    if (!fern) {
      p.curve(`M62 124Q${x - side * 24} 94 ${x} ${y}Q${x + side * 4} 108 62 124`, i % 2 ? C.sea : C.fir);
      p.line([[62, 119], [x, y + 8]], 1.2, C.light);
      continue;
    }
    const stem = (t) => [62 + t * (x - 62), (1 - t) ** 2 * 124 + 2 * (1 - t) * t * (y - 26) + t * t * y];
    p.line(Array.from({ length: 18 }, (_, k) => stem(k / 17)), 2.6, C.firShade);
    for (let k = 4; k < 16; k++) for (const s of [-1, 1]) {
      const [u, z] = stem(k / 16);
      const l = Math.sin(Math.PI * k / 16) * 9;
      p.shape([[u, z], [u + s * l, z - 6 + s * i], stem((k + 1) / 16)], i % 2 ? C.leaf : C.fir, 0.7);
    }
  }
}

function rock(height, draw, flat = false) {
  return ['land', 3, height, (seed, i) => {
    const p = plate(seed);
    const x = 80 + p.j(14);
    p.ground(80, 103, 67);
    draw(p, x, i);
    return p.finish(160, 116, 103);
  }, flat];
}

function scarps(p, ridge, foot, light = C.stone, shade = C.stoneShade) {
  p.shape([...ridge, ...foot.slice().reverse()], light);
  for (let i = 1; i < ridge.length; i++) {
    const [x, y] = ridge[i];
    const [u, z] = foot[i];
    p.fill([ridge[i - 1], [x, y], [u, z], foot[i - 1]], shade, i % 2 ? 0.68 : 0.19);
    p.line([[x, y], [x + p.j(6), y + (z - y) * 0.43], [u, z]], 1.3);
    for (let j = 1; j < 6; j++) {
      const t = j / 8;
      const a = x + t * (u - x);
      const b = y + t * (z - y);
      p.line([[a - 5, b + 5], [a, b]], 0.9, C.deep);
    }
  }
}

export const wilderness = {
  bamboo: plant(13, (p, v) => {
    for (let i = -2; i <= 2; i++) {
      const h = 93 + p.j(18);
      const x = 62 + i * 7;
      const lean = i * 10 + p.j(5) + v;
      const end = (k) => [x + lean * k / 7, 123 - h * k / 7];
      p.line([end(0), end(7)], 6, INK);
      p.line([end(0), end(7)], 4, C.leaf);
      for (let k = 1; k <= 7; k++) {
        const [a, y] = end(k);
        p.line([[a - 3, y], [a + 3, y]], 1.5);
        if (k < 3) continue;
        const s = k % 2 ? 1 : -1;
        for (const t of [-6, 6]) p.curve(`M${a} ${y}q${12 * s} -15 ${20 * s} ${t}q${-8 * s} -7 ${-20 * s} ${-t}`, C.fir, 1);
      }
    }
  }),
  maple: plant(14, (p, v) => crown(p, v, C.autumn, C.redShade)),
  chestnut: plant(18, (p, v) => {
    crown(p, v, C.leaf, C.firShade);
    for (let i = 0; i < 13; i++) p.oval(62 + p.j(37), 54 + p.j(20), 1.7, 5, C.light, 0.7);
  }),
  saxaul: plant(4, (p, v) => {
    for (let k = 0; k < 10; k++) {
      const x = p.range(14, 111);
      const y = p.range(25, 82);
      const a = 63 + p.j(17);
      p.line([[58 + v, 123], [a, 96], [x, y + 22], [x, y]], 3.6, C.woodShade);
      for (let i = 0; i < 20; i++) p.line([[x, y + 15], [x + p.j(10), y + p.j(14)]], 1.4, i % 2 ? C.leafShade : C.straw);
    }
  }),
  juniper: plant(6, (p, v) => {
    for (const x of [40, 85, 60 + v * 3]) {
      const y = x === 40 || x === 85 ? 46 + p.j(12) : 10 + p.j(6);
      const pts = [[x, y]];
      for (let i = 1; i <= 15; i++) {
        const r = (i % 2 ? 7 : 14) + i * 0.55 + p.j(3);
        const z = y + i * (119 - y) / 15;
        pts.unshift([x - r, z]);
        pts.push([x + r, z]);
      }
      p.shape(pts, C.fir);
      p.fill([[x, 119], ...pts.slice(15)], C.firShade, 0.77);
      for (let i = 0; i < 10; i++) p.oval(x + p.j(10), 85 + p.j(27), 1.4, 1.5, C.slate, 0.6);
    }
  }),
  agave: plant(1.6, (p, v) => fronds(p, v, false)),
  'tree-fern': plant(9, (p, v) => fronds(p, v, true)),
  'lantern-tree': plant(21, (p, v) => crown(p, v, C.sea, C.slateShade, true)),

  mesa: rock(230, (p, x, i) => {
    const y = 24 + 8 * i;
    const ridge = [[27, y], [x - 15, y + 4], [x, y + 1], [x + 21, y + 5], [131, y]];
    scarps(p, ridge, [[7, 101], [42, 104], [x, 100], [114, 105], [153, 100]], C.mid, C.autumnShade);
    p.shape([...ridge, [117, y - 11], [x, y - 12], [45, y - 7]], C.straw);
  }),
  'rock-arch': rock(37, (p, x, i) => {
    const y = 17 + 5 * i;
    p.shape([[5, 102], [23, 43], [x - 17, y], [x, y - 6], [136, 31], [151, 104], [109, 102], [101, 61], [x, 47], [58, 62], [44, 103]], C.stone);
    p.shape([[46, 102], [58, 62], [x, 47], [101, 61], [111, 102], [124, 101], [112, 53], [x, 34], [49, 53]], C.stoneShade);
    for (let j = 0; j < 8; j++) p.line([[123, 35 + j * 7], [115, 45 + j * 7]], 1.1);
  }),
  glacier: rock(540, (p, x, i) => {
    const ridge = [[13, 51], [34, 37], [48, 54], [x, 22 + i * 8], [93, 51], [120, 31], [149, 54]];
    scarps(p, ridge, ridge.map(([a]) => [a + p.j(8), 94 + p.j(9)]), C.snow, C.sea);
    p.shape([...ridge, [108, 15], [x, 10], [27, 25]], C.snow);
  }),
  cave: rock(16, (p, x, i) => {
    const ridge = [[8, 98], [21, 53], [x - 20, 21 + i * 6], [x, 15], [134, 47], [151, 97]];
    p.shape([...ridge, [82, 103]], C.stone);
    p.fill([[x, 15], [134, 47], [151, 97], [100, 100], [83, 68]], C.stoneShade);
    p.curve(`M31 100Q${x} ${-16 + i * 10} 122 99Z`, INK);
    for (let k = 0; k < 5; k++) p.shape([[48 + k * 13, 51], [54 + k * 13, 65 + p.j(12)], [60 + k * 13, 51]], C.stone, 1);
    for (let k = 0; k < 12; k++) p.oval(p.range(22, 138), 101 + p.j(4), p.range(3, 7), p.range(2, 6), C.stone);
  }),
  canyon: rock(190, (p, x, i) => {
    p.curve(`M60 15L${x} 55 49 109H99L124 58 93 15Z`, C.deep);
    for (const side of [-1, 1]) {
      const edge = [[x + side * 39, 12], [100 + side * 36, 31], [66 + side * 41, 54], [75 + side * 50, 77]];
      scarps(p, edge, edge.map(([u, y]) => [u - side * (19 + i * 3), y + 27]), C.autumn, C.redShade);
    }
    p.curve('M81 13L101 54 66 82 74 108', 'none', 3, C.sea);
  }, true),
  sinkhole: rock(50, (p, x, i) => {
    p.oval(80, 61, 71, 45, C.mid);
    for (let j = 0; j < 26; j++) {
      const a = j * Math.PI / 13;
      p.line([[80 + 70 * Math.cos(a), 61 + 44 * Math.sin(a)], [x + 39 * Math.cos(a), 75 + 23 * Math.sin(a)]], 1.7);
    }
    p.oval(x, 73, 42, 24 + i * 2, INK);
    p.oval(x, 84, 33, 9, C.slateShade, 0);
  }, true),
  'ice-spire': rock(95, (p, x, i) => {
    for (const [u, y] of [[x, 6], [43, 43], [117, 30 + i * 7], [76, 55]]) {
      const tip = [u + p.j(21), y];
      p.shape([[u - 24, 100], tip, [u + 23, 104]], C.snow);
      p.fill([tip, [u + 23, 104], [u - 8, 103]], C.sea, 0.6);
      p.line([[u - 8, 97], tip], 0.9, C.slate);
    }
  }),
  'floating-island': rock(90, (p, x, i) => {
    const ridge = [[15, 32], [42, 39], [x, 44], [106, 43], [146, 33]];
    scarps(p, ridge, [[42, 60], [54, 84], [x, 93], [97, 70], [119, 62]]);
    p.shape([...ridge, [118, 17], [x, 11], [38, 21]], C.leaf);
    for (let j = 0; j < 6; j++) {
      const u = 19 + j * 21;
      p.line([[u, 32 + j % 4 * 3], [u + 2, 54 + p.j(12) + i * 3]], 2, C.firShade);
    }
    p.curve('M71 22Q108 30 93 42L94 96', 'none', 4, C.sea);
  }),
};
