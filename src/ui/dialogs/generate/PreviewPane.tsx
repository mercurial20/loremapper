import { Dices, LayoutGrid } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TextField } from '../../controls/controls';
import { PresetGlyph } from './PresetGlyph';
import { PreviewCanvas } from './PreviewCanvas';
import type { Preset } from './presets';
import { randomSeed } from './seeds';
import type { Variant } from './useWorldPreview';

interface Props {
  preset: Preset;
  /** The live preview (none for land added in view). */
  image: ImageData | null;
  busy: boolean;
  /** The map's proportions, as CSS has them ("2 / 1"). */
  aspect: string;
  seed: string;
  onSeed: (seed: string) => void;
  /** The same choices by other seeds, when asked for. */
  variants: Variant[] | null;
  onVariants: () => void;
}

/** The dialog's right side: what the world will look like, its seed, and other seeds to pick from. */
export function PreviewPane({ preset, image, busy, aspect, seed, onSeed, variants, onVariants }: Props) {
  const { t } = useTranslation();
  return (
    <div className="gen-right">
      {preset.view ? (
        <div className="gen-preview placeholder">
          <PresetGlyph blobs={preset.glyph} view />
          <p className="hint">{t('Land is generated inside what you see on the map now. Zoom or pan first to choose where it goes.')}</p>
        </div>
      ) : (
        <PreviewCanvas image={image} busy={busy} aspect={aspect} />
      )}
      <div className="seed-row">
        <TextField label={t('Seed')} value={seed} onChange={onSeed} />
        <button className="icon-btn" title={t('Random seed')} onClick={() => onSeed(randomSeed())}>
          <Dices size={18} />
        </button>
        {!preset.view && (
          <button className="btn small" title={t('Show six other seeds with these settings')} onClick={onVariants}>
            <LayoutGrid size={13} /> {t('Variants')}
          </button>
        )}
      </div>
      {variants && !preset.view && (
        <div className="variant-grid">
          {variants.map((v) => (
            <button key={v.seed} className={'variant' + (v.seed === seed ? ' on' : '')} onClick={() => onSeed(v.seed)} title={`Seed ${v.seed}`}>
              <PreviewCanvas image={v.image} busy={!v.image} aspect={aspect} />
            </button>
          ))}
        </div>
      )}
      <p className="hint">{t('Same seed and settings always give the same world in this version of Loremapper.')}</p>
    </div>
  );
}
