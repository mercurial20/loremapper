import { C, INK, pen } from './pen.mjs';

// The same nib and washes as the rest of the pack, with curves for cloth and beasts.
export function plate(seed) {
  const p = pen(seed);
  const curve = (d, fill = 'none', w = 1.6, stroke = INK) =>
    p.raw(`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`);
  const oval = (x, y, rx, ry, fill, w = 1.3) =>
    p.raw(`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${INK}" stroke-width="${w}"/>`);
  const line = (pts, w = 1.6, color = INK) => p.ink(pts, w, { press: 'even', shake: 0.18, color });
  const shape = (pts, colour, w = 1.8) => {
    p.fill(pts, colour);
    p.ink([...pts, pts[0]], w, { straight: true, press: 'even' });
  };
  const ground = (x, y, r) => p.group('opacity=".28"', () => oval(x, y, r, r * 0.12, C.deep, 0));
  const finish = (w, h, foot) => ({ svg: p.svg(w, h), foot: foot / h });
  return Object.assign(p, { curve, oval, line, shape, ground, finish });
}
