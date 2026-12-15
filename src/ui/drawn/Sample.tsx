import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { session } from '../../editor/drawn/session';
import { useSay } from '../../i18n/drawn';
import { aroundDoc } from '../../model/drawn/around';
import type { DrawnDoc } from '../../model/drawn/types';
import { paintNames } from '../../render/drawn/names';
import { Scene } from '../../render/drawn/scene/Scene';
import { DRAWN_STYLES } from '../../render/drawn/styles';
import { useDrawn } from '../../store/drawn';

/** Loads the pack's drawings where no drawn map has been opened yet; true once they are there. */
export function usePack(): boolean {
  const packs = useDrawn((s) => s.packs);
  const [there, setThere] = useState(() => !!session.pack.art.roles.size);
  useEffect(() => {
    if (there) return;
    let on = true;
    void session.pack.load('chronicle').then(() => on && setThere(true));
    return () => void (on = false);
  }, [there]);
  return there || packs > 0;
}

/** A drawn map painted small by the map's own painter, all of it in view. `names`: with its names written; `onPainted`: is given the picture each time all of it is there. */
export function Sample({ doc, w, h, names = false, onPainted }: { doc: DrawnDoc | null; w: number; h: number; names?: boolean; onPainted?: (picture: HTMLCanvasElement) => void }) {
  const say = useSay();
  const ready = usePack();
  const packs = useDrawn((s) => s.packs);
  /** There is something to see: until then it is told that it is coming. */
  const [painted, setPainted] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const now = useRef(doc);
  const told = useRef(onPainted);
  told.current = onPainted;
  /** The map whose picture was given away last. */
  const given = useRef<DrawnDoc | null>(null);
  /** The map the painter has been given. */
  const shown = useRef<DrawnDoc | null>(null);
  useEffect(() => {
    // (a picture of its own: the map's keeps the map)
    let raf = 0;
    const u = 2;
    const draw = () => {
      raf = 0;
      const d = now.current;
      if (!d) return;
      const mpp = Math.max(d.w / w, d.h / h) / u;
      const at = { x0: (d.w - w * u * mpp) / 2, y0: (d.h - h * u * mpp) / 2, mpp, w: w * u, h: h * u, u };
      if (own.draw(at, performance.now())) again();
      if (own.settled) setPainted(true);
      const ctx = over.getContext('2d')!;
      ctx.clearRect(0, 0, over.width, over.height);
      if (names) paintNames({ ctx, ...at }, d, session.pack.art, DRAWN_STYLES[d.view.style]);
      if (told.current && own.settled && shown.current === d && given.current !== d) {
        given.current = d;
        const picture = document.createElement('canvas');
        picture.width = canvas.width;
        picture.height = canvas.height;
        const all = picture.getContext('2d')!;
        all.drawImage(canvas, 0, 0);
        all.drawImage(over, 0, 0);
        told.current(picture);
      }
    };
    const again = () => (raf ||= requestAnimationFrame(draw));
    const canvas = document.createElement('canvas');
    const over = document.createElement('canvas');
    over.className = 'over';
    over.width = w * u;
    over.height = h * u;
    box.current!.append(canvas, over);
    const own = new Scene(canvas, session.pack, again, 2);
    scene.current = own;
    if (session.pack.art.roles.size) own.dress();
    if (now.current) own.show((shown.current = now.current));
    return () => {
      cancelAnimationFrame(raf);
      own.destroy();
      canvas.remove();
      over.remove();
      scene.current = null;
    };
  }, [w, h, names]);
  useEffect(() => {
    now.current = doc && aroundDoc(doc);
    const t = setTimeout(() => now.current && scene.current?.show((shown.current = now.current)), 60);
    return () => clearTimeout(t);
  }, [doc]);
  useEffect(() => {
    if (ready) scene.current?.dress();
  }, [ready, packs]);
  return (
    <div ref={box} className={'dm-sample-box' + (painted ? '' : ' waiting')} style={{ aspectRatio: `${w} / ${h}` }}>
      {!painted && (
        <span>
          <LoaderCircle size={15} className="spin" /> {say('Getting the drawings ready…')}
        </span>
      )}
    </div>
  );
}
