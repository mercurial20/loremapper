import { ImagePlus, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { uid } from '../../core/math';
import { saveBiome } from '../../editor/drawn/edit';
import { session } from '../../editor/drawn/session';
import { W_, useSay } from '../../i18n/drawn';
import { BIOME_PACK } from '../../model/drawn/biomes';
import { emptyDrawn, type DrawnBiome, type DrawnDoc } from '../../model/drawn/types';
import { Tiles } from '../../render/drawn/Tiles';
import { useDrawn } from '../../store/drawn';
import { ColorField, Segmented, Slider, TextField } from '../controls/controls';
import { Modal } from '../dialogs/Modal';
import { FileButton } from './common';
import { useArtName } from './words';

const TEXTURES: [string, string][] = [
  ['grass', W_('Grass')],
  ['forest', W_('Forest floor')],
  ['steppe', W_('Steppe')],
  ['sand', W_('Sand')],
  ['soil', W_('Soil')],
  ['swamp', W_('Swamp')],
  ['rock', W_('Rock')],
  ['snow', W_('Snow')],
  ['wasteland', W_('Cracked ground')],
  ['paper', W_('Paper')],
];
const TALL: Record<string, number> = { conifer: 18, 'conifer-snow': 16, 'conifer-autumn': 17, broadleaf: 15, 'broadleaf-dark': 16, 'broadleaf-autumn': 14, palm: 12, dead: 9, bush: 2, 'bush-dry': 1.6, cactus: 4, grass: 0.9, 'grass-dry': 0.9, reed: 2.2, rock: 3.5 };
const pct = (v: number) => `${Math.round(v * 100)}%`;

const VIEW = { w: 400, h: 260 };
/** The sample's scale, metres to a css pixel, and how broad its land is. */
const NEAR = [{ id: 'far', mpp: 60 }, { id: 'near', mpp: 1.1 }] as const;

/** A sample of the biome: an island of it in the sea, painted by the map's own painter. */
function sample(b: DrawnBiome, mpp: number): DrawnDoc {
  const w = VIEW.w * mpp;
  const h = VIEW.h * mpp;
  const d = emptyDrawn('sample', w, h);
  return {
    ...d,
    id: 'sample',
    view: { ...d.view, style: useDrawn.getState().doc?.view.style ?? 'chronicle' },
    ground: [{ id: 'g', kind: 'land', r: h * 0.42, pts: [[w * 0.32, h * 0.52], [w * 0.7, h * 0.5]], rough: 0.4 }],
    cover: [{ id: 'c', biome: b.id, r: h * 0.28, pts: [[w * 0.34, h * 0.52], [w * 0.62, h * 0.5]], density: 1 }],
    biomes: { [b.id]: b },
  };
}

function Preview({ biome }: { biome: DrawnBiome }) {
  const say = useSay();
  const packs = useDrawn((s) => s.packs);
  const ref = useRef<HTMLCanvasElement>(null);
  const tiles = useRef<Tiles | null>(null);
  const [near, setNear] = useState<'far' | 'near'>('far');
  useEffect(() => {
    // (painters of its own: the map's keep the map)
    tiles.current = new Tiles(session.pack, () => {});
    tiles.current.dress();
    return () => {
      tiles.current?.destroy();
      tiles.current = null;
    };
  }, [packs]);
  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      const st = tiles.current;
      if (!st) return;
      const mpp = NEAR.find((n) => n.id === near)!.mpp;
      st.show(sample(biome, mpp));
      const u = 2;
      // (twice: the second time with the greater pictures the first asked for)
      for (let k = 0; k < 2 && !off; k++) {
        const img = await st.paint({ x0: 0, y0: 0, mpp: mpp / u, w: VIEW.w * u, h: VIEW.h * u, u });
        if (img && !off) ref.current?.getContext('2d')?.drawImage(img, 0, 0);
        img?.close();
        await new Promise((r) => setTimeout(r, 150));
      }
    }, 60);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [biome, near, packs]);
  return (
    <div className="dm-sample">
      <canvas ref={ref} width={VIEW.w * 2} height={VIEW.h * 2} />
      <Segmented
        value={near}
        options={[
          { value: 'far', label: say('From afar') },
          { value: 'near', label: say('Close up') },
        ]}
        onChange={setNear}
      />
    </div>
  );
}

/** A biome put together: its ground (a texture of the pack or one's own, coloured), its edge, and what grows on it. */
export function BiomeDialog() {
  const say = useSay();
  const name = useArtName();
  const draft = useDrawn((s) => s.biomeDraft);
  const { set, setHand, notify } = useDrawn.getState();
  useDrawn((s) => s.packs);
  const [b, setB] = useState<DrawnBiome>(() => draft ?? { ...BIOME_PACK[2], id: uid('b-'), name: '' });
  const put = (p: Partial<DrawnBiome>) => setB((o) => ({ ...o, ...p }));
  const close = () => set({ dialog: null, biomeDraft: null });
  const own = [...session.assets.values()];
  const textures = [...TEXTURES.map(([id, n]) => ({ id, name: say(n) })), ...own.filter((a) => a.kind === 'texture').map((a) => ({ id: `user:${a.id}`, name: a.name }))];
  const growing = [...Object.keys(TALL), ...own.filter((a) => a.kind === 'drawing').map((a) => `user:${a.id}`)];
  const bring = async (f: File, kind: 'texture' | 'drawing') => {
    try {
      const a = await session.bring(f, kind, f.name.replace(/\.\w+$/, ''));
      if (kind === 'texture') put({ texture: `user:${a.id}`, tintAmount: 0 });
      else setB((o) => ({ ...o, plants: [...o.plants, { art: `user:${a.id}`, share: 3, heightM: 12 }] }));
    } catch (e) {
      notify(say('This picture could not be read: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
    }
  };
  const plant = (i: number, p: Partial<DrawnBiome['plants'][number]>) => put({ plants: b.plants.map((q, k) => (k === i ? { ...q, ...p } : q)) });
  return (
    <Modal
      title={draft ? say('Change the biome') : say('New biome')}
      onClose={close}
      wide
      footer={
        <div className="btn-row end">
          <button className="btn" onClick={close}>
            {say('Cancel')}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              saveBiome({ ...b, name: b.name.trim() || say('My biome') });
              setHand({ biome: b.id });
              if (useDrawn.getState().tool !== 'biome') useDrawn.getState().setTool('biome');
              close();
            }}
          >
            {draft ? say('Save') : say('Create the biome')}
          </button>
        </div>
      }
    >
      <div className="dm-biome-form">
        <div>
          <Preview biome={b} />
          <TextField label={say('Name')} value={b.name} placeholder={say('My biome')} onChange={(n) => put({ name: n })} autoFocus />
          <h4>
            {say('What grows')}
            <FileButton accept="image/png,image/webp,image/svg+xml" onFile={(f) => void bring(f, 'drawing')} title={say('PNG or WebP with a transparent background, or SVG')}>
              <ImagePlus size={13} /> {say('My drawing')}
            </FileButton>
          </h4>
          <Slider label={say('Density')} value={b.density} min={0} max={1} step={0.01} format={pct} onChange={(density) => put({ density })} />
          <ul className="dm-plants">
            {b.plants.map((p, i) => (
              <li key={p.art}>
                <img src={session.artUrl(p.art) ?? ''} alt="" />
                <div>
                  <Slider label={name(p.art)} value={p.share} min={1} max={10} step={1} onChange={(share) => plant(i, { share })} />
                  <Slider label={say('Height')} value={p.heightM} min={0.3} max={80} log format={(v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} ${say('m')}`} onChange={(heightM) => plant(i, { heightM })} />
                </div>
                <button className="icon-btn small" title={say('Remove')} onClick={() => put({ plants: b.plants.filter((_, k) => k !== i) })}>
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
          <div className="dm-art small">
            {growing
              .filter((id) => !b.plants.some((p) => p.art === id))
              .map((id) => (
                <button key={id} title={name(id)} onClick={() => put({ plants: [...b.plants, { art: id, share: 3, heightM: TALL[id] ?? 12 }] })}>
                  <img src={session.artUrl(id) ?? ''} alt="" />
                  <Plus size={11} />
                </button>
              ))}
          </div>
        </div>
        <div>
          <h4>
            {say('Ground')}
            <FileButton accept="image/png,image/jpeg,image/webp" onFile={(f) => void bring(f, 'texture')} title={say('Any picture: its seams are taken out by themselves')}>
              <ImagePlus size={13} /> {say('My texture')}
            </FileButton>
          </h4>
          <div className="dm-textures">
            {textures.map((t) => (
              <button key={t.id} className={b.texture === t.id ? 'on' : ''} onClick={() => put({ texture: t.id })} title={t.name}>
                <i style={{ backgroundImage: `url("${session.textureUrl(t.id) ?? ''}")` }} />
                <span>{t.name}</span>
              </button>
            ))}
          </div>
          <ColorField label={say('Tint')} value={b.tint} swatches={['#ffffff', '#c98a4a', '#7f9a5a', '#5f8f96', '#8a6aa0', '#b4574a', '#d8c27a']} onChange={(tint) => put({ tint, tintAmount: b.tintAmount || 0.5 })} />
          <Slider label={say('Strength of the tint')} value={b.tintAmount} min={0} max={1} step={0.02} format={pct} onChange={(tintAmount) => put({ tintAmount })} />
          <Slider label={say('Brightness')} value={b.light} min={0.4} max={1.6} step={0.02} format={pct} onChange={(light) => put({ light })} />
          <Slider label={say('Scale of the texture')} value={b.scale} min={0.3} max={3} log format={pct} onChange={(scale) => put({ scale })} />
          <Slider label={say('Strength over the paper')} value={b.strength} min={0.1} max={1} step={0.02} format={pct} onChange={(strength) => put({ strength })} />
          <Segmented
            label={say('Edge')}
            value={b.edge}
            options={[
              { value: 'soft', label: say('Soft') },
              { value: 'ragged', label: say('Ragged') },
              { value: 'crisp', label: say('Crisp') },
            ]}
            onChange={(edge) => put({ edge })}
          />
        </div>
      </div>
    </Modal>
  );
}
