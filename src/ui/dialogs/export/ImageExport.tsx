import { Image } from 'lucide-react';
import { useState } from 'react';
import { exportImage, exportSize, type FogExport } from '../../../editor/export/image';
import { useEditor } from '../../../store/editorStore';
import { useDoc } from '../../../store/docStore';
import { PROJECTIONS, type ProjectionId, type ProjectionParams } from '../../../core/projections';
import { exportProjectedImage, nameScale } from '../../../editor/export/projected/projectedImage';
import { projectedSize } from '../../../editor/export/projected/source';
import { Hint, Segmented, Select, Slider, Toggle } from '../../controls/controls';
import { setAside } from '../../../model/secrets';
import { ProjectionPreview } from '../ProjectionPreview';
import { setReference } from '../../../editor/commands';
import { useTranslation } from 'react-i18next';
import { formatNumber } from '../../../i18n';
import type { RunExport } from './ExportDialog';

const WIDTHS = [1024, 2048, 4096, 8192, 12288];
/** Projected images are drawn on one canvas, so they stay within what browsers handle comfortably. */
const PROJECTED_WIDTHS = [1024, 2048, 4096, 8192];

/** The map as a picture: the projection, the area, the size, what is shown on it. (`shown`: its tab is open; what is set stays while the dialog does.) */
export function ImageExport({ shown, run }: { shown: boolean; run: RunExport }) {
  const { t } = useTranslation();
  const meta = useDoc((s) => s.meta);
  const [region, setRegion] = useState<'world' | 'view'>('view');
  const [width, setWidth] = useState(4096);
  const [fog, setFog] = useState<FogExport>('none');
  const [peaks, setPeaks] = useState(true);
  const [shrinkNames, setShrinkNames] = useState(false);
  const flat = meta?.planet.mapType === 'flat';
  // (how many things the players' map leaves out)
  const secrets = useDoc((st) => setAside(st.doc).secret.filter((x) => !st.doc[x.kind === 'territory' ? 'territories' : x.kind === 'path' ? 'paths' : x.kind === 'object' ? 'objects' : 'labels'][x.id].hidden).length);
  // the tracing picture: shown in images per its own setting
  const reference = useDoc((s) => s.doc.reference);
  // start from what's on screen: the projection being viewed, centred as it is
  const viewing = useEditor((s) => s.viewProjection);
  const [projection, setProjection] = useState<ProjectionParams>(viewing ?? { id: 'equirectangular', lon0: 0, lat0: 90, extent: 180 });
  const projected = !flat && projection.id !== 'equirectangular';
  const size = projected ? projectedSize(projection, Math.min(width, 8192)) : exportSize({ region, width });
  const pickProjection = (id: ProjectionId) =>
    setProjection((p) => ({
      ...p,
      id,
      // sensible starting centres: the north pole for polar maps, a tilted view for the globe
      lat0: id === 'azimuthal' ? 90 : id === 'orthographic' ? 25 : p.lat0,
    }));
  const mp = (size.width * size.height) / 1e6;
  if (!shown) return null;
  return (
    <div className="export-body">
      {!flat && (
        <>
          <Select<ProjectionId> label={t('Projection')} value={projection.id} options={PROJECTIONS.map((p) => ({ value: p.id, label: t(p.name) }))} onChange={pickProjection} />
          <p className="hint">{t(PROJECTIONS.find((p) => p.id === projection.id)?.description ?? '')}</p>
        </>
      )}
      {projected ? (
        <div className="projection-setup">
          <ProjectionPreview params={projection} fog={fog} peaks={peaks} exportWidth={Math.min(width, 8192)} shrinkNames={shrinkNames} onChange={(p) => setProjection((q) => ({ ...q, ...p }))} />
          <div className="projection-controls">
            <Slider
              label={projection.id === 'orthographic' || projection.id === 'azimuthal' ? t('Centre longitude') : t('Central meridian')}
              value={projection.lon0}
              min={-180}
              max={180}
              step={1}
              onChange={(v) => setProjection((p) => ({ ...p, lon0: v }))}
              format={(v) => `${Math.abs(Math.round(v))}° ${v < 0 ? 'W' : 'E'}`}
            />
            {(projection.id === 'orthographic' || projection.id === 'azimuthal') && (
              <Slider
                label={t('Centre latitude')}
                value={projection.lat0}
                min={-90}
                max={90}
                step={1}
                onChange={(v) => setProjection((p) => ({ ...p, lat0: v }))}
                format={(v) => (Math.round(v) === 90 ? t('North pole') : Math.round(v) === -90 ? t('South pole') : `${Math.abs(Math.round(v))}° ${v < 0 ? 'S' : 'N'}`)}
              />
            )}
            {projection.id === 'azimuthal' && (
              <>
                <div className="btn-row">
                  <button className="btn small" onClick={() => setProjection((p) => ({ ...p, lat0: 90 }))}>
                    {t('North pole')}
                  </button>
                  <button className="btn small" onClick={() => setProjection((p) => ({ ...p, lat0: -90 }))}>
                    {t('South pole')}
                  </button>
                </div>
                <Segmented
                  label={t('Shows')}
                  value={String(projection.extent)}
                  onChange={(v) => setProjection((p) => ({ ...p, extent: Number(v) }))}
                  options={[
                    { value: '90', label: t('One hemisphere') },
                    { value: '180', label: t('The whole planet') },
                  ]}
                />
              </>
            )}
          </div>
        </div>
      ) : (
        <Segmented
          label={t('Area')}
          value={region}
          onChange={setRegion}
          options={[
            { value: 'view', label: t('Current view') },
            { value: 'world', label: flat ? t('Whole map') : t('Whole planet') },
          ]}
        />
      )}
      <Segmented
        label={t('Width')}
        value={String(projected ? Math.min(width, 8192) : width)}
        onChange={(v) => setWidth(Number(v))}
        options={(projected ? PROJECTED_WIDTHS : WIDTHS).map((w) => ({ value: String(w), label: `${w}px` }))}
      />
      <Segmented
        label={t('The map is for')}
        value={fog}
        onChange={setFog}
        options={[
          { value: 'none', label: t('The master (all of it)') },
          { value: 'revealed', label: t('The players') },
        ]}
      />
      <Hint>
        {fog === 'none'
          ? secrets
            ? t('Master’s map: no fog over it, and its secret things on it ({n}).', { n: secrets })
            : t('Master’s map: the whole map, no fog over it.')
          : secrets
            ? t('Players’ map: fogged areas are covered, and the secret things are left out ({n}).', { n: secrets })
            : t('Players’ map: fogged areas are covered. Nothing on this map is marked secret.')}
      </Hint>
      <Toggle label={t('Include peak markers')} checked={peaks} onChange={setPeaks} />
      <Toggle label={t('Shrink names')} checked={shrinkNames} onChange={setShrinkNames} hint={t('Off: names look as on screen. On: they keep their size in pixels and come out smaller on a large image.')} />
      {reference && (
        <Toggle
          label={t('Include reference image')}
          checked={reference.inExport}
          onChange={(v) => setReference({ inExport: v }, t('Reference in exports'))}
          hint={t('The same setting as in Layers → Reference image')}
        />
      )}
      <p className="hint">
        {t('Output: {w} × {h} px ({mp} MP). Large images are rendered in tiles and may take a moment.', { w: formatNumber(size.width), h: formatNumber(size.height), mp: formatNumber(mp, 1) })}
      </p>
      <div className="btn-row end">
        <button
          className="btn primary"
          disabled={mp > (projected ? 70 : 160)}
          onClick={() =>
            run(
              () =>
                projected
                  ? exportProjectedImage({ projection, width: Math.min(width, 8192), fog, includePeaks: peaks, screenScale: nameScale(Math.min(width, 8192), Math.min(width, 8192), shrinkNames) })
                  : exportImage({ region, width, fog, includePeaks: peaks, shrinkNames }),
              { format: 'image', projection: flat ? 'flat' : projection.id, audience: fog === 'revealed' ? 'players' : 'master', secrets: secrets ? 'some' : 'none' },
              true,
            )
          }
        >
          <Image size={14} /> {t('Export PNG')}
        </button>
      </div>
    </div>
  );
}
