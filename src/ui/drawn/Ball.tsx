import { useEffect, useRef } from 'react';
import { Globe } from '../../render/drawn/globe';
import { DRAWN_STYLES, type Rgb } from '../../render/drawn/styles';
import type { DrawnStyleId } from '../../model/drawn/types';

const hex = (c: string): Rgb => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Rgb;

/** A planet's sheet shown small as the planet it is, slowly turning; it may be turned by hand. */
export function Ball({ picture, w, h, style, label }: { picture: HTMLCanvasElement | null; w: number; h: number; style: DrawnStyleId; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const globe = useRef<Globe | null>(null);
  const worn = useRef(picture);
  useEffect(() => {
    const canvas = ref.current!;
    const own = new Globe(canvas, 2, 1, true);
    globe.current = own;
    if (worn.current) own.wear(worn.current);
    const s = DRAWN_STYLES[style];
    const look = { desk: [13, 14, 24] as Rgb, glow: s.water.color, ink: hex(s.ink), net: false };
    const v = { lon: 0, lat: 16, near: 0.9 };
    let raf = 0;
    let last = performance.now();
    let drag: { x: number; y: number } | null = null;
    const frame = (now: number) => {
      if (!drag) v.lon = ((v.lon + Math.min(0.1, (now - last) / 1000) * 9 + 540) % 360) - 180;
      last = now;
      own.draw(v, look, 2);
      raf = requestAnimationFrame(frame);
    };
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      v.lon -= (e.clientX - drag.x) * 0.45;
      v.lat = Math.max(-80, Math.min(80, v.lat + (e.clientY - drag.y) * 0.45));
      drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => void (drag = null);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      own.destroy();
      globe.current = null;
    };
  }, [style]);
  useEffect(() => {
    worn.current = picture;
    if (picture) globe.current?.wear(picture);
  }, [picture]);
  return <canvas ref={ref} className="dm-ball" width={w * 2} height={h * 2} aria-label={label} />;
}
