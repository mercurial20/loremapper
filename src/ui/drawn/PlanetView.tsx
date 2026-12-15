import { Globe2, ImageDown, LoaderCircle, Map as MapIcon, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { session } from '../../editor/drawn/session';
import { downloadBlob, safeFileName } from '../../editor/png';
import { useSay } from '../../i18n/drawn';
import type { Pt } from '../../model/drawn/types';
import { aroundAll, Globe, onEarth, type GlobeView } from '../../render/drawn/globe';
import { DRAWN_STYLES, type Rgb } from '../../render/drawn/styles';
import { useDrawn } from '../../store/drawn';
import { Segmented, Toggle } from '../controls/controls';

const hex = (c: string): Rgb => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Rgb;
/** The ball's breadth to the view's shorter side: at first, the least, and how near one comes before the map itself opens there. */
const NEAR = { first: 0.84, least: 0.4, most: 2.6 };
/** Degrees the ball turns by itself in a second. */
const TURN = 5;
/** The picture's width: at first, so there is something to see at once, and then. */
const WIDTHS = [1024, 4096];

/**
 * The drawn map as a planet, in the place of the sheet: it is turned by dragging, scaled by the
 * wheel, and a double click, or coming near enough, opens the map at that very place.
 */
export function PlanetView() {
  const say = useSay();
  const doc = useDrawn((s) => s.doc)!;
  const ref = useRef<HTMLCanvasElement>(null);
  const globe = useRef<Globe | null>(null);
  const view = useRef<GlobeView>({ lon: 0, lat: 18, near: NEAR.first });
  const [turning, setTurning] = useState(true);
  const [names, setNames] = useState(true);
  const [net, setNet] = useState(false);
  const [size, setSize] = useState<'all' | 'true'>('all');
  const [loading, setLoading] = useState(true);
  const how = useRef({ turning, net });
  how.current = { turning, net };
  const again = useRef<() => void>(() => {});
  const close = () => useDrawn.setState({ planet: false });

  useEffect(() => {
    const canvas = ref.current!;
    const own = new Globe(canvas, doc.w, doc.h);
    globe.current = own;
    const style = DRAWN_STYLES[doc.view.style];
    const look = { desk: [13, 14, 24] as Rgb, glow: style.water.color, ink: hex(style.ink) };
    const st = session.stage;
    if (st) Object.assign(view.current, own.facing([st.cam.x, st.cam.y]));
    const v = view.current;
    let raf = 0;
    let last = performance.now();
    let drag: { x: number; y: number; id: number } | null = null;
    // (let go, it turns on for a while)
    let spin = [0, 0];
    const touches = new Map<number, Pt>();
    const u = Math.min(2, window.devicePixelRatio || 1);
    const size = () => {
      const r = canvas.parentElement!.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(r.width * u));
      canvas.height = Math.max(1, Math.round(r.height * u));
    };
    const turn = (dlon: number, dlat: number) => {
      v.lon = ((v.lon + dlon + 540) % 360) - 180;
      v.lat = Math.max(-88, Math.min(88, v.lat + dlat));
    };
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!drag) {
        turn(spin[0] * dt + (how.current.turning ? TURN * dt : 0), spin[1] * dt);
        spin = spin.map((s) => (Math.abs(s) < 0.4 ? 0 : s * Math.exp(-dt * 2.6)));
      }
      own.draw(v, { ...look, net: how.current.net }, u);
      raf = spin[0] || spin[1] || (how.current.turning && !drag) ? requestAnimationFrame(frame) : 0;
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    again.current = wake;
    /** Opens the sheet where a point of the ball is. */
    const land = (x: number, y: number) => {
      const r = canvas.getBoundingClientRect();
      const p = own.at(v, (x - r.left) * u, (y - r.top) * u);
      if (!p) return false;
      const half = Math.max(doc.w, doc.h) * 0.09;
      close();
      session.stage?.fly({ x0: p[0] - half, y0: p[1] - half * 0.66, x1: p[0] + half, y1: p[1] + half * 0.66 });
      return true;
    };
    const scale = (by: number, x: number, y: number) => {
      const to = v.near * by;
      if (to > NEAR.most && land(x, y)) return;
      v.near = Math.max(NEAR.least, Math.min(NEAR.most, to));
      wake();
    };
    const perPx = () => (180 / Math.PI) * (u / own.radius(v));
    let moved = 0;
    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      spin = [0, 0];
      moved = e.timeStamp;
    };
    const move = (e: PointerEvent) => {
      const had = touches.get(e.pointerId);
      if (!had) return;
      if (touches.size > 1) {
        const other = [...touches].find(([id]) => id !== e.pointerId)![1];
        const was = Math.hypot(had[0] - other[0], had[1] - other[1]);
        touches.set(e.pointerId, [e.clientX, e.clientY]);
        if (was > 4) scale(Math.hypot(e.clientX - other[0], e.clientY - other[1]) / was, (e.clientX + other[0]) / 2, (e.clientY + other[1]) / 2);
        return;
      }
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (!drag || drag.id !== e.pointerId) return;
      const k = perPx();
      const d = [-(e.clientX - drag.x) * k / Math.max(0.35, Math.cos(v.lat * (Math.PI / 180))), (e.clientY - drag.y) * k];
      const dt = Math.max(1, e.timeStamp - moved) / 1000;
      spin = [d[0] / dt, d[1] / dt].map((s) => Math.max(-220, Math.min(220, s)));
      moved = e.timeStamp;
      turn(d[0], d[1]);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      wake();
    };
    const up = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (drag?.id !== e.pointerId) return;
      drag = null;
      // (held still before it was let go: it stays)
      if (e.timeStamp - moved > 90) spin = [0, 0];
      wake();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      scale(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY);
    };
    const twice = (e: MouseEvent) => void land(e.clientX, e.clientY);
    const ro = new ResizeObserver(() => {
      size();
      own.draw(v, { ...look, net: how.current.net }, u);
    });
    ro.observe(canvas.parentElement!);
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('dblclick', twice);
    wake();
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      raf = -1;
      own.destroy();
      globe.current = null;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the map's picture: a small one at once, then one to look at closely
  useEffect(() => {
    let on = true;
    setLoading(true);
    void (async () => {
      for (const w of WIDTHS) {
        const wide = Math.min(w, Math.round((w * doc.w) / doc.h));
        const made = await session.painted({ w: wide, u: wide / 1500, names });
        if (!on || !made) return;
        globe.current?.wear(made);
        again.current();
      }
      setLoading(false);
    })();
    return () => void (on = false);
  }, [doc, names]);

  useEffect(() => {
    if (globe.current) {
      const g = globe.current;
      const mid = g.k;
      g.k = size === 'all' ? aroundAll(doc.w, doc.h) : onEarth(doc.w, doc.h);
      // (what was looked at stays before the eyes)
      view.current.lon *= g.k / mid;
      view.current.lat *= g.k / mid;
    }
    again.current();
  }, [size, doc.w, doc.h, turning, net]);

  const small = onEarth(doc.w, doc.h) * Math.max(doc.w, doc.h);
  const save = () => ref.current?.toBlob((b) => b && downloadBlob(b, `${safeFileName(doc.name)}-${say('planet')}.png`), 'image/png');
  return (
    <div className="dm-planet">
      <canvas ref={ref} aria-label={say('The map as a planet')} />
      <div className="dm-planet-bar">
        <b>
          <Globe2 size={15} /> {say('Planet')}
          {loading && <LoaderCircle size={14} className="spin" />}
        </b>
        {small > 12 && small < aroundAll(doc.w, doc.h) * Math.max(doc.w, doc.h) * 0.85 && (
          <Segmented
            value={size}
            options={[
              { value: 'all', label: say('About the whole planet') },
              { value: 'true', label: say('As large as on the Earth') },
            ]}
            onChange={setSize}
          />
        )}
        <Toggle label={say('Names')} checked={names} onChange={setNames} />
        <Toggle label={say('Meridians')} checked={net} onChange={setNet} />
        <button className="icon-btn" onClick={() => setTurning(!turning)} title={turning ? say('Stop') : say('Let it turn')} aria-label={turning ? say('Stop') : say('Let it turn')}>
          {turning ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button className="icon-btn" onClick={save} title={say('Save the picture')} aria-label={say('Save the picture')}>
          <ImageDown size={16} />
        </button>
        <button className="btn primary" onClick={close}>
          <MapIcon size={14} /> {say('Back to the sheet')}
        </button>
      </div>
      <p className="dm-planet-hint">{say('Drag to turn it, the wheel brings it nearer. A double click opens the map at that place.')}</p>
    </div>
  );
}
