import { useEditor } from '../../store/editorStore';
import { PROJECTIONS, type ProjectionId, type ProjectionParams } from '../../core/projections';
import { Select, Slider } from '../controls/controls';
import { useTranslation } from 'react-i18next';

/** Planets: look at the map in another projection (editing stays on the equirectangular map). */
export function ProjectionControls() {
  const { t } = useTranslation();
  const vp = useEditor((s) => s.viewProjection);
  const set = useEditor((s) => s.set);
  const id: ProjectionId = vp?.id ?? 'equirectangular';
  const choose = (next: ProjectionId) => {
    if (next === 'equirectangular') return set({ viewProjection: null });
    const lat0 = next === 'azimuthal' ? 90 : next === 'orthographic' ? 25 : (vp?.lat0 ?? 0);
    set({ viewProjection: { id: next, lon0: vp?.lon0 ?? 0, lat0, extent: vp?.extent ?? 180 } });
  };
  const upd = (p: Partial<ProjectionParams>) => vp && set({ viewProjection: { ...vp, ...p } });
  const centred = id === 'orthographic' || id === 'azimuthal';
  return (
    <>
      <h4>{t('Projection')}</h4>
      <Select<ProjectionId>
        label=""
        value={id}
        options={PROJECTIONS.map((p) => ({ value: p.id, label: p.id === 'equirectangular' ? t('Equirectangular (editable)') : t(p.name) }))}
        onChange={choose}
      />
      {vp && (
        <>
          <p className="style-desc">
            {t(PROJECTIONS.find((p) => p.id === id)?.description ?? '')}{' '}
            {centred ? t('Drag the map to turn it; Info works here, and any editing tool brings back the editable map.') : t('Drag the map to move around; Info works here, and any editing tool brings back the editable map.')}
          </p>
          <Slider
            label={centred ? t('Centre longitude') : t('Central meridian')}
            value={vp.lon0}
            min={-180}
            max={180}
            step={1}
            onChange={(v) => upd({ lon0: v })}
            format={(v) => `${Math.abs(Math.round(v))}° ${v < 0 ? t('W') : t('E')}`}
          />
          {centred && (
            <Slider
              label={t('Centre latitude')}
              value={vp.lat0}
              min={-90}
              max={90}
              step={1}
              onChange={(v) => upd({ lat0: v })}
              format={(v) => (Math.round(v) === 90 ? t('North pole') : Math.round(v) === -90 ? t('South pole') : `${Math.abs(Math.round(v))}° ${v < 0 ? t('S') : t('N')}`)}
            />
          )}
          {id === 'azimuthal' && (
            <>
              <div className="view-chips">
                <button className={'view-chip' + (vp.lat0 === 90 ? ' on' : '')} onClick={() => upd({ lat0: 90 })}>
                  {t('North pole')}
                </button>
                <button className={'view-chip' + (vp.lat0 === -90 ? ' on' : '')} onClick={() => upd({ lat0: -90 })}>
                  {t('South pole')}
                </button>
                <button className={'view-chip' + (vp.extent === 90 ? ' on' : '')} onClick={() => upd({ extent: vp.extent === 90 ? 180 : 90 })}>
                  {t('One hemisphere')}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
