import { Download, ImagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { removeBiome } from '../../editor/drawn/edit';
import { session } from '../../editor/drawn/session';
import { useSay } from '../../i18n/drawn';
import { BIOME_PACK } from '../../model/drawn/biomes';
import type { DrawnBiome, DrawnStyleId, PlaceMark } from '../../model/drawn/types';
import { coreBox } from '../../render/drawn/mass';
import { DRAWN_STYLES } from '../../render/drawn/styles';
import { askFor, placeSide, sketchGround } from '../../editor/drawn/settle';
import { DRAWN_TASK_TOOLS, useDrawn, type DrawnTool } from '../../store/drawn';
import { formatLength } from '../../core/units';
import { useEditor } from '../../store/editorStore';
import { ColorField, Hint, Segmented, Select, Slider, Toggle } from '../controls/controls';
import { BuildOptions } from './BuildPanel';
import { ArtGrid, FileButton, Part } from './common';
import { useArtName, useLooks, useOnMap, usePlaceWords } from './words';
import { TASK_DEFS, TOOL_DEFS, UNIVERSAL } from './toolDefs';

/** The left side: the rail of tools and tasks, and the open task's panel. */

export function Rail() {
  const say = useSay();
  const { tool, task, panelOpen, setTool, setTask } = useDrawn();
  return (
    <nav className="toolbar task-rail" aria-label={say('Tools')}>
      <div className="tool-group">
        {UNIVERSAL.map((id) => {
          const d = TOOL_DEFS[id];
          return (
            <button key={id} className={'tool-btn' + (tool === id ? ' active' : '')} onClick={() => setTool(id)} aria-label={say(d.name)}>
              <d.icon size={20} />
              <span className="tool-tip">
                <b>{say(d.name)}</b>
                <kbd>{d.key}</kbd>
                <small>{say(d.help)}</small>
              </span>
            </button>
          );
        })}
      </div>
      <div className="tool-group tasks">
        {TASK_DEFS.map((d) => (
          <button key={d.id} className={'task-btn' + (task === d.id ? ' active' : '') + (task === d.id && !panelOpen ? ' folded' : '')} onClick={() => setTask(d.id)} aria-pressed={task === d.id} title={`${say(d.name)}\n${say(d.help)}`}>
            <d.icon size={19} />
            <span>{say(d.name)}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function BrushSize() {
  const say = useSay();
  const { hand, setHand } = useDrawn();
  const on = useOnMap();
  return <Slider label={say('Brush size')} value={hand.brushPx} min={4} max={260} log onChange={(v) => setHand({ brushPx: v })} format={(v) => on(v * 2)} hint={say('Keys [ and ]. The brush is as large on the screen at any scale: come nearer and it draws finer.')} />;
}

const LAND_ART = ['mountain', 'peak', 'hill', 'volcano', 'rock'];

function BiomeGrid() {
  const say = useSay();
  const hand = useDrawn((s) => s.hand);
  const own = useDrawn((s) => s.doc?.biomes);
  const { setHand, set } = useDrawn.getState();
  useDrawn((s) => s.packs);
  const tile = (b: DrawnBiome, mine: boolean) => {
    const plant = b.plants.reduce<DrawnBiome['plants'][number] | null>((a, p) => (!a || p.share > a.share ? p : a), null);
    const url = session.textureUrl(b.texture);
    const art = plant && session.artUrl(plant.art);
    return (
      <div key={b.id} className={'dm-biome' + (hand.biome === b.id ? ' on' : '')}>
        <button onClick={() => setHand({ biome: b.id })} title={say(b.name)}>
          <i style={{ backgroundImage: url ? `url("${url}")` : undefined }}>
            <em style={{ background: b.tint, opacity: b.tintAmount * 0.6 }} />
            {art && b.density > 0.02 && <img src={art} alt="" draggable={false} />}
          </i>
          <span>{mine ? b.name : say(b.name)}</span>
        </button>
        {mine && (
          <div className="dm-biome-do">
            <button className="icon-btn small" title={say('Change')} onClick={() => set({ biomeDraft: b, dialog: 'biome' })}>
              <Pencil size={12} />
            </button>
            <button className="icon-btn small danger" title={say('Delete')} onClick={() => confirm(say('Delete the biome “{name}” and all that is painted with it?', { name: b.name })) && removeBiome(b.id)}>
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>
    );
  };
  const mine = Object.values(own ?? {});
  return (
    <>
      <div className="dm-biomes">{BIOME_PACK.map((b) => tile(b, false))}</div>
      <Part
        title={say('My biomes')}
        action={
          <button className="btn small" onClick={() => set({ biomeDraft: null, dialog: 'biome' })}>
            <Plus size={13} /> {say('New biome')}
          </button>
        }
      >
        {mine.length ? <div className="dm-biomes">{mine.map((b) => tile(b, true))}</div> : <Hint>{say('Bring a texture of your own or put one together here, and choose what grows on it.')}</Hint>}
      </Part>
    </>
  );
}

function DrawingsLibrary() {
  const say = useSay();
  const name = useArtName();
  const { hand, setHand, notify } = useDrawn();
  useDrawn((s) => s.packs);
  const roles = Object.entries(session.pack.list?.roles ?? {});
  const groups = [
    { id: 'places', title: say('Places') },
    { id: 'plants', title: say('Plants') },
    { id: 'land', title: say('Mountains and rocks') },
    { id: 'small', title: say('Small things') },
    { id: 'marks', title: say('Marks and ornaments') },
  ];
  const own = [...session.assets.values()].filter((a) => a.kind === 'drawing');
  const bring = async (f: File) => {
    try {
      const a = await session.bring(f, 'drawing', f.name.replace(/\.\w+$/, ''));
      setHand({ stamp: `user:${a.id}` });
    } catch (e) {
      notify(say('This picture could not be read: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
    }
  };
  return (
    <>
      <Part
        title={say('My drawings')}
        action={
          <FileButton accept="image/png,image/webp,image/svg+xml,image/jpeg" onFile={(f) => void bring(f)} title={say('PNG or WebP with a transparent background, or SVG')}>
            <ImagePlus size={13} /> {say('Add')}
          </FileButton>
        }
      >
        {own.length ? <ArtGrid items={own.map((a) => ({ id: `user:${a.id}`, title: a.name }))} value={hand.stamp} onPick={(stamp) => setHand({ stamp })} /> : <Hint>{say('Your own pictures: PNG or WebP with a transparent background, or SVG.')}</Hint>}
      </Part>
      {groups.map((g) => (
        <Part key={g.id} title={g.title}>
          <ArtGrid items={roles.filter(([id, r]) => r.group === g.id && !id.startsWith('user:')).map(([id]) => ({ id, title: name(id) }))} value={hand.stamp} onPick={(stamp) => setHand({ stamp })} />
        </Part>
      ))}
    </>
  );
}

/** What a settlement is asked to be. Changed while its plan is shown, it is laid out anew at once. */
function PlaceOptions() {
  const say = useSay();
  const wish = useDrawn((s) => s.wish);
  const trial = useDrawn((s) => s.trial);
  const sketch = useDrawn((s) => s.sketch);
  const units = useEditor((s) => s.units);
  const w = usePlaceWords();
  return (
    <>
      <Select label={say('What')} value={wish.what} options={w.kinds} onChange={(what) => askFor({ what })} />
      {wish.what === 'town' && <Select label={say('Size')} value={wish.size} options={w.sizes} onChange={(size) => askFor({ size })} />}
      {(wish.what === 'town' || wish.what === 'village') && <Select label={say('Its streets')} value={wish.form} options={w.forms[wish.what]} onChange={(form) => askFor({ form })} />}
      {wish.what === 'town' && <Select label={say('Walls')} value={wish.walls} options={w.walls} onChange={(walls) => askFor({ walls })} />}
      <Select label={say('People')} value={wish.culture} options={w.cultures} onChange={(culture) => askFor({ culture })} />
      <Select label={say('Faith')} value={wish.faith} options={w.faiths} onChange={(faith) => askFor({ faith })} />
      {wish.what === 'town' && <Toggle label={say('Fields and farms')} checked={wish.farms} onChange={(farms) => askFor({ farms })} hint={say('Off: the town alone, its gardens behind its houses')} />}
      {!trial && !sketch && (
        <>
          <button className="btn small" onClick={() => sketchGround(true)}>
            <Pencil size={13} /> {say('Draw its ground')}
          </button>
          <Hint>{say('Click the map where its middle is to be: its plan is shown about there, {side} across with its fields, and nothing is built until you say so.', { side: formatLength(placeSide(wish) / 1000, units) })}</Hint>
        </>
      )}
    </>
  );
}

function PlaceList() {
  const say = useSay();
  const places = useDrawn((s) => s.doc?.places);
  const pick = useDrawn((s) => s.pick);
  const list = Object.values(places ?? {}).sort((a, b) => a.name.localeCompare(b.name));
  if (!list.length) return null;
  return (
    <Part title={say('Places on the map')}>
      <ul className="dm-list">
        {list.map((p) => (
          <li key={p.id}>
            <button
              className={pick?.id === p.id ? 'on' : ''}
              onClick={() => {
                useDrawn.getState().setTool('select');
                useDrawn.setState({ pick: { kind: 'place', id: p.id } });
                session.stage?.fly(coreBox(p));
              }}
            >
              <b>{p.name}</b>
              <small>{p.buildings.length ? say('{n} houses', { n: p.buildings.length }) : say('not laid out')}</small>
            </button>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function Display() {
  const say = useSay();
  const doc = useDrawn((s) => s.doc)!;
  const { apply, live, commit, set, notify } = useDrawn.getState();
  const view = (p: Partial<typeof doc.view>) => apply(say('Display'), (d) => ({ ...d, view: { ...d.view, ...p } }));
  const marks: { value: PlaceMark; label: string }[] = [
    { value: 'drawing', label: say('As drawings') },
    { value: 'symbol', label: say('As signs') },
    { value: 'off', label: say('Their own shape only') },
  ];
  const lay = doc.underlay;
  const under = (p: Partial<NonNullable<typeof lay>>, at = true) => {
    live((d) => (d.underlay ? { ...d, underlay: { ...d.underlay, ...p } } : d));
    if (at) commit(say('Picture to trace from'));
  };
  return (
    <>
      <Part title={say('Style')}>
        <div className="dm-styles">
          {(Object.keys(DRAWN_STYLES) as DrawnStyleId[]).map((id) => {
            const s = DRAWN_STYLES[id];
            return (
              <button key={id} className={doc.view.style === id ? 'on' : ''} onClick={() => view({ style: id })}>
                <i style={{ background: `rgb(${s.water.color})` }}>
                  <em style={{ background: `rgb(${s.land.color})`, borderColor: s.ink }} />
                </i>
                <b>{say(s.name)}</b>
                <small>{say(s.help)}</small>
              </button>
            );
          })}
        </div>
      </Part>
      <Part title={say('Shown')}>
        <Toggle label={say('Names')} checked={doc.view.labels} onChange={(labels) => view({ labels })} />
        <Toggle label={say('What grows in biomes')} checked={doc.view.trees} onChange={(trees) => view({ trees })} />
        <Toggle label={say('Borders')} checked={doc.view.borders} onChange={(borders) => view({ borders })} />
        <Select label={say('Settlements from afar')} value={doc.view.marks} options={marks} onChange={(m) => view({ marks: m })} />
        <div onPointerUp={() => commit(say('Display'))} onKeyUp={() => commit(say('Display'))}>
          <Slider label={say('Houses: from above or from the side')} value={doc.view.tilt} min={0} max={1} step={0.05} format={pct} onChange={(tilt) => live((d) => ({ ...d, view: { ...d.view, tilt } }))} />
        </div>
      </Part>
      <Part title={say('Picture to trace from')}>
        {lay ? (
          <>
            <Toggle label={say('Shown')} checked={lay.visible} onChange={(visible) => under({ visible })} />
            <div onPointerUp={() => commit(say('Picture to trace from'))}>
              <Slider label={say('Opacity')} value={lay.opacity} min={0.05} max={1} format={pct} onChange={(opacity) => under({ opacity }, false)} />
            </div>
            <Toggle label={say('In exported pictures')} checked={lay.inExport} onChange={(inExport) => under({ inExport })} />
            <div className="btn-row">
              <button className="btn small" onClick={() => under({ x: 0, y: 0, w: doc.w, h: doc.h })}>
                {say('Stretch over the map')}
              </button>
              <button className="btn small danger" onClick={() => apply(say('Picture to trace from'), (d) => ({ ...d, underlay: null }))}>
                <Trash2 size={13} /> {say('Remove')}
              </button>
            </div>
          </>
        ) : (
          <>
            <Hint>{say('A sketch, a scan or another map laid over this one half seen through, to draw by.')}</Hint>
            <FileButton accept="image/png,image/jpeg,image/webp" onFile={(f) => void session.setUnderlay(f, f.name).catch((e) => notify(String(e), 'error'))}>
              <ImagePlus size={13} /> {say('Choose a picture')}
            </FileButton>
          </>
        )}
      </Part>
      <Part title={say('Export')}>
        <button className="btn small" onClick={() => set({ dialog: 'export' })}>
          <Download size={13} /> {say('Export…')}
        </button>
      </Part>
    </>
  );
}

/** The settings of the tool in hand. */
function Options({ tool }: { tool: DrawnTool }) {
  const say = useSay();
  const name = useArtName();
  const { hand, setHand } = useDrawn();
  const on = useOnMap();
  const units = useEditor((s) => s.units);
  const looks = useLooks();
  if (tool === 'land' || tool === 'water')
    return (
      <>
        <BrushSize />
        <Slider label={say('Ragged shore')} value={hand.rough} min={0} max={1} step={0.05} format={pct} onChange={(rough) => setHand({ rough })} />
      </>
    );
  if (tool === 'mountains')
    return (
      <>
        <BrushSize />
        <ArtGrid items={LAND_ART.map((id) => ({ id, title: name(id) }))} value={hand.mountain} onPick={(mountain) => setHand({ mountain })} />
        <Slider label={say('Height of the drawing')} value={hand.mountainPx} min={14} max={320} log format={on} onChange={(mountainPx) => setHand({ mountainPx })} />
      </>
    );
  if (tool === 'river')
    return (
      <>
        <Slider label={say('Width at the mouth')} value={hand.riverPx} min={0.6} max={60} log format={on} onChange={(riverPx) => setHand({ riverPx })} />
        <Slider label={say('Winding')} value={hand.riverWind} min={0} max={1.5} step={0.05} format={pct} onChange={(riverWind) => setHand({ riverWind })} />
        <Toggle label={say('As broad all along')} checked={hand.riverEven} onChange={(riverEven) => setHand({ riverEven })} hint={say('Off: thin at its source and broad at its mouth')} />
      </>
    );
  if (tool === 'biome')
    return (
      <>
        <BrushSize />
        <Slider label={say('Density of what grows')} value={hand.density} min={0} max={1.6} step={0.05} format={pct} onChange={(density) => setHand({ density })} />
        <BiomeGrid />
      </>
    );
  if (tool === 'road')
    return (
      <>
        <Slider label={say('Width')} value={hand.roadM} min={1} max={40} log format={(v) => formatLength(v / 1000, units)} onChange={(roadM) => setHand({ roadM })} />
        <Slider label={say('Winding')} value={hand.roadWind} min={0} max={1} step={0.05} format={pct} onChange={(roadWind) => setHand({ roadWind })} />
      </>
    );
  if (tool === 'border') return <ColorField label={say('Colour')} value={hand.borderColor} swatches={['#8c2f24', '#2f5d8c', '#3f7a45', '#8a6a1f', '#6a3d82', '#33312e']} onChange={(borderColor) => setHand({ borderColor })} />;
  if (tool === 'place') return <PlaceOptions />;
  if (tool === 'build') return <BuildOptions />;
  if (tool === 'stamp')
    return (
      <>
        <Slider label={say('Height of the drawing')} value={hand.stampPx} min={8} max={500} log format={on} onChange={(stampPx) => setHand({ stampPx })} />
        <Slider label={say('Apart in a row')} value={hand.stampGap} min={0.3} max={4} step={0.1} format={(v) => `×${v.toFixed(1)}`} onChange={(stampGap) => setHand({ stampGap })} />
        <DrawingsLibrary />
      </>
    );
  if (tool === 'label')
    return (
      <>
        <Segmented value={hand.look} options={looks} onChange={(look) => setHand({ look })} />
        <Slider label={say('Height of the letters')} value={hand.labelPx} min={9} max={160} log format={on} onChange={(labelPx) => setHand({ labelPx })} />
      </>
    );
  if (tool === 'erase')
    return (
      <>
        <BrushSize />
        <Toggle label={say('Drawings')} checked={hand.eraseStamps} onChange={(eraseStamps) => setHand({ eraseStamps })} />
        <Toggle label={say('Biomes')} checked={hand.eraseBiomes} onChange={(eraseBiomes) => setHand({ eraseBiomes })} />
      </>
    );
  return null;
}

export function Panel() {
  const say = useSay();
  const { task, tool, setTool } = useDrawn();
  const tools = DRAWN_TASK_TOOLS[task];
  const def = TASK_DEFS.find((d) => d.id === task)!;
  const shown = tools.includes(tool) || tool === 'erase';
  return (
    <aside className="task-panel" aria-label={say(def.name)}>
      <header className="task-head">
        <h2>{say(def.name)}</h2>
      </header>
      <div className="task-scroll">
        {tools.length > 0 && (
          <div className="task-tools">
            {tools.map((id) => {
              const d = TOOL_DEFS[id];
              return (
                <button key={id} className={'task-tool' + (tool === id ? ' active' : '')} onClick={() => setTool(id)} title={`${say(d.name)} (${d.key})\n${say(d.help)}`}>
                  <d.icon size={18} />
                  <span>{say(d.name)}</span>
                  <kbd>{d.key}</kbd>
                </button>
              );
            })}
          </div>
        )}
        {shown && (
          <section className="task-part dm-options">
            <Hint>{say(TOOL_DEFS[tool].help)}</Hint>
            <Options tool={tool} />
          </section>
        )}
        {task === 'places' && <PlaceList />}
        {task === 'show' && <Display />}
      </div>
    </aside>
  );
}
