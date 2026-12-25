import { Snowflake } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import { greetsAt, holidayNow, MIDNIGHT, NEW_YEAR, turnLights, useHoliday, useLights, watchCalendar } from '../../store/holiday';
import { CompassRose } from '../icons';
import { Fireworks } from './Fireworks';

/** The garland is one piece repeated along the map's edge: three bows of wire with four lamps on each. */
const PIECE = { w: 240, h: 26, bows: 3, lamps: 4 };
const LAMPS = [
  { lit: '#ffc65c', out: '#8a6426' },
  { lit: '#ff6a55', out: '#7e2f25' },
  { lit: '#77d68f', out: '#2f6140' },
  { lit: '#8fd0ff', out: '#345c7a' },
];
const PIECE_SIZE = `${PIECE.w}px ${PIECE.h}px`;

const picture = (body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${PIECE.w}" height="${PIECE.h}">${body}</svg>`)}")`;

/** Every lamp of the piece: where it hangs, and its colour's number. */
const hung = Array.from({ length: PIECE.bows * PIECE.lamps }, (_, i) => {
  const bow = PIECE.w / PIECE.bows;
  const along = ((i % PIECE.lamps) + 0.5) / PIECE.lamps;
  return { x: (Math.floor(i / PIECE.lamps) + along) * bow, y: 1 + 36 * along * (1 - along), colour: i % LAMPS.length };
});

const WIRE = picture(
  Array.from({ length: PIECE.bows }, (_, i) => {
    const bow = PIECE.w / PIECE.bows;
    return `<path d="M${i * bow} 1 q${bow / 2} 18 ${bow} 0" fill="none" stroke="#47684f" stroke-width="1.8"/>`;
  }).join('') + hung.map((l) => `<rect x="${l.x - 1.6}" y="${l.y - 0.5}" width="3.2" height="3.4" fill="#47684f"/><ellipse cx="${l.x}" cy="${l.y + 6.4}" rx="3" ry="4.4" fill="${LAMPS[l.colour].out}" stroke="#1b1712" stroke-width="1"/>`).join(''),
);
const LIT = LAMPS.map((lamp, colour) =>
  picture(
    `<defs><radialGradient id="g"><stop offset="0" stop-color="${lamp.lit}" stop-opacity=".75"/><stop offset="1" stop-color="${lamp.lit}" stop-opacity="0"/></radialGradient></defs>` +
      hung
        .filter((l) => l.colour === colour)
        .map((l) => `<circle cx="${l.x}" cy="${l.y + 6.4}" r="9" fill="url(#g)"/><ellipse cx="${l.x}" cy="${l.y + 6.4}" rx="2.6" ry="4" fill="${lamp.lit}"/><ellipse cx="${l.x - 0.9}" cy="${l.y + 5}" rx=".8" ry="1.4" fill="#fff" opacity=".8"/>`)
        .join(''),
  ),
);

/** How often the lamps change, ms. */
const BEAT = 2600;

/**
 * The New Year's lights along the map's upper edge. They take no clicks, and are no part of the
 * map's picture. The colours go out in turn, and between two changes nothing moves: an animation
 * that never rests would keep the computer drawing the page for as long as it is open.
 */
function Garland() {
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setBeat((b) => b + 1), BEAT);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="garland" aria-hidden style={{ height: PIECE.h, backgroundImage: WIRE, backgroundSize: PIECE_SIZE }}>
      {LIT.map((image, i) => (
        <i key={i} className={beat % LIT.length === i ? 'out' : undefined} style={{ backgroundImage: image, backgroundSize: PIECE_SIZE }} />
      ))}
    </div>
  );
}

/** What the season lays over a map, a world's or a drawn one: the garland, and the fireworks as the new year comes. */
export function Season() {
  const lights = useLights();
  const [greeting, setGreeting] = useState(false);
  useEffect(watchCalendar, []);
  useEffect(() => {
    if (!lights) return;
    const opened = holidayNow();
    let timer = 0;
    let done = false;
    const look = () => {
      // (nobody sees a page that is out of sight: it greets when it is looked at)
      if (done || document.hidden || !greetsAt(holidayNow(), opened)) return;
      done = true;
      track('holiday', { action: 'greeted' });
      setGreeting(true);
    };
    if (opened < MIDNIGHT) timer = window.setTimeout(look, MIDNIGHT - opened + 20);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [lights]);
  if (!lights) return null;
  return (
    <>
      <Garland />
      {greeting && <Fireworks year={NEW_YEAR} onEnd={() => setGreeting(false)} />}
    </>
  );
}

/** The mark at the top bar's head: the compass, under snow while the lights are up. */
export function BrandMark() {
  const lights = useLights();
  return (
    <i className="brand-mark">
      <CompassRose size={26} />
      {lights && (
        <svg className="snow-cap" viewBox="0 0 28 13" width="26" height="12" aria-hidden>
          <path d="M1.5 9.500 Q3.500 1.200 14 1.200 T26.500 9.500 Q24.500 12 22 9.800 Q19.500 12.800 16.800 9.800 Q14.300 12.400 11.600 9.700 Q8.800 12.800 6.300 9.900 Q3.600 12 1.500 9.500 Z" fill="#f4f7fb" />
          <path d="M20 3.200 Q25 5 26.500 9.500 Q24.500 12 22 9.800 Q20.800 11.400 19.300 11.400 Q22.500 8 20 3.200 Z" fill="#b9cbe0" />
        </svg>
      )}
    </i>
  );
}

/** The top bar's switch of the lights, there while they are in season. */
export function LightsButton() {
  const { t } = useTranslation();
  const season = useHoliday((s) => s.season);
  const lights = useLights();
  if (!season) return null;
  const title = lights ? t('Turn the New Year lights off') : t('Turn the New Year lights on');
  return (
    <button
      className={'icon-btn' + (lights ? ' on' : '')}
      aria-pressed={lights}
      onClick={() => {
        track('holiday', { action: lights ? 'off' : 'on' });
        turnLights(!lights);
      }}
      title={title}
      aria-label={title}
    >
      <Snowflake size={18} />
    </button>
  );
}
