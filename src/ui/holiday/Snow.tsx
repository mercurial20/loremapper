import { useLights } from '../../store/holiday';

/** Each flake's place, size, pace and moment, spread evenly without a pattern to be seen. */
const FLAKES = Array.from({ length: 60 }, (_, i) => {
  const part = (step: number) => (i * step) % 1;
  return { left: part(0.618) * 100, size: 3 + part(0.377) * 6, falls: 11 + part(0.271) * 12, begins: -part(0.533) * 23, drift: (part(0.719) - 0.5) * 120 };
});

/** Snow behind the start screen's card. Never over a map: there it would be in the way. */
export function Snow() {
  if (!useLights()) return null;
  return (
    <div className="snow" aria-hidden>
      {FLAKES.map((f, i) => (
        <i key={i} style={{ left: `${f.left}%`, width: f.size, height: f.size, opacity: 0.2 + f.size / 14, animationDuration: `${f.falls}s`, animationDelay: `${f.begins}s`, ['--drift' as string]: `${f.drift}px` }} />
      ))}
    </div>
  );
}
