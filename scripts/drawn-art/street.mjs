import { C, INK } from './pen.mjs';
import { plate } from './plate.mjs';

function small(height, draw, flat = false) {
  return ['small', 2, height, (seed, v) => {
    const p = plate(seed);
    if (!flat) p.ground(50, 73, 35);
    draw(p, v);
    return p.finish(100, 80, 73);
  }, flat];
}

const post = (p, x, y, top) => {
  p.line([[x, y], [x, top]], 6);
  p.line([[x - 0.6, y], [x - 0.6, top]], 3, C.wood);
};
const hoop = (p, x, y, w, h) => {
  p.oval(x, y, w, h, 'none', 6);
  p.curve(`M${x - w} ${y}a${w} ${h} 0 1 0 ${2 * w} 0a${w} ${h} 0 1 0 ${-2 * w} 0`, 'none', 3.8, C.straw);
};

function animal(kind, height) {
  return small(height, (p, v) => {
    const horse = kind === 'horse';
    const dog = kind === 'dog';
    const goat = kind === 'goat';
    const coat = goat ? (v ? C.wood : C.snow) : dog ? (v ? C.deep : C.mid) : horse ? (v ? C.slateShade : C.autumnShade) : (v ? C.stoneShade : C.stone);
    const y = dog || goat ? 7 : 0;
    p.group(`transform="translate(0 ${y})"`, () => {
      for (const x of [26, 34, 59, 66]) {
        const step = (x % 2 ? -1 : 1) * (v ? 7 : 3);
        p.line([[x, 43], [x + step, 58], [x - step, 72 - y]], 5);
        p.line([[x, 42], [x + step, 58], [x - step * 0.6, 69 - y]], 2.9, coat);
      }
      p.curve(dog ? 'M26 39Q6 36 13 11Q15 27 29 29Z' : goat ? 'M20 39L12 26L26 33Z' : 'M29 34Q8 25 11 62L20 54Q15 37 30 42Z', C.woodShade);
      p.curve('M20 43Q17 26 35 30Q55 35 62 28L70 13L80 22Q69 61 51 54L28 51Q21 50 20 43Z', coat, 2);
      p.curve('M24 44Q40 54 59 46Q54 54 27 50Z', C.wallShade, 0);
      if (horse) p.curve('M52 31Q62 4 75 12L65 18L64 29L60 25L57 32Z', C.deep);
      if (goat) {
        p.curve('M72 16Q65 -3 55 5Q61 3 69 18ZM80 16Q75 0 66 4L76 18Z', C.light);
        p.curve('M78 31L79 45L86 30Z', coat);
      } else if (kind === 'donkey') p.curve('M68 19L57 4Q62 1 73 15L72 3Q78 2 79 20Z', coat);
      else p.curve('M67 17L65 6L76 15L80 7L82 21Z', coat);
      p.curve(horse || kind === 'donkey' ? 'M67 19Q74 10 81 16L93 32L87 37L70 28' : 'M65 21Q74 9 82 18L94 24Q93 34 75 31L70 28', coat);
      if (dog) p.curve('M71 16Q60 13 64 31L72 25Z', C.woodShade);
      p.oval(78, 21, 1.6, 1.6, INK, 0);
      p.oval(90, dog || goat ? 26 : 32, 2, 1.6, INK, 0);
      if (v && !dog && !goat) {
        p.curve('M34 29L54 31L52 46L34 45Z', C.red);
        p.line([[37, 42], [50, 43]], 2, C.gold);
      }
    });
  });
}

export const street = {
  lantern: small(3.2, (p, v) => {
    post(p, 38, 74, 9);
    p.curve('M35 13H76M40 35Q42 16 60 14M67 13V25', 'none', 3);
    p.curve('M53 29L67 20 81 29L75 51H59Z', v ? C.straw : C.light);
    p.curve('M53 29H81L67 21ZM58 50H76L67 56Z', C.slate);
    p.line([[66, 30], [66, 48]], 2);
    if (v) p.curve('M33 25Q14 26 18 13T30 16', 'none', 3);
  }),
  'shop-sign': small(2.7, (p, v) => {
    post(p, 16, 74, 5);
    p.line([[10, 13], [89, 13]], 5);
    p.curve('M35 13V29M75 13V29', 'none', 3);
    p.curve(v ? 'M26 26H85V54L56 66 26 54Z' : 'M24 28Q55 17 86 28V57Q55 67 24 57Z', v ? C.red : C.firShade);
    p.curve(v ? 'M49 52Q35 46 50 37L69 32L63 50Z' : 'M42 33H64V52H42ZM64 36H71V46H65', C.straw);
  }),
  bench: small(1.1, (p, v) => {
    for (const x of [17, 70]) {
      post(p, x, 71, v ? 15 : 46);
      post(p, x + 11, 60, v ? 10 : 38);
    }
    if (v) p.shape([[18, 13], [87, 6], [87, 24], [18, 31]], C.wood);
    p.shape([[7, 48], [23, 33], [93, 27], [79, 42], [79, 51], [7, 58]], C.wood);
    p.shape([[7, 48], [23, 33], [93, 27], [79, 42]], C.mid);
    p.line([[15, 40], [85, 34]], 1.3);
  }),
  trough: small(1, (p, v) => {
    p.shape([[6, 31], [84, 31], [94, 22], [90, 57], [78, 69], [12, 69]], v ? C.stoneShade : C.wood);
    p.shape([[6, 31], [19, 17], [94, 22], [84, 37]], C.light);
    p.shape([[16, 29], [22, 21], [86, 24], [80, 33]], C.sea);
    for (const x of v ? [36, 62] : [20, 24, 68, 72]) p.line([[x, 37], [x + 1, 68]], 2);
  }),
  signpost: small(2.4, (p, v) => {
    post(p, 49, 75, 5);
    p.curve('M29 9H83L94 18 83 27H29Z', C.mid);
    p.curve('M64 32H16L5 41 16 50H64Z', v ? C.red : C.wood);
    if (v) p.curve('M37 54H73L81 61 73 68H37Z', C.straw);
    p.curve('M56 18H75M20 41H42', 'none', 2);
  }),
  awning: small(3, (p, v) => {
    if (v) p.curve('M10 62H89V73H10Z', C.wood);
    for (const x of [12, 88]) post(p, x, 74, 32);
    for (let i = 0; i < 7; i++) {
      const x = 4 + i * 12;
      p.curve(`M${x} 37l8 -29h12l-8 29q-6 16-12 0Z`, i % 2 ? C.light : v ? C.sea : C.red);
    }
    p.line([[4, 37], [88, 37]], 2);
  }),
  'fishing-net': small(2.1, (p, v) => {
    for (const x of [9, 91]) post(p, x, 73, 8);
    const at = (i, j) => [9 + i * 8.2, 12 + Math.sin(i * Math.PI / 10) * (v ? 25 : 12) + j * 5.6];
    for (let j = 0; j < 6; j++) for (let i = 0; i < 10; i++) {
      p.line([at(i, j), at(i + 1, j + 1)], 1);
      p.line([at(i + 1, j), at(i, j + 1)], 1);
    }
    for (let i = 0; i <= 10; i++) p.oval(...at(i, 0), 3.4, 2.6, C.mid);
  }),
  'coil-rope': small(0.8, (p, v) => {
    for (let i = 0; i < 5; i++) hoop(p, 46, 44 - i * 2, 36 - i * 5, 26 - i * 3);
    p.curve(v ? 'M44 36Q49 10 80 27Q97 43 77 70' : 'M42 36Q91 75 94 46', 'none', 4, C.wood);
  }, true),
  bollard: small(0.9, (p, v) => {
    p.oval(50, 65, 29, 9, C.slateShade);
    p.curve('M35 64V17H65V64Q50 72 35 64Z', v ? C.wood : C.slate);
    p.oval(50, 17, 23, 9, C.stoneShade);
    for (let j = 0; j <= v; j++) p.curve(`M33 ${40 + 8 * j}q5 15 42 2l20 11`, 'none', 6, C.straw);
  }),
  buoy: small(1.5, (p, v) => {
    p.line([[49, 48], [49, 5]], 3);
    p.curve('M49 6L78 15L49 24Z', C.red);
    p.curve(v ? 'M18 64L34 32H64L82 64Z' : 'M23 64C4 18 96 18 77 64Z', v ? C.gold : C.red);
    p.curve('M25 48Q47 55 74 48M8 66Q18 61 28 66T48 66T68 66T88 66', 'none', 4, C.snow);
    p.curve('M8 68Q18 63 28 68T48 68T68 68T88 68', 'none', 2, C.sea);
  }),
  gangplank: small(4, (p, v) => {
    p.shape([[7, 70], [56, 13], [91, 13], [47, 70]], C.wood);
    for (let i = 0; i < 9; i++) p.line([[10 + i * 5.5, 67 - i * 6.3], [48 + i * 4.85, 67 - i * 6.3]], 1.5);
    if (v) p.curve('M8 70V55L56 3V12M33 40V28', 'none', 3);
  }, true),
  horse: animal('horse', 1.9),
  donkey: animal('donkey', 1.6),
  goat: animal('goat', 1.1),
  dog: animal('dog', 0.85),
  geese: small(1.15, (p, v) => {
    for (const [x, y] of v ? [[22, 48], [50, 73], [74, 46]] : [[26, 72], [64, 53]]) {
      p.curve(`M${x - 20} ${y - 20}q26 9 24 -2t6 -20q14 0 5 10q8 45-35 12Z`, C.snow);
      p.curve(`M${x + 17} ${y - 40}l7 4-8 1Z`, C.gold, 1);
      p.oval(x + 12, y - 38, 1, 1, INK);
      p.curve(`M${x - 4} ${y - 10}v9h5`, 'none', 2);
    }
  }),
};
