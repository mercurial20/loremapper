import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** How long the greeting is shown, how long rockets are sent up, and how often one is, ms. */
const LASTS = 13_000;
const SENT_FOR = 9_500;
const EVERY = 420;
const COLOURS = ['#ffc65c', '#ff6a55', '#77d68f', '#8fd0ff', '#f4b6ff', '#fff3cf'];
/** How a spark falls, px a second a second, and what is left of its speed after a second. */
const FALL = 95;
const DRAG = 0.22;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds it has left, and had. */
  left: number;
  life: number;
  colour: string;
}

/** Fireworks over the page, and the new year's greeting: they come once, take no clicks, and go by themselves. */
export function Fireworks({ year, onEnd }: { year: number; onEnd: () => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  });
  useEffect(() => {
    const over = setTimeout(() => end.current(), LASTS);
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    // (whoever asked for less motion has the words alone)
    if (!canvas || !ctx || matchMedia('(prefers-reduced-motion: reduce)').matches) return () => clearTimeout(over);
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * scale;
    canvas.height = h * scale;
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    let sparks: Spark[] = [];
    const burst = () => {
      const x = w * (0.12 + 0.76 * Math.random());
      const y = h * (0.12 + 0.4 * Math.random());
      const colour = COLOURS[Math.floor(Math.random() * COLOURS.length)];
      const speed = 230 + 200 * Math.random();
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const v = speed * (0.35 + 0.65 * Math.sqrt(Math.random()));
        const life = 1.3 + Math.random() * 0.9;
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, left: life, life, colour: i % 7 ? colour : '#fff3cf' });
      }
    };
    const began = performance.now();
    let last = began;
    let sent = 0;
    let frame = requestAnimationFrame(function draw(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      while (sent * EVERY <= now - began && sent * EVERY < SENT_FOR) {
        burst();
        sent++;
      }
      ctx.clearRect(0, 0, w, h);
      const kept = DRAG ** dt;
      sparks = sparks.filter((s) => (s.left -= dt) > 0);
      for (const s of sparks) {
        s.vx *= kept;
        s.vy = s.vy * kept + FALL * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        ctx.globalAlpha = Math.min(1, (s.left / s.life) * 1.6);
        ctx.strokeStyle = s.colour;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 0.075, s.y - s.vy * 0.075);
        ctx.stroke();
      }
      frame = requestAnimationFrame(draw);
    });
    return () => {
      clearTimeout(over);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <div className="fireworks" role="status">
      <canvas ref={ref} aria-hidden />
      <b>{t('Happy New Year {year}!', { year })}</b>
    </div>
  );
}
