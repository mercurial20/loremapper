import { ChevronDown, Clock, Dices, LayoutGrid, LoaderCircle, WandSparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { seedFromString } from '../../core/math';
import { surfaceAreaKm2 } from '../../core/planet';
import { formatArea, formatHeight } from '../../core/units';
import { generateWorld, PreviewWorker, SMALL_MAP_KM, worldRequest, type GenerateOptions } from '../../editor/generate';
import { defaultWindFrom } from '../../terrain/gen/climate';
import { DEFAULT_GENERATOR, generatorInfo } from '../../terrain/generators/catalog';
import type { GenType, GeneratorId, Realism, RiverAmount, Surface, Template } from '../../terrain/generators/contract';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { Segmented, Slider, TextField, Toggle } from '../controls/controls';
import { GeneratorChoice } from './GeneratorChoice';
import { Modal } from './Modal';
import { useTranslation } from 'react-i18next';
import { N_ } from '../../i18n';

type Blob = [cx: number, cy: number, rx: number, ry: number, sea?: boolean];

interface Preset {
  id: string;
  label: string;
  desc: string;
  type: GenType;
  template: Template;
  /** adds land inside the current view instead of replacing the map */
  view?: boolean;
  /** default land share for this preset (planet setting when omitted) */
  land?: number;
  /** only meaningful on a planet (poles, opposite hemispheres) */
  planetOnly?: boolean;
  /** only on a flat map */
  flatOnly?: boolean;
  /** only on a small flat map (a region, made at its true size), or only on bigger maps and planets */
  size?: 'small' | 'large';
  /** a waterless world of one surface */
  surface?: Surface;
  glyph: Blob[];
}

const dots = (pts: [number, number, number][]): Blob[] => pts.map(([x, y, r]) => [x, y, r, r * 0.75]);

const PRESETS: Preset[] = [
  // ---- small flat maps (regions)
  { id: 'part', label: N_('Part of a continent'), desc: N_('The land runs on past the edges of the map, as a region of a continent; the sea on one side. Its ranges run off the map.'), type: 'continents', template: 'part', size: 'small', land: 0.68, glyph: [[40, 28, 50, 28], [8, 46, 14, 8]] },
  { id: 'coast', label: N_('Coast'), desc: N_('Land on one side of the map, sea on the other, the coast winding between.'), type: 'continents', template: 'coast', size: 'small', land: 0.5, glyph: [[25, 25, 30, 30]] },
  { id: 'peninsula', label: N_('Peninsula'), desc: N_('A tongue of land from one side of the map out into the sea, as Italy or Crimea.'), type: 'continents', template: 'peninsula', size: 'small', land: 0.3, glyph: [[50, 8, 14, 12], [50, 26, 9, 14]] },
  { id: 'inland', label: N_('Inland'), desc: N_('No sea at all: mountains, plains, plateaus and valleys, far from any coast.'), type: 'continents', template: 'inland', size: 'small', land: 1, glyph: [[50, 25, 52, 28]] },
  { id: 'isle', label: N_('Island'), desc: N_('One island in the sea, with a mountain massif or a volcano.'), type: 'continents', template: 'isle', size: 'small', land: 0.3, glyph: [[50, 25, 22, 14]] },
  { id: 'smallMainland', label: N_('Island and islets'), desc: N_('A large island with chains of small islands around it.'), type: 'continents', template: 'mainland', size: 'small', land: 0.35, glyph: [[46, 25, 22, 13], ...dots([[78, 12, 2.5], [82, 20, 2], [84, 30, 2.5], [16, 38, 2]])] },
  { id: 'smallArch', label: N_('Archipelago'), desc: N_('Many islands, large and small, and volcanic chains.'), type: 'archipelago', template: 'none', size: 'small', land: 0.16, glyph: dots([[24, 16, 5], [36, 22, 3.5], [50, 26, 4.5], [62, 30, 3], [72, 34, 4], [30, 32, 2.5], [66, 16, 2.5]]) },
  { id: 'smallSea', label: N_('Inner sea'), desc: N_('Lands ringing a sea in the middle of the map.'), type: 'continents', template: 'innerSea', size: 'small', land: 0.6, glyph: [[50, 25, 50, 26], [50, 25, 22, 12, true]] },
  { id: 'crater', label: N_('Meteorite crater'), desc: N_('A land struck by a meteorite long ago: a round crater with a lake in it, its rim a ring of hills, peaks standing out of the water.'), type: 'continents', template: 'crater', size: 'small', land: 1, glyph: [[50, 25, 52, 28], [50, 25, 16, 13, true], [50, 25, 2, 2]] },

  { id: 'continents', label: N_('Continents'), desc: N_('Three to six landmasses separated by oceans.'), type: 'continents', template: 'none', glyph: [[20, 17, 13, 8], [52, 31, 11, 9], [82, 16, 11, 7], [80, 39, 6, 4]] },
  { id: 'pangaea', label: N_('Supercontinent'), desc: N_('Almost all land joined in one huge continent.'), type: 'pangaea', template: 'none', glyph: [[46, 25, 31, 15], [88, 40, 3, 2]] },
  { id: 'twoWorlds', label: N_('Old & New World'), desc: N_('Two great landmasses on opposite sides of the planet.'), type: 'continents', template: 'twoWorlds', planetOnly: true, glyph: [[24, 24, 13, 17], [76, 26, 13, 16]] },
  { id: 'innerSea', label: N_('Inner sea'), desc: N_('Lands ringing a large sea in the middle, like the Mediterranean.'), type: 'continents', template: 'innerSea', glyph: [[50, 25, 34, 18], [50, 26, 17, 9, true], [92, 12, 4, 3]] },
  { id: 'polar', label: N_('Polar continent'), desc: N_('A frozen continent over one pole and smaller lands elsewhere.'), type: 'continents', template: 'polar', planetOnly: true, glyph: [[50, 3, 50, 8], [28, 33, 10, 7], [70, 36, 9, 6]] },
  { id: 'shattered', label: N_('Shattered continent'), desc: N_('A supercontinent breaking apart along rifts and narrow seas.'), type: 'continents', template: 'shattered', glyph: [[38, 19, 11, 8], [55, 27, 9, 8], [42, 35, 8, 6], [62, 13, 7, 5], [24, 30, 6, 5]] },
  { id: 'mainland', label: N_('Mainland & isles'), desc: N_('One large continent with island chains around it.'), type: 'continents', template: 'mainland', glyph: [[38, 25, 24, 14], ...dots([[72, 12, 2.5], [78, 18, 2], [82, 26, 3], [79, 35, 2], [86, 40, 2.5], [14, 42, 2]])] },
  {
    id: 'archWorld',
    label: N_('Ocean world'),
    desc: N_('Groups of islands scattered over a planet-wide ocean.'),
    type: 'archipelago',
    template: 'none',
    land: 0.08,
    glyph: dots([[14, 12, 4], [22, 16, 2.5], [18, 22, 2], [48, 30, 5], [56, 26, 3], [54, 36, 2.5], [80, 14, 3.5], [86, 20, 2], [76, 40, 3], [30, 40, 2.5]]),
  },
  {
    id: 'sand',
    label: N_('Sand planet'),
    desc: N_('No water at all: endless dunes over old ocean basins, rocky plateaus and mountain walls. New every time.'),
    type: 'continents',
    template: 'none',
    land: 0.45,
    surface: 'sand',
    glyph: [[24, 18, 14, 9], [64, 30, 20, 10], [86, 12, 7, 5]],
  },
  {
    id: 'snow',
    label: N_('Snow planet'),
    desc: N_('No open water: snowfields and frozen basins, with bare ground on windswept ridges and slopes. New every time.'),
    type: 'continents',
    template: 'none',
    land: 0.45,
    surface: 'snow',
    glyph: [[30, 20, 18, 10], [72, 32, 16, 9], [84, 10, 6, 4]],
  },
  { id: 'island', label: N_('Island'), desc: N_('Adds one island in the current view, keeping the rest of the map.'), type: 'island', template: 'none', view: true, land: 0.35, glyph: [[50, 25, 17, 11]] },
  {
    id: 'archipelago',
    label: N_('Archipelago'),
    desc: N_('Adds a chain of islands in the current view, keeping the rest of the map.'),
    type: 'archipelago',
    template: 'none',
    view: true,
    land: 0.18,
    glyph: dots([[28, 16, 5], [40, 20, 3.5], [50, 26, 4.5], [60, 31, 3], [70, 34, 4], [34, 30, 2.5], [64, 18, 2.5]]),
  },
];

/** The dialog's small pictures of a world: this many cells (a flat map keeps its own proportions). */
const PREVIEW = { W: 512, H: 256 };

const REALISM: { value: Realism; label: string; desc: string }[] = [
  { value: 'easy', label: N_('Easy'), desc: N_('Tectonic plates raise the land and rivers wear it into valleys and ridges; winds, rain shadows, rivers and biomes.') },
  { value: 'medium', label: N_('Medium'), desc: N_('Lets the river network settle further, for longer rivers and cleaner valleys.') },
  { value: 'high', label: N_('High'), desc: N_('Settles the river network fully and rounds ridges by soil creep.') },
  { value: 'ultra', label: N_('Ultra'), desc: N_('Also carves fine valleys at full resolution. The slowest option.') },
];

/** Flat maps: the climate at the map's centre, as a latitude on an Earth-like world. */
const CLIMATE_ZONES = [
  { value: '10', label: N_('Tropical') },
  { value: '27', label: N_('Dry belt') },
  { value: '45', label: N_('Temperate') },
  { value: '60', label: N_('Cold') },
  { value: '72', label: N_('Polar') },
];

const describe = (v: number, labels: string[]) => labels[Math.min(labels.length - 1, Math.floor(((v + 1) / 2) * labels.length))];

function Glyph({ blobs, view, surface }: { blobs: Blob[]; view?: boolean; surface?: Surface }) {
  return (
    <svg className={'preset-glyph' + (surface ? ' ' + surface : '')} viewBox="0 0 100 50" aria-hidden>
      <rect width="100" height="50" rx="4" className={surface ? 'ground' : 'sea'} />
      {blobs.map(([cx, cy, rx, ry, sea], i) => (
        <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} className={sea ? 'sea' : 'land'} />
      ))}
      {view && <rect x="12" y="6" width="76" height="38" rx="3" className="frame" />}
    </svg>
  );
}

function randomSeed() {
  const words = ['amber', 'basalt', 'cinder', 'drake', 'ember', 'fjord', 'gale', 'hollow', 'ivory', 'jade', 'kestrel', 'lumen', 'mire', 'north', 'onyx', 'pale', 'quartz', 'rune', 'sable', 'thorn'];
  const w = () => words[Math.floor(Math.random() * words.length)];
  return `${w()}-${w()}-${Math.floor(Math.random() * 1000)}`;
}
const seedNumber = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) >>> 0 : seedFromString(s));

function PreviewCanvas({ image, busy, className, aspect }: { image: ImageData | null; busy: boolean; className?: string; aspect?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !image) return;
    c.width = image.width;
    c.height = image.height;
    c.getContext('2d')!.putImageData(image, 0, 0);
  }, [image]);
  return (
    <div className={'gen-preview ' + (className ?? '')} style={aspect ? { aspectRatio: aspect } : undefined}>
      <canvas ref={ref} />
      {busy && (
        <span className="gen-preview-busy">
          <LoaderCircle className="spin" size={18} />
        </span>
      )}
    </div>
  );
}

export function GenerateDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const units = useEditor((s) => s.units);
  const planet = useDoc((s) => s.meta?.planet);
  // a small flat map (a region at its true size)
  const smallMap = planet?.mapType === 'flat' && Math.max(planet.gridWidth, planet.gridHeight) * (planet.cellKm ?? 1) < SMALL_MAP_KM;
  const [presetId, setPresetId] = useState(() => (smallMap ? 'part' : 'continents'));
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const [generator, setGenerator] = useState<GeneratorId>(DEFAULT_GENERATOR);
  const [realism, setRealism] = useState<Realism>('medium');
  const [seed, setSeed] = useState(randomSeed);
  // (the land share of the preset chosen at first, as when a preset is picked)
  // (a big flat map's land as on Earth, 29 %; a planet's own setting otherwise)
  const defaultLand = planet?.mapType === 'flat' && !smallMap ? 0.3 : (planet?.landFraction ?? 0.29);
  const [land, setLand] = useState(() => PRESETS.find((p) => p.id === presetId)?.land ?? defaultLand);
  // (a region's highest peaks as an average range's, a few km; a whole world's, its highest range's)
  const [mountains, setMountains] = useState(smallMap ? 0.4 : 0.75);
  const [ranges, setRanges] = useState(0.5);
  // (the mountains' age: in the middle, as the world's plates left them)
  const [age, setAge] = useState(0);
  // the middle of the "Hills" setting is land as on Earth (its value for the generator: 0.35)
  const [hills, setHills] = useState(0.5);
  const rough = hills < 0.5 ? hills * 0.7 : 0.35 + (hills - 0.5) * 1.3;
  const [warmth, setWarmth] = useState(0);
  // flat maps: the prevailing wind (its quarter follows the climate belt until it is set)
  const [windFrom, setWindFrom] = useState<number | null>(null);
  const [windStrength, setWindStrength] = useState(0.5);
  const [windHumidity, setWindHumidity] = useState(0);
  const [windTemp, setWindTemp] = useState(0);
  const [wetness, setWetness] = useState(0);
  const [rivers, setRivers] = useState<RiverAmount>('normal');
  const [biomes, setBiomes] = useState(true);
  const [settlements, setSettlements] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const flat = planet?.mapType === 'flat';
  const [climateLat, setClimateLat] = useState('45');
  const windFromNow = windFrom ?? defaultWindFrom(Number(climateLat));
  const wind = useMemo(() => (flat ? { fromDeg: windFromNow, strength: windStrength, humidity: windHumidity, temp: windTemp } : undefined), [flat, windFromNow, windStrength, windHumidity, windTemp]);
  const [variants, setVariants] = useState<{ seed: string; image: ImageData | null }[] | null>(null);
  const [preview, setPreview] = useState<ImageData | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const worker = useRef<PreviewWorker | null>(null);
  const close = () => set({ dialog: null });

  useEffect(() => {
    worker.current = new PreviewWorker();
    return () => worker.current?.dispose();
  }, []);

  const choosePreset = (p: Preset) => {
    setPresetId(p.id);
    // every visit to a waterless planet is a new one
    if (p.surface) setSeed(randomSeed());
    setLand(p.land ?? defaultLand);
    setVariants(null);
  };

  // everything chosen here but the seed (the dialog also shows the same choices by other seeds)
  const chosen = useMemo<Omit<GenerateOptions, 'seed'>>(
    () => ({ generator, type: preset.type, template: preset.template, realism, landFraction: land, mountains, ranges, mountainAge: age, roughness: rough, warmth, wetness, biomes, rivers, settlements, region: preset.view ? 'view' : 'world', climateLat: Number(climateLat), surface: preset.surface, wind }),
    [generator, preset, realism, land, mountains, ranges, age, rough, warmth, wetness, biomes, rivers, settlements, climateLat, wind],
  );
  const options = (s: string): GenerateOptions => ({ ...chosen, seed: seedNumber(s) });

  // live preview of exactly this seed and these settings (shape and climate; rivers and erosion are added on generate)
  const previewOptions = useMemo<GenerateOptions | null>(
    () =>
      preset.view
        ? null
        : { generator, type: preset.type, template: preset.template, realism: 'easy', seed: seedNumber(seed), landFraction: land, mountains, ranges, mountainAge: age, roughness: rough, warmth, wetness, biomes, rivers: 'none', settlements: false, region: 'world', climateLat: Number(climateLat), surface: preset.surface, wind },
    [generator, preset, seed, land, mountains, ranges, age, rough, warmth, wetness, biomes, climateLat, wind],
  );
  useEffect(() => {
    if (!previewOptions) return;
    let live = true;
    const t = setTimeout(() => {
      setPreviewBusy(true);
      void worker.current?.render(generator, worldRequest(previewOptions, PREVIEW)).then((img) => {
        if (!live) return;
        if (img) setPreview(img);
        setPreviewBusy(false);
      });
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [previewOptions, generator]);

  const showVariants = () => {
    const seeds = Array.from({ length: 6 }, randomSeed);
    setVariants(seeds.map((s) => ({ seed: s, image: null })));
    seeds.forEach((s, i) => {
      void worker.current?.render(generator, worldRequest(options(s), PREVIEW)).then((img) => {
        setVariants((v) => (v && v[i]?.seed === s ? v.map((x, k) => (k === i ? { ...x, image: img } : x)) : v));
      });
    });
  };

  const go = () => {
    const o = options(seed);
    close();
    void generateWorld(o);
  };

  const r = REALISM.find((x) => x.value === realism)!;
  // what the chosen generator says of the map asked for: how long it takes, and whether the realism tells on it
  const info = generatorInfo(generator);
  const asked = useMemo(() => worldRequest({ ...chosen, seed: seedNumber(seed) }), [chosen, seed]);
  const timeAt = (level: Realism) => {
    const s = info.seconds({ ...asked, choices: { ...asked.choices, realism: level } });
    return s < 60 ? t('≈ {n} s', { n: Math.max(1, Math.round(s)) }) : t('≈ {n} min', { n: Math.round(s / 60) });
  };
  const byRealism = info.realism(asked);
  const mapKm2 = planet ? surfaceAreaKm2(planet) : 510e6;
  // a small flat map is a region: its own kinds of land (no continents fit in it)
  const small = flat && !!planet && Math.max(planet.gridWidth, planet.gridHeight) * (planet.cellKm ?? 1) < SMALL_MAP_KM;
  const world = PRESETS.filter((p) => !p.view && !(flat && p.planetOnly) && !(!flat && p.flatOnly) && (p.size === undefined || (p.size === 'small') === small) && !(small && !p.size && !p.surface));
  const aspect = flat && planet ? `${planet.gridWidth} / ${planet.gridHeight}` : '2 / 1';
  const inView = PRESETS.filter((p) => p.view);
  const card = (p: Preset) => (
    <button key={p.id} className={'preset-card' + (p.id === presetId ? ' on' : '')} onClick={() => choosePreset(p)} title={t(p.desc)}>
      <Glyph blobs={p.glyph} view={p.view} surface={p.surface} />
      <span>{t(p.label)}</span>
    </button>
  );

  return (
    <Modal
      title={t('Generate world')}
      wide
      onClose={close}
      footer={
        <div className="btn-row end">
          <span className="gen-foot-hint">
            <Clock size={13} /> {byRealism.applies ? t('{level}: {time} · you can undo it', { level: t(r.label), time: timeAt(realism) }) : t('{time} · you can undo it', { time: timeAt(realism) })}
          </span>
          <button className="btn" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="btn primary" onClick={go}>
            <WandSparkles size={14} /> {t('Generate')}
          </button>
        </div>
      }
    >
      <div className="gen-layout">
        <div className="gen-left">
          <GeneratorChoice value={generator} onChange={setGenerator} />
          <h3 className="gen-h">
            {flat ? t('Whole map') : t('Whole planet')} <small>{t('replaces the map')}</small>
          </h3>
          <div className="preset-grid">{world.map(card)}</div>
          <h3 className="gen-h">
            {t('In the current view')} <small>{t('adds to the map')}</small>
          </h3>
          <div className="preset-grid two">{inView.map(card)}</div>
          <p className="hint">{t(preset.desc)}</p>

          {flat && (
            <>
              <h3 className="gen-h">{t('Climate')}</h3>
              <Segmented value={climateLat} onChange={setClimateLat} options={CLIMATE_ZONES.map((z) => ({ ...z, label: t(z.label) }))} />
            </>
          )}
          {byRealism.applies ? (
            <>
              <h3 className="gen-h">{t('Realism')}</h3>
              <Segmented value={realism} onChange={setRealism} options={REALISM.map((x) => ({ value: x.value, label: t(x.label), title: `${t(x.desc)} (${timeAt(x.value)})` }))} />
              <p className="hint">
                {t(r.desc)} <b>{timeAt(realism)}</b>
                {(realism === 'high' || realism === 'ultra') && ' — this can take a while; you can cancel it.'}
              </p>
            </>
          ) : (
            <>
              <h3 className="gen-h">{t(byRealism.title)}</h3>
              <p className="hint">
                {t(byRealism.note)} <b>{timeAt(realism)}</b>
              </p>
            </>
          )}
        </div>

        <div className="gen-right">
          {preset.view ? (
            <div className="gen-preview placeholder">
              <Glyph blobs={preset.glyph} view />
              <p className="hint">{t('Land is generated inside what you see on the map now. Zoom or pan first to choose where it goes.')}</p>
            </div>
          ) : (
            <PreviewCanvas image={preview} busy={previewBusy} aspect={aspect} />
          )}
          <div className="seed-row">
            <TextField label={t('Seed')} value={seed} onChange={setSeed} />
            <button className="icon-btn" title={t('Random seed')} onClick={() => setSeed(randomSeed())}>
              <Dices size={18} />
            </button>
            {!preset.view && (
              <button className="btn small" title={t('Show six other seeds with these settings')} onClick={showVariants}>
                <LayoutGrid size={13} /> {t('Variants')}
              </button>
            )}
          </div>
          {variants && !preset.view && (
            <div className="variant-grid">
              {variants.map((v) => (
                <button key={v.seed} className={'variant' + (v.seed === seed ? ' on' : '')} onClick={() => setSeed(v.seed)} title={`Seed ${v.seed}`}>
                  <PreviewCanvas image={v.image} busy={!v.image} aspect={aspect} />
                </button>
              ))}
            </div>
          )}
          <p className="hint">{t('Same seed and settings always give the same world in this version of Loremapper.')}</p>
        </div>
      </div>

      <button className={'gen-advanced-toggle' + (advanced ? ' open' : '')} onClick={() => setAdvanced(!advanced)}>
        <ChevronDown size={14} /> {t('Advanced settings')}
      </button>
      {advanced && (
        <div className="gen-advanced">
          {preset.view ? (
            <Slider label={t('Land in view')} value={land} min={0.05} max={0.7} onChange={setLand} format={(v) => `${Math.round(v * 100)}%`} />
          ) : (
            <Slider label={flat ? t('Land') : t('Land (true surface area)')} value={land} min={0.03} max={0.7} onChange={setLand} format={(v) => `${Math.round(v * 100)}% · ${formatArea(v * mapKm2, units)}`} />
          )}
          <Slider label={t('Mountain height')} value={mountains} min={0} max={1} onChange={setMountains} format={(v) => t('up to {h}', { h: formatHeight(v * (planet?.maxElevation ?? 10000) * 0.95, units) })} />
          <Slider label={t('Mountain ranges')} value={ranges} min={0} max={1} onChange={setRanges} format={(v) => (v < 0.03 ? t('None') : describe(v * 2 - 1, [t('Few'), t('Some'), t('As on Earth'), t('Many'), t('Mostly mountains')]))} />
          {info.mountainAge && <Slider label={t('Mountain age')} value={age} min={-1} max={1} onChange={setAge} format={(v) => describe(v, [t('Young: high and sharp'), t('Younger'), t('As the world has them'), t('Older'), t('Ancient: low and worn')])} />}
          <Slider label={t('Hills')} value={hills} min={0} max={1} onChange={setHills} format={(v) => describe(v * 2 - 1, [t('Flat plains'), t('Gentle'), t('As on Earth'), t('Hilly'), t('Rugged')])} />
          <Slider label={t('Temperature')} value={warmth} min={-1} max={1} onChange={setWarmth} format={(v) => describe(v, [t('Ice age'), t('Cool'), t('Earth-like'), t('Earth-like'), t('Warm'), t('Hothouse')])} />
          <Slider label={t('Rainfall')} value={wetness} min={-1} max={1} onChange={setWetness} format={(v) => describe(v, [t('Arid'), t('Dry'), t('Earth-like'), t('Earth-like'), t('Wet'), t('Lush')])} />
          {flat && !preset.surface && (
            <>
              <Slider label={t('Wind from')} value={windFromNow} min={0} max={345} step={15} onChange={setWindFrom} format={(v) => [t('North'), t('Northeast'), t('East'), t('Southeast'), t('South'), t('Southwest'), t('West'), t('Northwest')][Math.round(v / 45) % 8]} />
              <Slider label={t('Wind strength')} value={windStrength} min={0} max={1} onChange={setWindStrength} format={(v) => describe(v * 2 - 1, [t('Calm'), t('Moderate'), t('Strong')])} />
              <Slider label={t('Wind humidity')} value={windHumidity} min={-1} max={1} onChange={setWindHumidity} format={(v) => describe(v, [t('Dry air'), t('Usual'), t('Moist air')])} />
              <Slider label={t('Wind temperature')} value={windTemp} min={-1} max={1} onChange={setWindTemp} format={(v) => describe(v, [t('Cold air'), t('Usual'), t('Warm air')])} />
            </>
          )}
          <Segmented
            label={t('Rivers')}
            value={rivers}
            onChange={setRivers}
            options={[
              { value: 'none', label: t('None') },
              { value: 'few', label: t('Few') },
              { value: 'normal', label: t('Normal') },
              { value: 'many', label: t('Many') },
            ]}
          />
          <Toggle label={t('Paint biomes by climate')} checked={biomes} onChange={setBiomes} />
          <Toggle label={t('Scatter named settlements')} checked={settlements} onChange={setSettlements} />
        </div>
      )}
    </Modal>
  );
}
