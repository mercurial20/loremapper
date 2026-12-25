import { Sparkles } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../../analytics';
import { useAssets } from '../../assets/library';
import { FALLEN_STAR } from '../../assets/starter';
import type { Picked } from '../../editor/buildingPick';
import { dress, wallOf } from '../../editor/holidayDress';
import type { BuildingShape } from '../../model/buildings';
import { dressable } from '../../model/holidayDress';
import { dressWasTold, tellOfDress, useHoliday } from '../../store/holiday';
import { Toggle } from '../controls/controls';

/** Whether the star was taken in this browser: the dress came with it. */
const useStarTaken = () => useAssets((s) => !!s.assets.find((a) => a.id === FALLEN_STAR)?.offered);

/** The holiday dress of the walls, towers and gates picked, and of the whole wall they are of. Whoever took no star sees it only on what is dressed already, to take it off. */
export function PickedDress({ picked }: { picked: Picked[] }) {
  const { t } = useTranslation();
  const taken = useStarTaken();
  const mine = picked.filter((p) => dressable(p.b));
  if (!mine.length || (!taken && !mine.some((p) => p.b.dress))) return null;
  const on = mine.every((p) => p.b.dress);
  const wall = wallOf(mine[0]);
  const all = wall.every((b) => b.dress);
  return (
    <>
      <Toggle
        label={t('Holiday dress')}
        hint={t('Lamps along the wall, snow on its battlements, and gnomes at the towers and the gates')}
        checked={on}
        onChange={(v) => {
          track('gift', { action: v ? 'dress' : 'undress' });
          dress(mine, v, false);
        }}
      />
      {wall.length > 1 && (taken || all) && (
        <button
          type="button"
          className="btn small wide"
          onClick={() => {
            track('gift', { action: all ? 'undress' : 'dress_wall' });
            dress([mine[0]], !all, true);
          }}
        >
          <Sparkles size={13} /> {all ? t('Undress the whole wall ({n})', { n: wall.length }) : t('Dress the whole wall ({n})', { n: wall.length })}
        </button>
      )}
    </>
  );
}

/** The same of a wall, a tower or a gate in hand: what is laid next is dressed. */
export function DressInHand({ shape, change }: { shape: BuildingShape; change: (patch: Partial<BuildingShape>) => void }) {
  const { t } = useTranslation();
  if (!useStarTaken() || !dressable(shape)) return null;
  return <Toggle label={t('Holiday dress')} hint={t('Lamps along the wall, snow on its battlements, and gnomes at the towers and the gates')} checked={!!shape.dress} onChange={(v) => change({ dress: v ? 'front' : undefined })} />;
}

/** A word to whoever took the star, once, that more came with it: not in the visit it was taken in, which has the star to place. */
export function DressNews({ ready }: { ready: boolean }) {
  const { t } = useTranslation();
  const taken = useStarTaken();
  const symbol = useAssets((s) => s.assets.find((a) => a.id === FALLEN_STAR)?.url);
  const card = useHoliday((s) => s.card);
  const justTaken = useHoliday((s) => s.justTaken);
  const due = ready && taken && !justTaken && card === 'away';
  useEffect(() => {
    if (!due || dressWasTold()) return;
    const timer = setTimeout(() => {
      track('gift', { action: 'dress_shown' });
      tellOfDress();
    }, 1200);
    return () => clearTimeout(timer);
  }, [due]);
  if (card !== 'dress' || !ready) return null;
  return (
    <aside className="support-card gift-card">
      <img src={symbol} alt="" />
      <div>
        <b>{t('The star brought more')}</b>
        <p>{t('Your town walls can be dressed for the holidays: lamps, snow and gnomes on guard. Pick a wall, a tower or a gate inside a place and turn on Holiday dress.')}</p>
        <button type="button" className="btn small primary" onClick={() => useHoliday.setState({ card: 'away' })}>
          {t('Got it')}
        </button>
      </div>
    </aside>
  );
}
