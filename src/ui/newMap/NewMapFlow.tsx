import { ArrowLeft, Brush, Castle, Globe2, Map as MapIcon, Square, Upload, WandSparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { defaultPlanet, flatMap, FLAT_PRESETS, GRID_PRESETS, surfaceAreaKm2, type GridPreset } from '../../core/planet';
import { formatArea, formatLength, KM_PER_MI } from '../../core/units';
import { editor } from '../../editor/Editor';
import { importProject } from '../../editor/export/projectFile';
import { useEditor } from '../../store/editorStore';
import { MeasureField, Select, TextField } from '../controls/controls';
import { WorldPicker } from '../WorldPicker';
import { useTranslation } from 'react-i18next';
import { importDrawnFile } from '../../editor/drawn/create';
import { goToDrawn } from '../../editor/drawn/address';
import { snapshot } from '../../editor/export/image';
import { useSay } from '../../i18n/drawn';
import { useDoc } from '../../store/docStore';
import { NewDrawn } from '../drawn/NewDrawn';
import { Card } from './Card';
import { RealWorldBanner } from './RealWorldBanner';
import { RealWorldPicker } from './RealWorldPicker';

type Start = 'real' | 'generate' | 'world' | 'empty' | 'drawn';
type Kind = 'planet' | 'flat';

/**
 * How to begin a new map: take a region of the real Earth, generate one, start from a built-in world, or start
 * empty — as a planet or a flat map. Used on first launch and for New map.
 */
export function NewMapFlow({ onCancel, onCreated }: { onCancel?: () => void; onCreated?: () => void }) {
  const { t } = useTranslation();
  const say = useSay();
  const meta = useDoc((s) => s.meta);
  const units = useEditor((s) => s.units);
  const set = useEditor((s) => s.set);
  const notify = useEditor((s) => s.notify);
  const [start, setStart] = useState<Start | null>(null);
  const [kind, setKind] = useState<Kind>('planet');
  const [name, setName] = useState('');
  const [grid, setGrid] = useState<GridPreset>('standard');
  const [radius, setRadius] = useState(6371);
  const [maxE, setMaxE] = useState(10000);
  // separate starting sizes per unit system: 500 × 500 km, or 400 × 400 mi
  const startSide = units === 'imperial' ? 400 * KM_PER_MI : 500;
  const [widthKm, setWidthKm] = useState(startSide);
  const [heightKm, setHeightKm] = useState(startSide);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const planet = kind === 'flat' ? { ...flatMap(widthKm, heightKm, grid), maxElevation: maxE } : { ...defaultPlanet(grid), radiusKm: radius, maxElevation: maxE };
  const create = async () => {
    setWorking(true);
    setError(null);
    try {
      const fallback = start === 'generate' ? (kind === 'flat' ? t('New realm') : t('New world')) : kind === 'flat' ? t('New map') : t('New world');
      await editor.createMap(name.trim() || fallback, planet, { start: start === 'generate' ? 'generate' : 'empty' });
      onCreated?.();
      if (start === 'generate') set({ dialog: 'generate' });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  if (!start)
    return (
      <div className="new-map">
        <RealWorldBanner onClick={() => setStart('real')} />
        <div className="start-cards two">
          <Card icon={<WandSparkles size={22} />} title={t('Generate a world')} onClick={() => setStart('generate')}>
            {t('Continents, climates and rivers from a seed, as a planet or a flat map. Then edit everything.')}
          </Card>
          <Card icon={<Castle size={22} />} title={t('Built-in world')} onClick={() => setStart('world')}>
            {t('Ready-made settings such as an inland sea or an island walled by mountains, generated fresh for you.')}
          </Card>
          <Card icon={<MapIcon size={22} />} title={t('Empty map')} onClick={() => setStart('empty')}>
            {t('An ocean planet or a blank flat canvas. Raise the land yourself.')}
          </Card>
          <Card icon={<Brush size={22} />} title={say('Drawn map')} onClick={() => setStart('drawn')}>
            {say('A sheet to paint on: land, forests, mountains and towns as drawings, with no heights and no calculations.')}
          </Card>
        </div>
        <div className="new-map-foot">
          <button className="btn ghost small" onClick={() => fileRef.current?.click()} title={t('Open a .loremap project exported from Loremapper')}>
            <Upload size={13} /> {t('Import a project file…')}
          </button>
          {onCancel && (
            <button className="btn" onClick={onCancel}>
              {t('Cancel')}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            hidden
            accept=".loremap,.loredraw,.fantasymap,.zip"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                if (f.name.endsWith('.loredraw')) return goToDrawn(await importDrawnFile(f));
                await importProject(f);
                set({ welcome: false });
                onCreated?.();
              } catch (err) {
                notify(t('Import failed: {error}', { error: err instanceof Error ? err.message : String(err) }), 'error');
              }
            }}
          />
        </div>
      </div>
    );

  if (start === 'drawn') return <NewDrawn onBack={() => setStart(null)} tracing={meta && editor.renderer ? { name: meta.name, take: snapshot } : undefined} />;
  if (start === 'real') return <RealWorldPicker onBack={() => setStart(null)} onCreated={onCreated} />;
  if (start === 'world') return <WorldPicker onBack={() => setStart(null)} onCreated={onCreated} />;

  const back = (
    <button className="btn ghost small" onClick={() => setStart(null)} disabled={working}>
      <ArrowLeft size={13} /> {t('Back')}
    </button>
  );

  const flat = kind === 'flat';
  const cell = flat ? (planet.cellKm ?? 1) : (Math.PI * planet.radiusKm) / planet.gridHeight;
  return (
    <div className="new-map">
      <h3 className="gen-h">{start === 'generate' ? t('Generate a world on…') : t('An empty…')}</h3>
      <div className="start-cards two">
        <Card icon={<Globe2 size={20} />} title={t('Planet map')} on={!flat} onClick={() => setKind('planet')}>
          {t('A whole round world: wraps east–west, with poles, latitude and longitude.')}
        </Card>
        <Card icon={<Square size={20} />} title={t('Flat map')} on={flat} onClick={() => setKind('flat')}>
          {t('A rectangle of fixed size with the same scale everywhere: a kingdom, a region, a continent.')}
        </Card>
      </div>
      <TextField label={t('Name')} value={name} placeholder={flat ? t('New realm') : t('New world')} onChange={setName} />
      {flat ? (
        <>
          <div className="grid2">
            <MeasureField label={t('Width')} kind="length" value={widthKm} min={1} max={40000} step={{ metric: 10, imperial: 10 }} onChange={setWidthKm} />
            <MeasureField label={t('Height')} kind="length" value={heightKm} min={1} max={40000} step={{ metric: 10, imperial: 10 }} onChange={setHeightKm} />
          </div>
          <Select<GridPreset> label={t('Detail')} value={grid} options={(Object.keys(FLAT_PRESETS) as GridPreset[]).map((g) => ({ value: g, label: t(FLAT_PRESETS[g].label) }))} onChange={setGrid} />
          <p className="hint">
            {t('{w} × {h} · {cols} × {rows} cells of {cell}.', {
              w: formatLength(planet.gridWidth * cell, units),
              h: formatLength(planet.gridHeight * cell, units),
              cols: planet.gridWidth,
              rows: planet.gridHeight,
              cell: formatLength(cell, units),
            })}{' '}
            {t('The short side snaps to whole tiles. The size never changes when you switch units.')}
          </p>
        </>
      ) : (
        <>
          <div className="grid2">
            <MeasureField label={t('Planet radius')} kind="length" value={radius} min={500} max={70000} step={{ metric: 10, imperial: 10 }} onChange={setRadius} />
            <MeasureField label={t('Highest peaks')} kind="height" value={maxE} min={500} max={30000} step={{ metric: 100, imperial: 500 }} onChange={setMaxE} />
          </div>
          <Select<GridPreset> label={t('Detail')} value={grid} options={(Object.keys(GRID_PRESETS) as GridPreset[]).map((g) => ({ value: g, label: t(GRID_PRESETS[g].label) }))} onChange={setGrid} />
          <p className="hint">
            {t('Surface {area} (Earth: {earth}), about {cell} per cell. Only edited tiles use memory.', {
              area: formatArea(surfaceAreaKm2(planet), units),
              earth: formatArea(510.1e6, units),
              cell: formatLength(cell, units),
            })}
          </p>
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="new-map-foot">
        {back}
        <button className="btn primary" onClick={create} disabled={working}>
          {start === 'generate' ? (
            <>
              <WandSparkles size={14} /> {t('Create and generate…')}
            </>
          ) : (
            <>{flat ? t('Create empty map') : t('Create empty planet')}</>
          )}
        </button>
      </div>
    </div>
  );
}
