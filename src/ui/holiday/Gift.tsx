import { Star, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import { assetLibrary, useAssets } from '../../assets/library';
import { COMET, FALLEN_STAR } from '../../assets/starter';
import { device } from '../../device';
import { useEditor } from '../../store/editorStore';
import { cardWasShown, showCard, useHoliday } from '../../store/holiday';

/** How long after a map is open the card comes, how long it stays if it is left alone, and how long the star falls, ms. */
const COMES_AFTER = 1200;
const STAYS = 60_000;
const FALLS = 1300;

const COMET_URL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(COMET);

/** The symbol given away, while it can still be taken here: today, and not taken yet. */
function useGift() {
  const today = useHoliday((s) => s.gift);
  const symbol = useAssets((s) => s.assets.find((a) => a.id === FALLEN_STAR));
  return today && symbol && !symbol.offered ? symbol : null;
}

/** The top bar's star, for whoever put the card away and changed their mind. */
export function GiftButton() {
  const { t } = useTranslation();
  const gift = useGift();
  const shown = useHoliday((s) => s.card !== 'away');
  if (!gift) return null;
  return (
    <button
      className={'icon-btn gift-btn' + (shown ? ' on' : '')}
      onClick={() => {
        track('gift', { action: 'opened' });
        showCard();
      }}
      title={t('Fallen star: today only')}
      aria-label={t('Fallen star: today only')}
    >
      <Star size={18} fill="currentColor" />
    </button>
  );
}

/**
 * The symbol given away for a day: a card over the map's corner, which comes once by itself, and
 * the star that falls when it is taken. `ready`: a map is open, and nothing lies over it.
 */
export function Gift({ ready }: { ready: boolean }) {
  const { t } = useTranslation();
  const gift = useGift();
  const card = useHoliday((s) => s.card);
  const [held, setHeld] = useState(false);
  const due = ready && !!gift && card === 'away';
  useEffect(() => {
    if (!due || cardWasShown()) return;
    const timer = setTimeout(() => {
      track('gift', { action: 'shown' });
      showCard();
    }, COMES_AFTER);
    return () => clearTimeout(timer);
  }, [due]);
  useEffect(() => {
    if (card !== 'shown' || held) return;
    const timer = setTimeout(() => useHoliday.setState({ card: 'away' }), STAYS);
    return () => clearTimeout(timer);
  }, [card, held]);
  useEffect(() => {
    if (card !== 'flying') return;
    // the star is down: it is in the library, and in hand to be placed
    const timer = setTimeout(
      () => {
        useHoliday.setState({ card: 'away' });
        const s = useEditor.getState();
        s.set({ assetId: FALLEN_STAR });
        s.setTool('object');
        // (it is the map that is wanted now: the library stays as it was, and what lies over the map goes)
        s.set(device().compact ? { assetPanelOpen: false, taskPanelOpen: false } : { assetPanelOpen: s.assetPanelOpen });
        s.notify(t('The fallen star is in your library. Choose a place for it on the map.'));
      },
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : FALLS,
    );
    return () => clearTimeout(timer);
  }, [card, t]);

  if (card === 'flying') return <img className="gift-comet" src={COMET_URL} alt="" style={{ animationDuration: `${FALLS}ms` }} />;
  if (card !== 'shown' || !gift) return null;
  return (
    <aside className="support-card gift-card" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
      <button
        className="icon-btn small"
        onClick={() => {
          track('gift', { action: 'closed' });
          useHoliday.setState({ card: 'away' });
        }}
        aria-label={t('Close')}
        title={t('Close')}
      >
        <X size={14} />
      </button>
      <img src={gift.url} alt="" />
      <div>
        <b>{t('Fallen star')}</b>
        <p>{t('A rare symbol for your map, today only. Take it, and it stays in your library.')}</p>
        <button
          className="btn small primary"
          onClick={() => {
            track('gift', { action: 'taken' });
            void assetLibrary.takeGift(FALLEN_STAR);
            useHoliday.setState({ card: 'flying', justTaken: true });
          }}
        >
          {t('Take it')}
        </button>
      </div>
    </aside>
  );
}
