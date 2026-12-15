import { ArrowLeft, LoaderCircle, Mountain } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { makeWorld } from '../../editor/maps';
import { realWorldMap } from '../../editor/realWorld';
import { REAL_REGIONS, type RealRegion } from '../../presets/realWorld';
import { useEditor } from '../../store/editorStore';
import { TextField } from '../controls/controls';

/** Pick a region of the real Earth and make a map of it. Its file is fetched only then. */
export function RealWorldPicker({ onBack, onCreated }: { onBack: () => void; onCreated?: () => void }) {
  const { t } = useTranslation();
  const units = useEditor((s) => s.units);
  const [pick, setPick] = useState<RealRegion>(REAL_REGIONS[0]);
  const [name, setName] = useState('');
  /** How much of the file has come, 0..1; null: nothing is being fetched. */
  const [share, setShare] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const working = share !== null;
  const create = async () => {
    setShare(0);
    setError(null);
    try {
      await makeWorld(await realWorldMap(pick.id, name.trim() || t(pick.name), setShare), onCreated);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setShare(null);
    }
  };
  return (
    <div className="new-map">
      <h3 className="gen-h">{t('Begin with a region of the real Earth')}</h3>
      <div className="world-cards real">
        {REAL_REGIONS.map((r) => (
          <button key={r.id} className={'world-card' + (r.id === pick.id ? ' on' : '')} onClick={() => setPick(r)} aria-pressed={r.id === pick.id} disabled={working}>
            <img className="real-thumb" src={`${import.meta.env.BASE_URL}real-world/${r.id}.jpg?v=2`} alt="" loading="lazy" />
            <b>{t(r.name)}</b>
            <small>{t(r.tagline)}</small>
          </button>
        ))}
      </div>
      <div className="world-detail">
        <p>{t('Heights, seas, lakes and rivers as they are, with forests, steppes and deserts by the climate there. Each summit stands in its place at its true height. All of it is yours to change.')}</p>
        <p className="hint">
          {t('A flat map of {w} × {h}.', { w: formatLength(pick.widthKm, units), h: formatLength(pick.heightKm, units) })} {t('{mb} MB to download.', { mb: pick.megabytes })}
        </p>
      </div>
      <TextField label={t('Name')} value={name} placeholder={t(pick.name)} onChange={setName} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="new-map-foot">
        <button className="btn ghost small" onClick={onBack} disabled={working}>
          <ArrowLeft size={13} /> {t('Back')}
        </button>
        <button className="btn primary" onClick={create} disabled={working}>
          {working ? <LoaderCircle size={14} className="spin" /> : <Mountain size={14} />}{' '}
          {share === null ? t('Create {name}', { name: t(pick.name) }) : share < 1 ? t('Downloading… {share} %', { share: Math.round(share * 100) }) : t('Opening map…')}
        </button>
      </div>
    </div>
  );
}
