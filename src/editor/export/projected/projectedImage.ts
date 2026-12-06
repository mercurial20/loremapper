import { makeProjection, type ProjectionParams } from '../../../core/projections';
import { STYLE_PRESETS } from '../../../render/styles';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { editor } from '../../Editor';
import { docFor, type FogExport } from '../image';
import { downloadBlob, safeFileName } from '../../png';
import { t } from '../../../i18n';
import { Painter } from './Painter';
import { assetImage } from './assetImages';
import { type ProjectionSource, projectedSize, renderProjectionSource, reproject, sourceWidth } from './source';
import { drawVectors } from './vectors';

/**
 * Images of a planet in other map projections. The terrain is rendered on the
 * editor's own (equirectangular) grid and resampled pixel by pixel; rivers,
 * roads, borders, symbols and labels are then drawn in the projection itself,
 * so text stays upright and readable even where the grid is most stretched.
 */

export interface ProjectedExportOptions {
  projection: ProjectionParams;
  width: number;
  fog: FogExport;
  includePeaks: boolean;
  /** How many of the picture's pixels one pixel of the screen is, for its names (see `nameScale`). */
  screenScale: number;
}

/**
 * The scale of the names on a picture `width` pixels wide that shows an export `exportWidth` wide:
 * as the screen shows them (the picture taken as wide as the screen's view), or, shrunk, at their
 * size in the export's own pixels.
 */
export const nameScale = (width: number, exportWidth: number, shrink: boolean) => (shrink ? width / exportWidth : width / editor.renderer!.camera.viewW);

/**
 * Draw the planet in a projection onto a canvas: resampled terrain, the
 * vector layers drawn in place, the players' fog on top and a thin frame.
 */
export async function drawProjected(canvas: HTMLCanvasElement, o: ProjectedExportOptions, src: ProjectionSource, onProgress?: (stage: string, f: number) => void) {
  const proj = makeProjection(o.projection);
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d')!;
  const doc = docFor(o.fog);
  const style = STYLE_PRESETS[doc.view.style] ?? STYLE_PRESETS.parchment;
  const globe = o.projection.id === 'orthographic';
  const tick = async (stage: string, f: number) => {
    onProgress?.(stage, f);
    await new Promise((res) => setTimeout(res, 0));
  };
  ctx.clearRect(0, 0, W, H);
  ctx.putImageData(await reproject(proj, src.terrain, src.w, src.h, W, H, globe, (f) => tick(t('Reprojecting the terrain…'), f)), 0, 0);
  const painter = new Painter(ctx, proj, W, H);
  await tick(t('Drawing borders, rivers and labels…'), 0);
  // load every symbol's picture first, so drawing is one synchronous pass
  const ids = [...new Set(Object.values(doc.objects).map((x) => x.assetId))];
  const pics = new Map(await Promise.all(ids.map(async (id) => [id, await assetImage(id)] as const)));
  drawVectors(painter, style, { doc, includePeaks: o.includePeaks, shapes: true, image: (id) => pics.get(id) ?? null, screenScale: o.screenScale });
  if (src.fog) {
    const fog = await reproject(proj, src.fog, src.w, src.h, W, H, false, (f) => tick(t('Reprojecting the fog…'), f));
    const layer = document.createElement('canvas');
    layer.width = W;
    layer.height = H;
    layer.getContext('2d')!.putImageData(fog, 0, 0);
    ctx.drawImage(layer, 0, 0);
  }
  // frame the map (the editor's own grid needs none)
  if (o.projection.id !== 'equirectangular') {
    ctx.save();
    ctx.strokeStyle = style.coastInk;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.6 * painter.u;
    for (let part = 0; part < proj.parts; part++) {
      ctx.beginPath();
      proj.outline(part).forEach((q, i) => {
        const [X, Y] = painter.px(q);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      });
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();
  }
}

export async function exportProjectedImage(o: ProjectedExportOptions) {
  const meta = useDoc.getState().meta!;
  const { width, height } = projectedSize(o.projection, o.width);
  const st = useEditor.getState();
  st.set({ busy: t('Rendering the planet…') });
  try {
    const src = await renderProjectionSource(sourceWidth(o.projection, width), o.fog, (f) => st.set({ busy: `${t('Rendering the planet…')} ${Math.round(f * 100)}%` }));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    await drawProjected(canvas, o, src, (stage, f) => st.set({ busy: `${stage} ${Math.round(f * 100)}%` }));
    st.set({ busy: t('Saving the image…') });
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) throw new Error(t('The browser could not encode an image this large. Try a smaller width.'));
    downloadBlob(blob, `${safeFileName(meta.name)}-${o.projection.id}${o.fog === 'revealed' ? '-player' : ''}-${width}x${height}.png`);
  } finally {
    st.set({ busy: null });
  }
}
