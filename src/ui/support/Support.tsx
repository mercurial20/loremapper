import { Heart, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track, type EventProps } from '../../analytics';
import { SUPPORT_HREF } from '../../community';
import { noteOpened, noteShown, visitAndAsk } from './reminder';

type From = NonNullable<EventProps<'support'>['from']>;

/** The top bar's button, always in sight. */
export function SupportButton() {
  return <SupportLink from="bar" className="support-btn" />;
}

/** The way to the project's Ko-fi page, in a new tab. */
export function SupportLink({ from, className = 'btn small support-go', onOpened }: { from: From; className?: string; onOpened?: () => void }) {
  const { t } = useTranslation();
  return (
    <a
      className={className}
      href={SUPPORT_HREF}
      target="_blank"
      rel="noopener noreferrer"
      title={t('Support Loremapper on Ko-fi')}
      aria-label={t('Support Loremapper on Ko-fi')}
      onClick={() => {
        noteOpened();
        track('support', { action: 'opened', from });
        onOpened?.();
      }}
    >
      <Heart size={14} aria-hidden /> <span>{t('Support')}</span>
    </a>
  );
}

/** How long after a map is open the card comes, and how long it stays if it is left alone, ms. */
const COMES_AFTER = 1500;
const STAYS = 60_000;

/** (while developing, ?supportCard in the address shows the card at once, whatever is remembered) */
const peeking = () => import.meta.env.DEV && new URLSearchParams(location.search).has('supportCard');

/**
 * Now and then, over the map's corner: a word that the project can be supported. It stops nobody's
 * work, and goes by itself. When it comes is told in reminder.ts. `ready`: a map is open, and
 * nothing lies over it.
 */
export function SupportCard({ ready }: { ready: boolean }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!ready || !(visitAndAsk() || peeking())) return;
    const timer = setTimeout(() => {
      noteShown();
      track('support', { action: 'shown', from: 'card' });
      setShown(true);
    }, COMES_AFTER);
    return () => clearTimeout(timer);
  }, [ready]);
  useEffect(() => {
    if (!shown || held) return;
    const timer = setTimeout(() => setShown(false), STAYS);
    return () => clearTimeout(timer);
  }, [shown, held]);
  if (!shown) return null;
  return (
    <aside className="support-card" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
      <button
        className="icon-btn small"
        onClick={() => {
          track('support', { action: 'closed', from: 'card' });
          setShown(false);
        }}
        aria-label={t('Close')}
        title={t('Close')}
      >
        <X size={14} />
      </button>
      <b>{t('Enjoying Loremapper?')}</b>
      <p>{t('It is free, with no ads and no paid features. You can help it grow.')}</p>
      <SupportLink from="card" onOpened={() => setShown(false)} />
    </aside>
  );
}
