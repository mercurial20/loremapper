import { asset, C, glowDef, ink, sparkle, svg, type StarterAsset } from './kit';
import { N_ } from '../../i18n/mark';

/** A five-pointed star with cut faces: each arm light on its left side and dark on its right. */
function star(cx: number, cy: number, r: number, turn: number): string {
  const p = Array.from({ length: 10 }, (_, i) => {
    const a = ((-90 + turn + i * 36) * Math.PI) / 180;
    const d = i % 2 ? r * 0.45 : r;
    return `${(cx + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`;
  });
  const face = (i: number, fill: string) => `<polygon points="${cx},${cy} ${p[i]} ${p[(i + 1) % 10]}" fill="${fill}"/>`;
  return (
    `<polygon points="${p.join(' ')}" fill="#f6d264"/>` +
    [0, 2, 4, 6].map((i) => face(i, '#c98f25')).join('') +
    // (the light falls from the top left)
    face(8, '#fff0b4') +
    face(9, '#fff0b4') +
    `<polygon points="${p.join(' ')}" fill="none" ${ink()}/>`
  );
}

const RIM = 'M6 82 L14 70 L26 71 L36 62 L52 64 L64 59 L78 64 L92 61 L102 70 L115 70 L122 82 L116 95 L100 99 L88 106 L64 103 L42 107 L28 99 L12 96 Z';

const fallenStar = asset(
  'fallen-star',
  N_('Fallen star'),
  N_('World features'),
  ['star', 'fallen', 'meteor', 'crater', 'gold', 'magic', 'wonder'],
  128,
  112,
  `<ellipse cx="64" cy="52" rx="62" ry="51" fill="url(#fs)"/>` +
    `<path d="${RIM}" fill="${C.rockLight}"/>` +
    `<path d="M102 70 L115 70 L122 82 L116 95 L100 99 L88 106 L64 103 L66 97 Q104 95 104 81 Z" fill="${C.rockDark}" opacity=".5"/>` +
    `<path d="${RIM}" fill="none" ${ink()}/>` +
    `<ellipse cx="64" cy="81" rx="42" ry="14" fill="#4a3a2a" ${ink(2)}/>` +
    `<ellipse cx="64" cy="84" rx="32" ry="9" fill="#e7a53b" opacity=".6"/>` +
    star(63, 55, 41, -12) +
    // the crater's near side, over the star's feet
    `<path d="M22 81 Q24 95 64 95 Q104 95 106 81 Q100 83 92 80 L84 84 L74 79 L64 83 L53 78 L43 82 L34 79 Q28 83 22 81 Z" fill="#7d6549" ${ink(1.8)}/>` +
    `<path d="M20 88 l7 4 M96 100 l6 -6 M48 104 l3 -6" fill="none" ${ink(1.5)} opacity=".6"/>` +
    sparkle(14, 42, 6) +
    sparkle(114, 38, 7) +
    sparkle(98, 13, 4),
  glowDef('fs', '#ffd866'),
);

/** Symbols given away: a library has one only where it was taken, but a map that bears one shows it to everybody. */
export const GIFTS: StarterAsset[] = [{ ...fallenStar, gift: true }];
export const FALLEN_STAR = fallenStar.id;

/** The same star on its way down, its tail behind it: seen as it is taken. */
export const COMET = svg(
  128,
  112,
  `<ellipse cx="43" cy="60" rx="43" ry="43" fill="url(#cm)"/>` +
    `<path d="M124 5 Q88 12 46 40 L67 61 Q100 38 124 5 Z" fill="#e9963a"/>` +
    `<path d="M124 5 Q100 38 67 61 L58 57 Q96 32 124 5 Z" fill="${C.roofRed}" opacity=".6"/>` +
    `<path d="M124 5 Q86 20 48 48 L58 58 Q97 33 124 5 Z" fill="#ffe487"/>` +
    `<path d="M124 5 Q88 12 46 40 M124 5 Q100 38 67 61" fill="none" ${ink(2.2)}/>` +
    star(43, 60, 35, 24),
  glowDef('cm', '#ffd866'),
);
