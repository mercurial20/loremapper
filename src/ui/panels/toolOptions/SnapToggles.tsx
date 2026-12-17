import { useTranslation } from 'react-i18next';
import { track } from '../../../analytics';
import { Hint, Toggle } from '../../controls/controls';

/*
 * The switches of what yards and fences are drawn to, for the Building tool of a world's map and
 * the Build tool of a drawn one: `on`, how the switch is set; `change`, set it.
 */

interface Switch {
  on: boolean;
  change: (on: boolean) => void;
}

/** Whether a yard or a garden laid or carried is drawn to the houses, the plots and the roads it comes near. */
export function PlotSnap({ on, change }: Switch) {
  const { t } = useTranslation();
  return (
    <Toggle
      label={t('Snap to houses and plots')}
      hint={on ? t('A yard or a garden turns to the house it comes near and lies against its wall, side to side with the next plot, its front on the road; Alt: exactly where you put it') : t('A plot lies exactly where you put it; Alt: against a house, another plot or a road')}
      checked={on}
      onChange={(v) => {
        change(v);
        track('snap_switched', { what: 'plots', to: v ? 'on' : 'off' });
      }}
    />
  );
}

/** With a fence or its gate (`gate`) in hand: how it is laid, and whether it takes hold of what it comes near. */
export function FenceOptions({ gate, on, change }: Switch & { gate: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <Hint>
        {gate
          ? t('A gate is set into a fence under the pointer, which is parted about it; by a road it stands across it, as wide as the road. A fence can be begun from either of its posts.')
          : t('A fence is laid from corner to corner, as a wall is: click where it begins, then each corner in turn. Click the last corner again, or press Enter or Esc, to end it; come round to where it began and it closes by itself. Then set a gate into it.')}
      </Hint>
      {!gate && (
        <Toggle
          label={t('Snap to houses and yards')}
          hint={on ? t('Its corners take hold of the corners and sides of houses, yards and other fences; Alt: exactly where you click') : t('Its corners stand exactly where you click, only the end of another fence draws them; Alt: to houses and yards too')}
          checked={on}
          onChange={(v) => {
            change(v);
            track('snap_switched', { what: 'fences', to: v ? 'on' : 'off' });
          }}
        />
      )}
    </>
  );
}
