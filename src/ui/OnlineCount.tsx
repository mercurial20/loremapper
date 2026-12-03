import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { presence } from '../online';

/** How often the number is asked again while the card is shown, ms. */
const ASK_MS = 10_000;

const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
};

/**
 * An easter egg: the ` key (left of 1, whatever the keyboard's language) shows how many people
 * are using Loremapper now, to whoever finds it; the key again, Esc or a click puts it away.
 * It is in no list of shortcuts. See online.ts for what is counted.
 */
export function OnlineCount() {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  // (undefined: not told yet; null: it cannot be told)
  const [count, setCount] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      // (the key by its place on the keyboard; by its sign where the place is not told)
      if (e.code === 'Backquote' || (!e.code && e.key === '`')) setShown((s) => !s);
      else if (e.key === 'Escape') setShown(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!shown) return;
    let live = true;
    const ask = () => void presence.count().then((n) => live && setCount(n));
    ask();
    const timer = setInterval(ask, ASK_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [shown]);

  if (!shown) return null;
  return (
    <button className="online-count" role="status" onClick={() => setShown(false)} title={t('Used in the last half a minute. Click to hide.')}>
      <span className={'online-dot' + (count ? '' : ' off')} />
      {count === undefined ? t('Counting mapmakers…') : count === null ? t('Nobody can be counted right now') : t('Mapmakers here now: {n}', { n: count })}
    </button>
  );
}
