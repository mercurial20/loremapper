import { ArrowLeft, Brush, LoaderCircle, WandSparkles } from 'lucide-react';
import { useState } from 'react';
import { formatLength } from '../../core/units';
import { goToDrawn } from '../../editor/drawn/address';
import { createDrawn } from '../../editor/drawn/create';
import { generateDrawn } from '../../editor/drawn/generate';
import { useSay } from '../../i18n/drawn';
import { useEditor } from '../../store/editorStore';
import type { Sketch } from '../../terrain/drawn/sketch';
import { MeasureField, Segmented, TextField } from '../controls/controls';
import { firstWish, GenerateDrawn } from './GenerateDrawn';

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

/** A new drawn map: generated, or a clean sheet of some size, or one with a picture of the open map to trace from. */
export function NewDrawn({ onBack, tracing, trace = false }: { onBack?: () => void; tracing?: Tracing; trace?: boolean }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const [name, setName] = useState('');
  const [size, setSize] = useState<Size>('continent');
  const [w, setW] = useState(3000);
  const [h, setH] = useState(2000);
  const [base, setBase] = useState<'water' | 'land'>('water');
  const [how, setHow] = useState<'generate' | 'blank' | 'trace'>(trace && tracing ? 'trace' : 'generate');
  const [region, setRegion] = useState<'view' | 'world'>('view');
  const [wish, setWish] = useState(firstWish);
  const [made, setMade] = useState<Sketch | null>(null);
  const [built, setBuilt] = useState<[number, number] | null>(null);
  const [names, setNames] = useState<'yes' | 'no'>('no');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setWorking(true);
    setError(null);
    try {
      if (how === 'generate') {
        const { build, ...asked } = wish;
        return goToDrawn(await generateDrawn({ name: name.trim() || say('New drawn map'), wish: { ...asked, w: w * 1000, h: h * 1000 }, build, made: made ?? undefined, onProgress: (n, of) => setBuilt([n, of]) }));
      }
      const shot = how === 'trace' && tracing ? await tracing.take({ region, names: names === 'yes' }) : null;
      goToDrawn(await createDrawn({ name: name.trim() || (shot ? tracing!.name : say('New drawn map')), w: shot ? shot.w : w * 1000, h: shot ? shot.h : h * 1000, base, picture: shot?.blob }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setWorking(false);
      setBuilt(null);
    }
  };
  return (
    <div className="new-map dm-new">
      <Segmented
        value={how}
        options={[
          { value: 'generate', label: say('Generate a map') },
          { value: 'blank', label: say('A clean sheet') },
          ...(tracing ? [{ value: 'trace' as const, label: say('Trace the open map') }] : []),
        ]}
        onChange={setHow}
      />
      <div className="dm-new-head">
        <TextField label={say('Name')} value={name} placeholder={how === 'trace' && tracing ? tracing.name : say('New drawn map')} onChange={setName} />
        {how !== 'trace' && (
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
            <MeasureField label={say('Width')} kind="length" value={w} min={0.2} max={60000} step={{ metric: 10, imperial: 10 }} onChange={setW} />
            <MeasureField label={say('Height')} kind="length" value={h} min={0.2} max={60000} step={{ metric: 10, imperial: 10 }} onChange={setH} />
          </>
        )}
      </div>
      {how === 'generate' && <GenerateDrawn wish={wish} w={w * 1000} h={h * 1000} onWish={setWish} onMade={setMade} />}
      {how === 'trace' && tracing && (
        <>
          <Segmented
            label={say('Trace the open map “{name}”', { name: tracing.name })}
            value={region}
            options={[
              { value: 'view', label: say('What is in view') },
              { value: 'world', label: say('The whole of it') },
            ]}
            onChange={setRegion}
          />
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
      )}
      {how !== 'generate' && (
        <>
          <Segmented
            label={say('The sheet at first')}
            value={base}
            options={[
              { value: 'water', label: say('Sea: paint the land') },
              { value: 'land', label: say('Land: paint the water') },
            ]}
            onChange={setBase}
          />
          <p className="hint">{say('A sheet to paint on with a brush: land, seas, forests, mountains and towns as drawings. There are no heights in it and nothing is worked out: all lies where you put it. It is a map of its own kind and does not turn into a world’s map.')}</p>
        </>
      )}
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
          {working ? <LoaderCircle size={14} className="spin" /> : how === 'generate' ? <WandSparkles size={14} /> : <Brush size={14} />} {built ? say('Building the settlements: {n} of {of}', { n: built[0], of: built[1] }) : say('Create the drawn map')}
        </button>
      </div>
    </div>
  );
}
