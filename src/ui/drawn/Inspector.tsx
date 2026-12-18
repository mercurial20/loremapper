import { CloudFog, Copy, Eye, HatGlasses, EyeOff, ImagePlus, LocateFixed, Lock, LockOpen, LogIn, LogOut, PaintBucket, RefreshCw, Trash2, Type, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatArea, formatLength } from '../../core/units';
import { areaOf, changedAll, changePicked, changeThing, duplicatePicked, freePicks, liveThing, markPicked, nameRealm, turnPicked, writeRealm } from '../../editor/drawn/edit';
import { coverPicked } from '../../editor/drawn/fog';
import { coverRegion, nameOf, nameRegion, removeRegion } from '../../editor/drawn/region';
import { session } from '../../editor/drawn/session';
import { enterPlace, leavePlace } from '../../editor/drawn/settle';
import { useSay, W_ } from '../../i18n/drawn';
import { BIOME_PACK } from '../../model/drawn/biomes';
import { alongOf } from '../../model/drawn/lines';
import type { Region } from '../../model/drawn/regions';
import { LOOKS } from '../../model/drawn/looks';
import { DRAWN_STYLES } from '../../render/drawn/styles';
import type { LabelFont } from '../../model/types';
import { FONT_LABEL } from '../../render/fonts';
import { PLACE_SIGNS, type DrawnLabel, type DrawnLine, type DrawnPlace, type Kept, type PlaceMark, type PlaceSign, type RoadRank, type Stamp } from '../../model/drawn/types';
import { coreBox } from '../../render/drawn/mass';
import { symbolOf } from '../../render/drawn/names';
import { drawSign, signOf } from '../../render/drawn/signs';
import { picksOf, useDrawn } from '../../store/drawn';
import { useEditor } from '../../store/editorStore';
import { ColorField, Section, Segmented, Select, Slider, TextField, Toggle } from '../controls/controls';
import { deletePicked } from './askDelete';
import { usePlaceBytes } from './weight';
import { regionKind } from './regionKind';
import { kindLabel } from '../../editor/geography/names';
import { formatBytes } from '../../editor/areas';
import { PickedHouses, PickedPlot } from './BuildPanel';
import { ArtGrid, FileButton } from './common';
import { CROSSINGKIND, RESOURCE, ROADUSE, ROLE } from './societyWords';
import { useBuiltWords, useKindWord } from './Places';
import { RiverWidth } from '../panels/RiverWidth';
import { REALM_COLORS, useArtName, useDashes, useLooks, useThingName } from './words';

/** What is picked on the map, over the map's right side. Sliders show at once and make one step when let go. */

const deg = (v: number) => `${Math.round((v * 180) / Math.PI)}°`;
const commit = () => useDrawn.getState().commit('');
/** Enter and Esc end the writing of a name, so that the next key is a tool's again. */
const writtenOut = (e: KeyboardEvent<HTMLElement>) => {
  if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLElement).blur();
};

function StampForm({ v }: { v: Stamp }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const name = useArtName();
  const role = session.pack.art.roles.get(v.art);
  const n = role?.variants.length ?? 1;
  return (
    <>
      <div className="dm-preview">
        <img src={session.artUrl(v.art, v.variant) ?? ''} alt="" style={{ transform: v.flip ? 'scaleX(-1)' : undefined }} />
        <b>{name(v.art)}</b>
      </div>
      <Slider label={say('Height of the drawing')} value={v.size} min={1} max={2e6} log format={(x) => formatLength(x / 1000, units)} onChange={(size) => liveThing('stamp', v.id, { size })} />
      <Slider label={say('Turned')} value={v.rot ?? 0} min={-Math.PI} max={Math.PI} step={Math.PI / 36} format={deg} onChange={(rot) => liveThing('stamp', v.id, { rot: Math.abs(rot) < 0.01 ? undefined : rot })} />
      <Toggle label={say('Mirrored')} checked={!!v.flip} onChange={(flip) => changeThing('stamp', v.id, { flip })} />
      {n > 1 && (
        <button className="btn small" onClick={() => changeThing('stamp', v.id, { variant: (v.variant % n) + 1 })}>
          <RefreshCw size={13} /> {say('Another drawing')}
        </button>
      )}
    </>
  );
}

function LineForm({ v }: { v: DrawnLine }) {
  const say = useSay();
  // (the colour a road is drawn in that has none of its own: the swatch to go back to it)
  const ROAD_INK = useDrawn((s) => DRAWN_STYLES[s.doc!.view.style].road);
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const len = alongOf(v)(1) / 1000;
  const dashes = useDashes();
  const realm = v.kind === 'border' && !!v.closed;
  const written = useDrawn((s) => Object.values(s.doc?.labels ?? {}).some((l) => l.of === v.id));
  return (
    <>
      {(v.use || v.crossing || v.seasonal) && <p className="hint">{[v.use && say(ROADUSE[v.use]), v.crossing && say(CROSSINGKIND[v.crossing]), v.seasonal && say('Seasonal river')].filter(Boolean).join(' · ')}</p>}
      {realm ? (
        <>
          <div onBlur={commit} onKeyDown={writtenOut}>
            <TextField label={say('Name of the realm')} value={v.name ?? ''} placeholder={say('New realm')} onChange={(t) => nameRealm(v.id, t)} />
          </div>
          <button className="btn small" onClick={() => writeRealm(v)}>
            <Type size={13} /> {written ? say('Take its name off the map') : say('Write its name on the map')}
          </button>
        </>
      ) : (
        <div onBlur={commit} onKeyDown={writtenOut}>
          <TextField label={t('Name')} value={v.name ?? ''} placeholder={v.kind === 'river' ? t('e.g. River Ael') : v.kind === 'border' ? t('e.g. The Northern March') : t('e.g. King’s Road')} onChange={(name) => liveThing('line', v.id, { name })} />
        </div>
      )}
      {!!v.name?.trim() && v.kind !== 'slope' && (
        <>
          <Toggle label={t('Show name on map')} checked={v.showName ?? true} onChange={(showName) => changeThing('line', v.id, { showName })} />
          {(v.showName ?? true) && <Slider label={t('Name along it')} value={v.nameAt ?? 0.5} min={0.05} max={0.95} step={0.01} format={(x) => `${Math.round(x * 100)}%`} onChange={(nameAt) => liveThing('line', v.id, { nameAt })} />}
        </>
      )}
      <p className="hint">
        {say('Length {len}', { len: formatLength(len, units) })}
        {v.closed && ` · ${say('area {area}', { area: formatArea(areaOf(v.pts) / 1e6, units) })}`}
      </p>
      {v.kind === 'road' && !v.place && (
        <Segmented<RoadRank>
          label={say('Kind of road')}
          value={v.rank ?? 'road'}
          options={[
            { value: 'trail', label: say('Trail') },
            { value: 'road', label: say('Road') },
            { value: 'highway', label: say('Highway') },
          ]}
          onChange={(rank) => changeThing('line', v.id, { rank })}
        />
      )}
      {v.kind === 'river' && <RiverWidth value={v.width} onChange={(width) => changeThing('line', v.id, { width })} />}
      {v.kind === 'road' && <Slider label={say('Width')} value={v.width} min={1} max={60} log format={(x) => formatLength(x / 1000, units)} onChange={(width) => liveThing('line', v.id, { width })} />}
      <Slider label={say('Winding')} value={v.wind} min={0} max={1.5} step={0.05} format={(x) => `${Math.round(x * 100)}%`} onChange={(wind) => liveThing('line', v.id, { wind })} />
      {v.kind === 'slope' && (
        <>
          <Slider label={say('Width')} value={v.width} min={1} max={2e5} log format={(x) => formatLength(x / 1000, units)} onChange={(width) => liveThing('line', v.id, { width })} />
          <Toggle label={say('Slopes both ways')} checked={!!v.both} onChange={(both) => changeThing('line', v.id, { both: both || undefined })} hint={say('A ridge, a rampart, the rim of a crater')} />
          <button className="btn small" onClick={() => changeThing('line', v.id, { pts: [...v.pts].reverse() })}>
            <RefreshCw size={13} /> {say('Let it fall the other way')}
          </button>
        </>
      )}
      {v.kind === 'river' && <Toggle label={t('Taper from source to mouth')} checked={!v.even} onChange={(taper) => changeThing('line', v.id, { even: !taper })} />}
      {v.kind === 'river' && (
        <button className="btn small" onClick={() => changeThing('line', v.id, { pts: [...v.pts].reverse() })}>
          <RefreshCw size={13} /> {say('Let it flow the other way')}
        </button>
      )}
      {(v.kind === 'border' || v.kind === 'route') && <ColorField label={say('Colour')} value={v.color ?? '#8c2f24'} swatches={REALM_COLORS} onChange={(color) => changeThing('line', v.id, { color })} />}
      {/* (a road of the country may have a colour of its own, as on a world's map; none: the style's ink) */}
      {v.kind === 'road' && !v.place && (
        <>
          <ColorField label={t('Colour')} value={v.color ?? ROAD_INK} swatches={[ROAD_INK, '#8c2f24', '#a0703c', '#2f5d8c', '#3a2717']} onChange={(color) => changeThing('line', v.id, { color: color === ROAD_INK ? undefined : color })} />
          <button className="btn small" onClick={() => changeThing('line', v.id, { pts: [...v.pts].reverse() })}>
            <RefreshCw size={13} /> {t('Reverse direction')}
          </button>
        </>
      )}
      {v.kind === 'border' && <Segmented value={v.dash ?? 'mixed'} options={dashes} onChange={(dash) => changeThing('line', v.id, { dash })} />}
      {realm && <Slider label={say('Colour of the realm’s ground')} value={v.fill ?? 0.09} min={0} max={0.6} step={0.01} format={(x) => `${Math.round(x * 100)}%`} onChange={(fill) => liveThing('line', v.id, { fill })} />}
      <p className="hint">{say('Drag its points. A double click on the line adds a point, on a point takes it away.')}</p>
    </>
  );
}

function LabelForm({ v }: { v: DrawnLabel }) {
  const say = useSay();
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const looks = useLooks();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  // (a new name is typed over at once)
  useEffect(() => {
    if (ref.current?.value === say('New name')) ref.current.select();
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [v.id]);
  return (
    <>
      <div onBlur={commit} onKeyDown={writtenOut}>
        <TextField ref={ref} label={t('Text')} value={v.text} onChange={(text) => liveThing('label', v.id, { text })} />
      </div>
      <Segmented value={v.look} options={looks} onChange={(look) => changeThing('label', v.id, { look })} />
      <Select<LabelFont> label={t('Font')} value={v.font ?? LOOKS[v.look].family} options={(Object.keys(FONT_LABEL) as LabelFont[]).map((f) => ({ value: f, label: t(FONT_LABEL[f]) }))} onChange={(font) => changeThing('label', v.id, { font })} />
      <div className="ns-chips">
        <button className={'chip' + (v.caps ?? LOOKS[v.look].caps ? ' on' : '')} aria-pressed={v.caps ?? LOOKS[v.look].caps} onClick={() => changeThing('label', v.id, { caps: !(v.caps ?? LOOKS[v.look].caps) })}>
          {t('Capitals')}
        </button>
        <button className={'chip' + (v.italic ?? LOOKS[v.look].italic ? ' on' : '')} aria-pressed={v.italic ?? LOOKS[v.look].italic} onClick={() => changeThing('label', v.id, { italic: !(v.italic ?? LOOKS[v.look].italic) })}>
          {t('Italic')}
        </button>
      </div>
      <Slider label={t('Size on the map')} value={v.size} min={0.5} max={1.5e6} log format={(x) => formatLength(x / 1000, units)} onChange={(size) => liveThing('label', v.id, { size })} />
      <Slider label={t('Rotation')} value={v.rot} min={-Math.PI / 2} max={Math.PI / 2} step={Math.PI / 90} format={deg} onChange={(rot) => liveThing('label', v.id, { rot })} />
      <Slider label={t('Curve')} value={v.arc} min={-1} max={1} step={0.05} format={(x) => `${Math.round(x * 100)}%`} onChange={(arc) => liveThing('label', v.id, { arc })} />
      <Slider label={t('Spacing')} value={v.gap ?? 0} min={0} max={1.5} step={0.05} format={(x) => `${Math.round(x * 100)}%`} onChange={(gap) => liveThing('label', v.id, { gap })} />
      <Toggle label={t('Halo')} checked={!v.plain} onChange={(edge) => changeThing('label', v.id, { plain: edge ? undefined : true })} />
      <ColorField label={say('Colour')} value={v.color ?? '#3a2717'} swatches={['#3a2717', '#24494b', '#8c2f24', '#2f5d8c', '#f6ecd2']} onChange={(color) => changeThing('label', v.id, { color })} />
    </>
  );
}

/** A sign of the map as a picture on its button. */
function SignPicture({ sign }: { sign: PlaceSign }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.clearRect(0, 0, 56, 56);
    drawSign(ctx, sign, 28, 28, 15, '#3a2717', '#f6ecd2');
  }, [sign]);
  return <canvas ref={ref} width={56} height={56} />;
}

/** How a place is seen from afar: as the map has it, by one of a map's signs, by a drawing from the gallery or of one's own, or by itself. */
function FromAfar({ v }: { v: DrawnPlace }) {
  const say = useSay();
  const name = useArtName();
  const notify = useDrawn((s) => s.notify);
  useDrawn((s) => s.packs);
  const all = useDrawn((s) => s.doc!.view.marks);
  const mark = v.mark ?? all;
  const art = [...(session.pack.list ? Object.entries(session.pack.list.roles) : [])].filter(([id, r]) => !id.startsWith('user:') && (r.group === 'places' || r.group === 'marks')).map(([id]) => id);
  const own = [...session.assets.values()].filter((a) => a.kind === 'drawing').map((a) => `user:${a.id}`);
  const bring = async (f: File) => {
    try {
      const a = await session.bring(f, 'drawing', f.name.replace(/\.\w+$/, ''));
      changeThing('place', v.id, { mark: 'drawing', symbol: `user:${a.id}` });
    } catch (e) {
      notify(say('This picture could not be read: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
    }
  };
  return (
    <>
      <Select
        label={say('From afar')}
        value={v.mark ?? 'map'}
        options={[
          { value: 'map', label: say('As the map marks all places') },
          { value: 'symbol', label: say('A sign, then the town itself') },
          { value: 'drawing', label: say('A drawing, then the town itself') },
          { value: 'off', label: say('Always the town itself') },
        ]}
        onChange={(m) => changeThing('place', v.id, { mark: m === 'map' ? undefined : (m as PlaceMark) })}
      />
      {mark === 'symbol' && (
        <div className="dm-art dm-signs">
          {PLACE_SIGNS.map((sign) => (
            <button key={sign} className={signOf(v) === sign ? 'on' : ''} onClick={() => changeThing('place', v.id, { sign: sign === v.sign ? undefined : sign })} title={say(SIGN_NAMES[sign])} aria-label={say(SIGN_NAMES[sign])}>
              <SignPicture sign={sign} />
            </button>
          ))}
        </div>
      )}
      {mark === 'drawing' && (
        <>
          <ArtGrid items={[...own, ...art].map((id) => ({ id, title: name(id) }))} value={symbolOf(v)} onPick={(symbol) => changeThing('place', v.id, { symbol: symbol === v.symbol ? undefined : symbol })} />
          <FileButton accept="image/png,image/webp,image/svg+xml,image/jpeg" onFile={(f) => void bring(f)} title={say('PNG or WebP with a transparent background, or SVG')}>
            <ImagePlus size={13} /> {say('A picture of your own')}
          </FileButton>
        </>
      )}
    </>
  );
}

const SIGN_NAMES: Record<PlaceSign, string> = { dot: W_('Dot'), ring: W_('Ring'), target: W_('Double ring'), square: W_('Square'), keep: W_('Battlements'), star: W_('Star'), cross: W_('Cross'), triangle: W_('Triangle'), anchor: W_('Anchor'), ruin: W_('Ruins') };

function PlaceForm({ v }: { v: DrawnPlace }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const built = useBuiltWords();
  const kind = useKindWord();
  const inside = useDrawn((s) => s.inside === v.id);
  const realmName = useDrawn((s) => v.settlement?.polity && Object.values(s.doc?.labels ?? {}).find((l) => l.polity === v.settlement?.polity)?.text);
  const bytes = usePlaceBytes(useDrawn((s) => s.doc), v);
  return (
    <>
      <div onBlur={commit} onKeyDown={writtenOut}>
        <TextField label={say('Name')} value={v.name} onChange={(t) => liveThing('place', v.id, { name: t })} />
      </div>
      {v.settlement && <p className="hint">{[realmName, say(ROLE[v.settlement.role]), v.settlement.vocation && say(ROLE[v.settlement.vocation]), say(RESOURCE[v.settlement.resource]), say('About {n} inhabitants', { n: v.settlement.people.toLocaleString() })].filter(Boolean).join(' · ')}</p>}
      <p className="hint">
        {v.settled.length ? `${v.settled.map(kind).join(', ')} · ` : ''}
        {formatLength(v.w / 1000, units)} × {formatLength(v.h / 1000, units)} · {formatArea((v.w * v.h) / 1e6, units)} · {built(v.buildings)} · {formatBytes(bytes)}
      </p>
      <div className="btn-row">
        <button className="btn small primary" onClick={() => (inside ? leavePlace() : enterPlace(v.id, 'panel'))} title={say('Inside it a settlement is generated, or built by hand')}>
          {inside ? <LogOut size={13} /> : <LogIn size={13} />} {inside ? say('Leave') : say('Enter')}
        </button>
        <button className="btn small" onClick={() => session.stage?.fly(coreBox(v))}>
          <LocateFixed size={13} /> {say('Come near')}
        </button>
      </div>
      <FromAfar v={v} />
    </>
  );
}

/** Locked, hidden, kept from the players; and a note of the map maker's own. */
/**
 * The row of what can be done to the thing picked, as a world's map has it (panels/inspectors/
 * Actions.tsx): copy it, hide it, keep it from the players, lock it, delete it. A thing kept secret
 * says so under the row, where it can be covered with fog as well; then the note of one's own.
 */
function ActionRow({ v, kind }: { v: Kept & { id: string }; kind: 'stamp' | 'line' | 'label' | 'place' }) {
  const { t } = useTranslation();
  const say = useSay();
  return (
    <div className="dm-kept">
      <div className="btn-row">
        {kind !== 'place' && (
          <button className="btn" onClick={duplicatePicked} title={t('Duplicate (Ctrl+D)')}>
            <Copy size={14} /> {t('Duplicate')}
          </button>
        )}
        <button className={'icon-btn' + (v.hidden ? ' on' : '')} aria-pressed={!!v.hidden} onClick={() => markPicked(v.hidden ? t('Show') : t('Hide'), 'hidden', !v.hidden)} title={v.hidden ? t('Show') : t('Hide')}>
          {v.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button
          className={'icon-btn' + (v.secret ? ' on' : '')}
          aria-pressed={!!v.secret}
          onClick={() => markPicked(v.secret ? t('No longer secret') : t('Keep secret'), 'secret', !v.secret)}
          title={v.secret ? t('Secret: kept from the players. Click to show it to them again') : t('Keep secret: leave it out of the players’ map')}
        >
          <HatGlasses size={16} />
        </button>
        <button className={'icon-btn' + (v.locked ? ' on' : '')} aria-pressed={!!v.locked} onClick={() => markPicked(v.locked ? t('Unlock') : t('Lock'), 'locked', !v.locked)} title={v.locked ? t('Unlock') : say('Lock: not moved, changed or rubbed out')}>
          {v.locked ? <Lock size={16} /> : <LockOpen size={16} />}
        </button>
        <button className="icon-btn danger" disabled={!!v.locked} onClick={deletePicked} title={t('Delete (Del)')}>
          <Trash2 size={16} />
        </button>
      </div>
      {v.secret && (
        <div className="secret-note">
          <p>
            <HatGlasses size={14} /> {t('Secret: you see it here, the players’ map leaves it out (Export, Players’ map).')}
          </p>
          <CoverButton />
        </div>
      )}
      {v.note !== undefined ? (
        <div onBlur={commit} onKeyDown={(e) => e.key === 'Escape' && (e.target as HTMLElement).blur()}>
          <TextField multiline label={say('Your note')} value={v.note} onChange={(note) => liveThing(useDrawn.getState().pick!.kind, v.id, { note })} />
        </div>
      ) : (
        <button className="btn small ghost" onClick={() => changePicked(say('Note'), () => ({ note: '' }), { any: true })}>
          {say('Add a note')}
        </button>
      )}
    </div>
  );
}

/** What is kept secret may be covered with fog as well. */
function CoverButton() {
  const { t } = useTranslation();
  return (
    <button className="btn" onClick={coverPicked} title={t('Lay fog of war over it, as the Fog brush would: the players’ map shows fog there')}>
      <CloudFog size={14} /> {t('Cover with fog')}
    </button>
  );
}

/** Several things picked: what may be done with them all. */
function ManyForm() {
  const say = useSay();
  const name = useThingName();
  const doc = useDrawn((s) => s.doc)!;
  useDrawn((s) => s.group);
  const list = picksOf(useDrawn.getState());
  const tables = { stamp: doc.stamps, line: doc.lines, label: doc.labels, place: doc.places };
  const all = list.map((p) => tables[p.kind][p.id] as Kept);
  const sized = list.filter((p) => p.kind === 'stamp' || p.kind === 'label');
  const grow = (k: number) => {
    const free = freePicks().filter((p) => p.kind === 'stamp' || p.kind === 'label');
    useDrawn.getState().apply(say('Size'), (d) => changedAll(d, free, (v) => ({ size: (v as Stamp).size * k })), `grow-${free[0]?.id}-${free.length}`);
  };
  const marks = [
    { key: 'locked' as const, icon: Lock, label: say('Lock: not moved, changed or rubbed out') },
    { key: 'hidden' as const, icon: EyeOff, label: say('Hide; it is shown again from the Display panel') },
    { key: 'secret' as const, icon: HatGlasses, label: say('A secret: not in the players’ view') },
  ];
  const counts = new Map<string, number>();
  for (const p of list) counts.set(p.kind === 'place' ? say('Place') : p.kind === 'label' ? say('Name') : name(p), (counts.get(p.kind === 'place' ? say('Place') : p.kind === 'label' ? say('Name') : name(p)) ?? 0) + 1);
  return (
    <>
      <p className="hint">
        {[...counts]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([n, k]) => `${n}: ${k}`)
          .join(' · ')}
      </p>
      {sized.length > 0 && (
        <div className="btn-row">
          <button className="btn small" onClick={() => grow(1 / 1.15)}>
            {say('Smaller')}
          </button>
          <button className="btn small" onClick={() => grow(1.15)}>
            {say('Larger')}
          </button>
          <button className="btn small" onClick={() => turnPicked(Math.PI / 12)}>
            <RefreshCw size={13} /> 15°
          </button>
        </div>
      )}
      <div className="btn-row">
        {marks.map((m) => {
          const on = all.every((v) => v[m.key]);
          return (
            <button key={m.key} className={'icon-btn small' + (on ? ' active' : '')} aria-pressed={on} title={m.label} aria-label={m.label} onClick={() => markPicked(m.label, m.key, !on)}>
              <m.icon size={15} />
            </button>
          );
        })}
      </div>
      {all.every((v) => v.secret) && <CoverButton />}
      <p className="hint">{say('Drag any of them to move them all.')}</p>
      <div className="btn-row">
        <button className="btn small" onClick={duplicatePicked}>
          <Copy size={13} /> {say('Duplicate')}
        </button>
        <button className="btn small danger" onClick={deletePicked}>
          <Trash2 size={13} /> {say('Delete')}
        </button>
      </div>
    </>
  );
}

/** A lake, a sea, an island or a land: what it is, and what may be done with it as a whole. */
function RegionForm({ r }: { r: Region }) {
  const say = useSay();
  const units = useEditor((s) => s.units);
  const doc = useDrawn((s) => s.doc)!;
  const { hand, setHand } = useDrawn();
  const water = r.kind === 'sea' || r.kind === 'lake';
  const name = nameOf(doc, r);
  const shore = r.rings.reduce((a, q) => a + q.reduce((l, [x, y], i) => l + Math.hypot(x - q[(i + 1) % q.length][0], y - q[(i + 1) % q.length][1]), 0), 0);
  return (
    <>
      {name && <b>{name.text}</b>}
      <p className="hint">
        {say('area {area}', { area: formatArea(r.area / 1e6, units) })} · {say('shores {len}', { len: formatLength(shore / 1000, units) })}
      </p>
      <div className="btn-row">
        <button className="btn small primary" onClick={() => nameRegion(r)}>
          <Type size={13} /> {name ? say('Its name') : say('Give it a name')}
        </button>
        <button className="btn small" onClick={() => session.stage?.fly(r.box)}>
          <LocateFixed size={13} /> {say('Come near')}
        </button>
      </div>
      {!water && (
        <>
          <Select label={say('Biome')} value={hand.biome ?? ''} options={[...BIOME_PACK.map((b) => ({ value: b.id, label: say(b.name) })), ...Object.values(doc.biomes).map((b) => ({ value: b.id, label: b.name }))]} onChange={(biome) => setHand({ biome })} />
          <div className="btn-row">
            <button className="btn small" disabled={!hand.biome} onClick={() => coverRegion(r, hand.biome)}>
              <PaintBucket size={13} /> {say('Cover it all')}
            </button>
            <button className="btn small" onClick={() => coverRegion(r, null)}>
              {say('Rub its biomes out')}
            </button>
          </div>
        </>
      )}
      {(r.kind === 'lake' || r.kind === 'island') && (
        <button className="btn small danger" onClick={() => removeRegion(r)}>
          <Trash2 size={13} /> {water ? say('Fill the lake in') : say('Sink the island')}
        </button>
      )}
    </>
  );
}

/** Whether there is something to show in the right panel: what is picked, or a land or water. */
export function useInspecting(): boolean {
  return useDrawn((s) => !!s.pick || !!s.region || (s.tool === 'select' && (s.build.picked.length > 0 || !!s.build.plot)));
}

export function Inspector() {
  const say = useSay();
  const { t } = useTranslation();
  const tucked = useEditor((s) => s.panelHidden);
  const pick = useDrawn((s) => s.pick);
  const doc = useDrawn((s) => s.doc);
  const houses = useDrawn((s) => (s.tool === 'select' ? s.build.picked.length : 0));
  const plot = useDrawn((s) => s.tool === 'select' && !!s.build.plot);
  const region = useDrawn((s) => s.region);
  const many = useDrawn((s) => picksOf(s).length);
  const close = () => {
    useDrawn.setState({ pick: null, group: null, region: null });
    useDrawn.getState().setBuild({ picked: [], plot: null });
  };
  const thing = pick && doc ? { stamp: doc.stamps, line: doc.lines, label: doc.labels, place: doc.places }[pick.kind][pick.id] : undefined;
  // (as a world's map titles what is picked: see panels/selectionTitle.ts)
  const title = !pick ? '' : pick.kind === 'stamp' ? t('Selected object') : pick.kind === 'label' ? t('Selected label') : pick.kind === 'place' ? say('Place') : { river: t('Selected river / road'), road: t('Selected river / road'), border: doc?.lines[pick.id]?.closed ? t('Selected territory') : t('Selected border'), route: say('Route'), slope: say('Slope') }[doc?.lines[pick.id]?.kind ?? 'river'];
  // (the panel tucked away, as on a world's map: \ or the button at the map's edge brings it back)
  if (tucked) return <aside className="right-panel inspector" aria-hidden />;
  if (region && !thing)
    return (
      <aside className="right-panel inspector open">
        <div className="right-scroll">
          <Section
            title={kindLabel(regionKind(doc!, region))}
            className="selection-section"
            actions={
              <button className="icon-btn small" onClick={close} title={say('Close (Esc)')} aria-label={say('Close (Esc)')}>
                <X size={14} />
              </button>
            }
          >
            <RegionForm r={region} />
          </Section>
        </div>
      </aside>
    );
  if (many > 1)
    return (
      <aside className="right-panel inspector open">
        <div className="right-scroll" onPointerUp={commit}>
          <Section
            title={t('{n} selected', { n: many })}
            className="selection-section"
            actions={
              <button className="icon-btn small" onClick={close} title={say('Close (Esc)')} aria-label={say('Close (Esc)')}>
                <X size={14} />
              </button>
            }
          >
            <ManyForm />
          </Section>
        </div>
      </aside>
    );
  if (houses || plot)
    return (
      <aside className="right-panel inspector open">
        <div className="right-scroll">
          <Section
            title={plot ? t('Plot') : houses > 1 ? t('Buildings: {n}', { n: houses }) : t('Building')}
            className="selection-section"
            actions={
              <button className="icon-btn small" onClick={close} title={say('Close (Esc)')} aria-label={say('Close (Esc)')}>
                <X size={14} />
              </button>
            }
          >
            {plot ? <PickedPlot /> : <PickedHouses />}
          </Section>
        </div>
      </aside>
    );
  return (
    <aside className={'right-panel inspector' + (thing ? ' open' : '')} aria-hidden={!thing}>
      {thing && pick && (
        // (a slider let go ends its step)
        <div className="right-scroll" onPointerUp={commit} onKeyUp={(e) => (e.target as HTMLElement).matches('input[type=range]') && commit()}>
          <Section
            key={pick.id}
            title={title}
            className="selection-section"
            actions={
              <button className="icon-btn small" onClick={close} title={say('Close (Esc)')} aria-label={say('Close (Esc)')}>
                <X size={14} />
              </button>
            }
          >
            <fieldset className="dm-fields" disabled={!!thing.locked && pick.kind !== 'place'}>
              {pick.kind === 'stamp' && <StampForm v={thing as Stamp} />}
              {pick.kind === 'line' && <LineForm v={thing as DrawnLine} />}
              {pick.kind === 'label' && <LabelForm v={thing as DrawnLabel} />}
              {pick.kind === 'place' && <PlaceForm v={thing as DrawnPlace} />}
            </fieldset>
            <ActionRow v={thing} kind={pick.kind} />
          </Section>
        </div>
      )}
    </aside>
  );
}
