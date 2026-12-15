import { ArrowLeft, Brush } from 'lucide-react';
import { useState } from 'react';
import { formatLength } from '../../core/units';
import { goToDrawn } from '../../editor/drawn/address';
import { createDrawn } from '../../editor/drawn/create';
import { useSay } from '../../i18n/drawn';
import { useEditor } from '../../store/editorStore';
import { MeasureField, Segmented, TextField } from '../controls/controls';

/** Sides of a new sheet, kilometres. */
const SIZES = [
  { id: 'world', w: 12000, h: 8000 },
  { id: 'continent', w: 3000, h: 2000 },
  { id: 'realm', w: 600, h: 400 },
  { id: 'valley', w: 45, h: 30 },
] as const;
type Size = (typeof SIZES)[number]['id'];

/** The picture of another map a new one may be drawn over: `take` makes it. */
export interface Tracing {
  name: string;
  take(o: { region: 'world' | 'view'; names: boolean }): Promise<{ blob: Blob; w: number; h: number }>;
}

/** A new drawn map: its name, its size, what its sheet is at first, and a picture of the open map to trace from. */
export function NewDrawn({ onBack, tracing, trace = false }: { onBack?: () => void; tracing?: Tracing; trace?: boolean }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const [name, setName] = useState('');
  const [size, setSize] = useState<Size>('continent');
  const [w, setW] = useState(3000);
  const [h, setH] = useState(2000);
  const [base, setBase] = useState<'water' | 'land'>('water');
  const [from, setFrom] = useState<'none' | 'view' | 'world'>(trace && tracing ? 'view' : 'none');
  const [names, setNames] = useState<'yes' | 'no'>('no');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setWorking(true);
    setError(null);
    try {
      const shot = from !== 'none' && tracing ? await tracing.take({ region: from, names: names === 'yes' }) : null;
      goToDrawn(await createDrawn({ name: name.trim() || (shot ? tracing!.name : say('New drawn map')), w: shot ? shot.w : w * 1000, h: shot ? shot.h : h * 1000, base, picture: shot?.blob }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setWorking(false);
    }
  };
  return (
    <div className="new-map dm-new">
      <h3 className="gen-h">{say('A drawn map')}</h3>
      <p className="hint">{say('A sheet to paint on with a brush: land, seas, forests, mountains and towns as drawings. There are no heights in it and nothing is worked out: all lies where you put it. It is a map of its own kind and does not turn into a world’s map.')}</p>
      <TextField label={say('Name')} value={name} placeholder={from !== 'none' && tracing ? tracing.name : say('New drawn map')} onChange={setName} />
      {tracing && (
        <Segmented
          label={say('Trace the open map “{name}”', { name: tracing.name })}
          value={from}
          options={[
            { value: 'none', label: say('No, a clean sheet') },
            { value: 'view', label: say('What is in view') },
            { value: 'world', label: say('The whole of it') },
          ]}
          onChange={setFrom}
        />
      )}
      {from !== 'none' ? (
        <>
          <Segmented
            label={say('Its names on the picture')}
            value={names}
            options={[
              { value: 'no', label: say('Without names') },
              { value: 'yes', label: say('With names') },
            ]}
            onChange={setNames}
          />
          <p className="hint">{say('A picture of it is laid under the sheet, half seen through and locked, and the sheet is as large as the ground on it. You draw over it by hand.')}</p>
        </>
      ) : (
        <>
          <Segmented
            label={say('Size')}
            value={size}
            options={SIZES.map((s) => ({ value: s.id, label: { world: say('World'), continent: say('Continent'), realm: say('Country'), valley: say('Valley') }[s.id], title: `${formatLength(s.w, units)} × ${formatLength(s.h, units)}` }))}
            onChange={(id) => {
              const s = SIZES.find((q) => q.id === id)!;
              setSize(id);
              setW(s.w);
              setH(s.h);
            }}
          />
          <div className="grid2">
            <MeasureField label={say('Width')} kind="length" value={w} min={0.2} max={60000} step={{ metric: 10, imperial: 10 }} onChange={setW} />
            <MeasureField label={say('Height')} kind="length" value={h} min={0.2} max={60000} step={{ metric: 10, imperial: 10 }} onChange={setH} />
          </div>
        </>
      )}
      <Segmented
        label={say('The sheet at first')}
        value={base}
        options={[
          { value: 'water', label: say('Sea: paint the land') },
          { value: 'land', label: say('Land: paint the water') },
        ]}
        onChange={setBase}
      />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="new-map-foot">
        {onBack && (
          <button className="btn ghost small" onClick={onBack} disabled={working}>
            <ArrowLeft size={13} /> {say('Back')}
          </button>
        )}
        <button className="btn primary" onClick={() => void create()} disabled={working}>
          <Brush size={14} /> {say('Create the drawn map')}
        </button>
      </div>
    </div>
  );
}
