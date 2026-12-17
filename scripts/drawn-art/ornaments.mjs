import { C, INK } from './pen.mjs';
import { plate } from './plate.mjs';

function mark(height, draw, w = 160, h = 120) {
  return ['marks', 1, height, (seed) => {
    const p = plate(seed);
    draw(p);
    return p.finish(w, h, h / 2);
  }];
}

function vessel(type) {
  return mark(36, (p) => {
    const long = type === 'longship';
    const junk = type === 'junk';
    const lateen = type === 'dhow';
    p.curve('M12 82Q80 105 149 79L126 106H42Z', C.wood, 2.3);
    p.curve('M23 90Q76 108 139 89M32 96Q72 112 133 96', 'none', 1.5, C.woodShade);
    if (long) p.curve('M36 99Q12 88 12 58L4 50L13 49L17 42L20 59L17 68L28 87M133 91Q154 75 150 61T141 68', C.gold, 2);
    if (junk) p.curve('M114 90V70H143V88L130 94ZM109 70L130 60L150 70Z', C.red);
    for (const [x, y, w] of long ? [[76, 12, 69]] : junk ? [[45, 34, 40], [91, 9, 52]] : [[56, 10, 70], [112, 38, 44]]) {
      p.line([[x, 92], [x, y]], 3);
      p.line([[x, y + 9], [23, 85]], 0.95);
      p.line([[x, y + 9], [135, 86]], 0.95);
      p.curve(`M${x} ${y}l-24 3 9 3-8 6 23-4Z`, C.red, 1);
      if (lateen) {
        p.shape([[x - 0.65 * w, y + 4], [x + w * 0.55, 78], [x - w * 0.24, 72]], C.light);
        p.line([[x - w * 0.7, y], [x + w * 0.64, 83]], 2.2);
        p.line([[x - 0.46 * w, y + 23], [x + 0.23 * w, 76]], 1, C.shade);
      } else if (type === 'galley') {
        const left = x - w * 0.42;
        p.curve(`M${left} ${y + 12}h${w * 0.84}l6 ${68 - y}q${-w * 0.47} -14 ${-w} 0Z`, C.paper);
        for (let i = 0; i < 4; i++) p.line([[left + 6 + i * w / 4.6, y + 14], [left + 4 + i * w / 4.2, 74]], 3.6, C.red);
      } else if (junk) {
        p.shape([[x - 0.42 * w, y + 19], [x, y + 9], [x + 0.45 * w, y + 16], [x + 0.48 * w, 62], [x - 0.49 * w, 83]], C.red);
        for (let j = 1; j < 6; j++) p.line([[x - 0.44 * w, y + 19 + (63 - y) * j / 6], [x + 0.47 * w, y + 16 + (47 - y) * j / 6]], 1.5);
      } else {
        p.curve('M41 25Q49 53 35 76Q81 67 111 76Q123 43 110 25Z', C.paper, 2);
        for (let j = 0; j < 4; j++) p.curve(`M${48 + 17 * j} 27q7 17 -1 43`, 'none', 8, C.red);
        p.line([[34, 24], [120, 24]], 3);
      }
    }
    if (type === 'galley' || long) for (let i = 0; i < 9; i++) {
      const x = 38 + i * 10;
      p.line([[x, 95], [x - 13, 114]], 2.3);
      if (long) p.oval(x, 94, 4.5, 4.5, i % 2 ? C.gold : C.red);
    }
    for (let k = 0; k < 2; k++) p.curve(`M${9 + k * 7} ${107 + k * 6}q8 5 16 0t16 0t16 0t16 0t16 0t16 0t16 0t16 0`, 'none', 1.6, C.sea);
  });
}

function shield(outline, field, device) {
  return mark(120, (p) => {
    p.curve(outline, field, 4);
    p.group('transform="translate(5 6) scale(.9)"', () => p.curve(outline, 'none', 2, C.gold));
    p.curve(device, C.gold, 2);
    p.curve('M18 24L30 13M18 32L36 14M20 38L26 32', 'none', 1.2, C.light);
  }, 100, 120);
}

function banner(type) {
  return mark(150, (p) => {
    if (type === 'tablet') {
      p.curve('M9 30L47 13H193L231 30V70L193 88H47L9 70Z', C.mid, 3);
      p.curve('M28 32L49 21H191L212 32V68L191 79H49L28 68Z', C.paper);
      for (const x of [18, 222]) p.oval(x, 50, 5, 5, C.gold);
    } else if (type === 'ornate') {
      p.oval(120, 50, 102, 40, C.straw);
      p.oval(120, 50, 95, 34, C.paper);
      for (const x of [17, 223]) for (const s of [-1, 1]) p.curve(`M${x} 50q-22 ${s * 24} 0 ${s * 36}q22 ${-s * 18} 0 ${-s * 36}l5 ${s * 24}Z`, C.leaf);
      p.curve('M94 12L106 3L120 11L134 3L146 12Q120 23 94 12Z', C.gold);
    } else {
      const bend = type === 'ribbon' ? -28 : 16;
      p.curve('M44 41L5 48L18 67L9 93L58 78V48M196 41L235 48L222 67L231 93L182 78V48', C.mid, 2);
      p.curve('M30 67L58 78V55M210 67L182 78V55', C.deep);
      p.curve(`M30 24q90 ${bend} 180 0v44q-90 ${bend} -180 0Z`, C.paper, 2.5);
      for (const y of [29, 62]) p.curve(`M36 ${y}q84 ${bend} 168 0`, 'none', 1.3, C.strawShade);
      if (type === 'scroll') for (const x of [29, 210]) {
        p.curve(`M${x - 7} 19h14v53h-14Z`, C.light);
        p.oval(x, 19, 7, 4, C.shade);
      }
    }
  }, 240, 100);
}

export const ornaments = {
  longship: vessel('longship'),
  galley: vessel('galley'),
  junk: vessel('junk'),
  dhow: vessel('dhow'),
  dragon: mark(65, (p) => {
    p.curve('M67 77Q70 25 32 13Q82 13 96 46L122 16L117 40L145 25Q129 48 122 78Q104 53 89 75Z', C.red, 2.3);
    p.curve('M63 32L89 73L93 40M96 61L125 43L121 72M68 36L74 67', 'none', 2, C.redShade);
    p.curve('M10 53L30 41L29 31L40 38L54 26L49 44Q67 46 54 66Q42 81 86 69Q113 63 119 87Q134 110 151 66Q148 118 106 92L74 91Q20 113 39 61L16 64L29 56Z', C.fir, 2.4);
    p.curve('M23 61L7 80L16 74L16 89L27 64M46 51Q65 90 38 81M62 79L49 100L33 105H54L69 91M97 81L111 105H95', C.gold);
    p.oval(36, 48, 3, 3, C.gold);
    for (let i = 0; i < 7; i++) p.curve(`M${53 + i * 7} 80q4 7 8 0`, 'none', 1.1);
  }),
  kraken: mark(80, (p) => {
    for (const sign of [-1, 1]) p.group(sign < 0 ? 'transform="translate(160 0) scale(-1 1)"' : '', () => {
      p.curve('M78 71Q18 110 16 49Q10 9 36 20Q52 32 30 37Q41 19 25 30Q15 72 66 59M73 76Q21 53 9 99Q24 78 48 91Q34 110 18 101Q32 123 59 102L80 76', C.redShade, 2);
      for (let j = 0; j < 5; j++) p.oval(22 + j * 7, 55 + j * 5, 2.5, 2.5, C.mid);
    });
    p.curve('M54 63Q37 9 81 8Q124 11 106 68L126 108Q107 106 93 83L80 113L65 82Q54 108 36 109Z', C.red, 2);
    for (const x of [68, 93]) {
      p.oval(x, 56, 9, 7, C.gold);
      p.oval(x, 56, 3, 6, INK);
    }
    p.curve('M58 43Q55 24 75 17M65 38L75 24', 'none', 2, C.light);
  }),
  whale: mark(24, (p) => {
    p.curve('M11 67Q11 32 71 44Q121 69 133 50Q111 47 109 19Q126 18 140 39L155 19Q157 49 144 51Q134 103 56 99Q9 95 11 67Z', C.slate, 2.7);
    p.curve('M12 73Q64 87 98 79Q46 118 12 73Z', C.light);
    p.curve('M58 72Q83 72 99 104Q69 103 58 72Z', C.slateShade);
    p.oval(43, 57, 3, 3, INK);
    for (let k = 0; k < 4; k++) p.curve(`M${20 + k * 7} 78l10 ${7 + k * 2}`, 'none', 1.2);
    p.curve('M57 40Q38 9 23 26Q24 6 55 24Q83 1 96 21Q78 14 57 40Z', C.sea);
  }),
  griffin: mark(40, (p) => {
    p.curve('M65 57Q90 4 143 7L116 29L145 20L122 44L135 43L86 76Z', C.straw, 2.4);
    for (let i = 0; i < 5; i++) p.curve(`M${72 + i * 5} 62q16 -22 41 ${-45 + i * 8}`, 'none', 1.5);
    p.curve('M51 42L74 62Q132 49 122 93Q160 88 145 53Q168 86 128 101L94 106L110 95L97 80L68 84L45 108H20L37 99L55 73Z', C.autumn, 2);
    p.curve('M18 46Q20 21 49 31L72 15L64 37L80 66L60 60L53 82L34 59Z', C.paper, 2);
    p.curve('M28 39Q2 38 8 62Q13 49 34 54Z', C.gold);
    p.oval(37, 39, 3, 3, INK);
  }),
  'shield-sun': shield('M9 9H91V63Q86 96 50 112Q14 96 9 63Z', C.red, 'M50 21L58 40L77 30L67 52L83 62L61 63L50 87L40 63L17 62L34 51L24 30L42 40Z'),
  'shield-moon': shield('M9 16Q50 1 91 16L80 79L50 112L20 79Z', C.slateShade, 'M64 27C19 41 47 80 72 62C36 101 4 29 64 27Z'),
  'shield-pine': shield('M8 9H92V71Q92 109 50 109Q8 109 8 71Z', C.firShade, 'M50 22L72 53L62 52L77 77H55V88H45V77H23L38 52L28 53Z'),
  'shield-crown': shield('M9 9L50 17L91 9V76L50 111L9 76Z', C.sea, 'M23 37L39 53L50 30L61 53L77 37L70 74H30ZM32 79H68V84H32Z'),
  scroll: banner('scroll'),
  ribbon: banner('ribbon'),
  cartouche: banner('ornate'),
  tablet: banner('tablet'),
};
