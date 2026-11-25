import type { LabelFont } from '../../../model/types';
import { FONT_STACK } from '../../../render/fonts';
import { PI } from './source';

/** A label's font as a canvas takes it: its weight by its kind, its size in pixels, the map's own font stack. */
export const fontCss = (font: LabelFont, size: number, italic: boolean) =>
  `${italic ? 'italic ' : ''}${font === 'display' ? 600 : 400} ${size.toFixed(2)}px ${FONT_STACK[font].map((f) => f.replace(/"/g, '')).map((f) => (f.includes(' ') ? `"${f}"` : f)).join(', ')}`;

interface TextOpts {
  text: string;
  font: LabelFont;
  size: number;
  color: string;
  halo: string | null;
  letterSpacing: number;
  uppercase: boolean;
  italic: boolean;
  curve: number;
  rotation: number;
  alpha: number;
}

/** Map text as the editor draws it: halo, letter spacing, optional arc. */
export function drawText(ctx: CanvasRenderingContext2D, x: number, y: number, o: TextOpts) {
  if (o.size < 2) return;
  const text = o.uppercase ? o.text.toUpperCase() : o.text;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((o.rotation * PI) / 180);
  ctx.globalAlpha *= o.alpha;
  ctx.font = fontCss(o.font, o.size, o.italic);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = o.size * 0.16;
  ctx.strokeStyle = o.halo ?? 'transparent';
  ctx.fillStyle = o.color;
  const spacing = o.letterSpacing * o.size;
  if (Math.abs(o.curve) < 0.02) {
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacing}px`;
    if (o.halo) ctx.strokeText(text, spacing / 2, 0);
    ctx.fillText(text, spacing / 2, 0);
  } else {
    const chars = [...text];
    const widths = chars.map((c) => ctx.measureText(c).width + spacing);
    const total = widths.reduce((a, b) => a + b, 0);
    const span = o.curve * PI * 0.75;
    const R = total / Math.abs(span);
    const sign = Math.sign(span);
    let s = 0;
    chars.forEach((c, i) => {
      const mid = s + widths[i] / 2;
      s += widths[i];
      if (c === ' ') return;
      const a = ((mid - total / 2) / R) * sign;
      ctx.save();
      ctx.translate(R * Math.sin(a) * sign, sign * R * (1 - Math.cos(a)));
      ctx.rotate(a);
      if (o.halo) ctx.strokeText(c, 0, 0);
      ctx.fillText(c, 0, 0);
      ctx.restore();
    });
  }
  ctx.restore();
}
