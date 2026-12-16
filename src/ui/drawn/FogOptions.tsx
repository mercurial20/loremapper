import { CloudFog, Eye, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { fillFog, showPlayers } from '../../editor/drawn/fog';
import { useSay } from '../../i18n/drawn';
import { useDrawn } from '../../store/drawn';
import { Hint, Segmented, Slider, Toggle } from '../controls/controls';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** The Fog tool, as a world's map has it: hide or reveal, the brush, the whole map at once, and how the fog is shown. */
export function FogOptions({ size }: { size: ReactNode }) {
  const say = useSay();
  const { hand, setHand } = useDrawn();
  const players = useDrawn((s) => !!s.doc?.view.players);
  return (
    <>
      <Segmented
        value={hand.fogHide ? 'hide' : 'reveal'}
        onChange={(v) => setHand({ fogHide: v === 'hide' })}
        options={[
          { value: 'hide', label: <><CloudFog size={14} /> {say('Hide')}</>, title: say('Paint fog over unexplored land') },
          { value: 'reveal', label: <><Sun size={14} /> {say('Reveal')}</>, title: say('Clear fog from explored areas') },
        ]}
      />
      {size}
      <Slider label={say('Falloff (softness)')} value={hand.fogSoft} min={0} max={1} step={0.01} format={pct} onChange={(fogSoft) => setHand({ fogSoft })} />
      <Slider label={say('Opacity')} value={hand.fogDense} min={0.02} max={1} step={0.01} format={pct} onChange={(fogDense) => setHand({ fogDense })} />
      <Hint>{say('Opacity sets fog density — paint at 50% for haze players can partly see through. Hold Shift/Alt to invert.')}</Hint>
      <div className="btn-row">
        <button className="btn" onClick={() => fillFog(true)}>
          {say('Cover entire map')}
        </button>
        <button className="btn" onClick={() => fillFog(false)}>
          {say('Clear all fog')}
        </button>
      </div>
      <Toggle label={say('See through fog (editor)')} checked={!players} onChange={(on) => showPlayers(!on)} hint={say('Show hidden content dimmed. Turn off to preview exactly what players see.')} />
      {players && (
        <Hint>
          <Eye size={12} /> {say('Player view: fogged areas are fully opaque.')}
        </Hint>
      )}
    </>
  );
}
