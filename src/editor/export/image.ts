import { RenderTexture } from 'pixi.js';
import { Camera } from '../../render/Camera';
import { playersDoc } from '../../model/secrets';
import type { MapDocument } from '../../model/types';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { lightsUp } from '../../store/holiday';
import { editor } from '../Editor';
import { downloadBlob, encodePng, safeFileName } from '../png';
import { t } from '../../i18n';

/**
 * For whom the picture is. `none`: the master's, the whole map with no fog over it and its secrets
 * on it. `revealed`: the players', the fog as they see it and what is kept from them left out.
 */
export type FogExport = 'none' | 'revealed';

/** The document a picture is drawn from: the kept one, or the players' (see model/secrets.ts). */
export const docFor = (fog: FogExport): MapDocument => (fog === 'revealed' ? playersDoc(useDoc.getState().doc) : useDoc.getState().doc);

export interface ImageExportOptions {
  region: 'world' | 'view';
  width: number;
  fog: FogExport;
  includePeaks: boolean;
  /** Names keep their size in pixels, so on a picture larger than the screen they come out smaller beside the land (else: as the screen shows them). */
  shrinkNames: boolean;
}

const MAX_TILE = 4096;
const BAND = 512;

/** Size in pixels an export would have. */
export function exportSize(o: Pick<ImageExportOptions, 'region' | 'width'>): { width: number; height: number } {
  const r = editor.renderer!;
  const m = editor.model!;
  if (o.region === 'world') return { width: o.width, height: Math.round((o.width * m.H) / m.W) };
  const v = r.camera.visible;
  const y0 = Math.max(0, v.y0);
  const y1 = Math.min(m.H, v.y1);
  return { width: o.width, height: Math.max(1, Math.round((o.width * (y1 - y0)) / (v.x1 - v.x0))) };
}

/**
 * Render a world rectangle to RGBA rows, band by band, tile by tile, so the
 * output may exceed the GPU's maximum texture size.
 */
async function renderToPng(x0: number, y0: number, x1: number, y1: number, outW: number, outH: number, o: ImageExportOptions, text?: Record<string, string>) {
  const r = editor.renderer!;
  const L = editor.layers!;
  const kept = useDoc.getState().doc;
  const shown = docFor(o.fog);
  editor.showDocument(shown, kept);
  editor.finishRivers();
  const zoom = outW / (x1 - x0);
  const overlayVisible = L.overlay.container.visible;
  const fogVisible = r.fog.container.visible;
  const peaksVisible = L.peaks.container.visible;
  const refVisible = L.reference.container.visible;
  L.overlay.container.visible = false;
  // (the New Year's lights are no part of the map, nor is the dress they put on its walls)
  L.buildings.setFestive(false);
  r.showPicked(false);
  // the tracing picture is drawn only when it's switched on for exports
  if (!useDoc.getState().doc.reference?.inExport) L.reference.container.visible = false;
  if (o.fog === 'none') r.fog.container.visible = false;
  else {
    r.fog.container.visible = true;
    r.fogPreviewOverride = false;
    r.applyStyle(useDoc.getState().doc, useDoc.getState().meta!, false);
  }
  if (!o.includePeaks) L.peaks.container.visible = false;
  const cam = new Camera(editor.model!.W, editor.model!.H);
  cam.viewW = outW;
  cam.viewH = outH;
  cam.zoom = zoom;
  cam.x = (x0 + x1) / 2;
  cam.y = (y0 + y1) / 2;
  L.peaks.cameraOverride = cam;
  L.settlements.cameraOverride = cam;
  L.names.cameraOverride = cam;
  L.labels.cameraOverride = cam;
  // names as the screen shows them: the picture is as many times wider than the screen's view
  L.peaks.screenScale = L.settlements.screenScale = L.names.screenScale = L.labels.screenScale = o.shrinkNames ? 1 : outW / r.camera.viewW;

  const band = new Uint8Array(outW * BAND * 4);
  let bandY = -1;
  const rt = RenderTexture.create({ width: Math.min(MAX_TILE, outW), height: BAND, resolution: 1 });
  const renderBand = (by: number) => {
    const bh = Math.min(BAND, outH - by);
    band.fill(0);
    for (let bx = 0; bx < outW; bx += MAX_TILE) {
      const bw = Math.min(MAX_TILE, outW - bx);
      rt.resize(bw, bh, 1);
      const cx = x0 + (bx + bw / 2) / zoom;
      const cy = y0 + (by + bh / 2) / zoom;
      r.drawWorld(zoom, cx, cy, bw, bh, rt);
      const { pixels } = r.renderer.extract.pixels(rt);
      for (let j = 0; j < bh; j++) {
        const src = pixels.subarray(j * bw * 4, (j + 1) * bw * 4);
        band.set(src, (j * outW + bx) * 4);
      }
    }
    // un-premultiply partially transparent pixels
    for (let i = 0; i < band.length; i += 4) {
      const a = band[i + 3];
      if (a > 0 && a < 255) {
        band[i] = Math.min(255, (band[i] * 255) / a);
        band[i + 1] = Math.min(255, (band[i + 1] * 255) / a);
        band[i + 2] = Math.min(255, (band[i + 2] * 255) / a);
      }
    }
    bandY = by;
  };
  try {
    return await encodePng({
      width: outW,
      height: outH,
      colorType: 6,
      bitDepth: 8,
      text,
      row: async (y) => {
        const by = Math.floor(y / BAND) * BAND;
        if (by !== bandY) {
          renderBand(by);
          useEditor.getState().set({ busy: `Rendering… ${Math.round((by / outH) * 100)}%` });
          await new Promise((res) => setTimeout(res, 0));
        }
        const j = y - by;
        return band.subarray(j * outW * 4, (j + 1) * outW * 4);
      },
    });
  } finally {
    rt.destroy(true);
    L.peaks.cameraOverride = null;
    L.settlements.cameraOverride = null;
    L.names.cameraOverride = null;
    L.labels.cameraOverride = null;
    L.peaks.screenScale = L.settlements.screenScale = L.names.screenScale = L.labels.screenScale = 1;
    r.showPicked(true);
    L.overlay.container.visible = overlayVisible;
    L.buildings.setFestive(lightsUp());
    r.fog.container.visible = fogVisible;
    L.peaks.container.visible = peaksVisible;
    L.reference.container.visible = refVisible;
    r.fogPreviewOverride = null;
    editor.showDocument(kept, shown);
    r.applyStyle(useDoc.getState().doc, useDoc.getState().meta!, useEditor.getState().fogPreview);
    r.renderFrame();
  }
}

/**
 * Render the whole world, equirectangular, into one RGBA buffer (straight
 * alpha) with only some layers: the terrain alone (projected exports draw the
 * vector layers themselves), the terrain with borders, rivers and roads (the
 * mini globe), or the fog alone over a transparent background. Small images
 * (one band) are rendered without yielding, so the view never shows a frame
 * with layers hidden. `players`: drawn from the players' document (a secret river is not on it).
 */
export async function renderWorldPixels(outW: number, outH: number, what: 'terrain' | 'map' | 'fog', onProgress?: (f: number) => void, players = false): Promise<Uint8ClampedArray> {
  const r = editor.renderer!;
  const L = editor.layers!;
  const m = editor.model!;
  const kept = useDoc.getState().doc;
  const shown = players ? playersDoc(kept) : kept;
  editor.showDocument(shown, kept);
  editor.finishRivers();
  const vectorRoots = (what === 'map' ? [L.objects, L.names, L.labels, L.peaks, L.overlay] : [L.territories, L.borders, L.paths, L.objects, L.names, L.labels, L.peaks, L.overlay]).map((l) => l.container);
  // exports include the tracing picture only when asked to; the fog pass never does
  if (what === 'fog' || (what === 'terrain' && !useDoc.getState().doc.reference?.inExport)) vectorRoots.push(L.reference.container);
  if (what === 'map') L.territories.setLabelsVisible(false);
  const saved = vectorRoots.map((c) => c.visible);
  const terrainVisible = r.terrain.container.visible;
  const fogVisible = r.fog.container.visible;
  const bgAlpha = r.renderer.background.alpha;
  for (const c of vectorRoots) c.visible = false;
  L.buildings.setFestive(false);
  r.showPicked(false);
  if (what === 'fog') {
    // players' fog (applying the style resets layer visibility, so hide the terrain after it)
    r.fogPreviewOverride = false;
    r.applyStyle(useDoc.getState().doc, useDoc.getState().meta!, false);
    r.terrain.container.visible = false;
    r.fog.container.visible = true;
    r.renderer.background.alpha = 0;
  } else r.fog.container.visible = false;
  const zoom = outW / m.W;
  const out = new Uint8ClampedArray(outW * outH * 4);
  const rt = RenderTexture.create({ width: Math.min(MAX_TILE, outW), height: BAND, resolution: 1 });
  try {
    for (let by = 0; by < outH; by += BAND) {
      const bh = Math.min(BAND, outH - by);
      for (let bx = 0; bx < outW; bx += MAX_TILE) {
        const bw = Math.min(MAX_TILE, outW - bx);
        rt.resize(bw, bh, 1);
        r.drawWorld(zoom, (bx + bw / 2) / zoom, (by + bh / 2) / zoom, bw, bh, rt);
        const { pixels } = r.renderer.extract.pixels(rt);
        for (let j = 0; j < bh; j++) out.set(pixels.subarray(j * bw * 4, (j + 1) * bw * 4), ((by + j) * outW + bx) * 4);
      }
      onProgress?.((by + bh) / outH);
      if (by + BAND < outH) await new Promise((res) => setTimeout(res, 0));
    }
    // straight alpha for compositing
    for (let i = 0; i < out.length; i += 4) {
      const a = out[i + 3];
      if (a > 0 && a < 255) {
        out[i] = (out[i] * 255) / a;
        out[i + 1] = (out[i + 1] * 255) / a;
        out[i + 2] = (out[i + 2] * 255) / a;
      }
    }
    return out;
  } finally {
    rt.destroy(true);
    vectorRoots.forEach((c, i) => (c.visible = saved[i]));
    L.buildings.setFestive(lightsUp());
    L.territories.setLabelsVisible(true);
    r.showPicked(true);
    r.terrain.container.visible = terrainVisible;
    r.fog.container.visible = fogVisible;
    r.renderer.background.alpha = bgAlpha;
    r.fogPreviewOverride = null;
    editor.showDocument(kept, shown);
    r.applyStyle(useDoc.getState().doc, useDoc.getState().meta!, useEditor.getState().fogPreview);
    r.renderFrame();
  }
}

/** The rectangle of the world a picture shows, in its cells. */
function exportRect(region: ImageExportOptions['region']): { x0: number; y0: number; x1: number; y1: number } {
  const m = editor.model!;
  if (region === 'world') return { x0: 0, y0: 0, x1: m.W, y1: m.H };
  const v = editor.renderer!.camera.visible;
  return { x0: v.x0, y0: Math.max(0, v.y0), x1: v.x1, y1: Math.min(m.H, v.y1) };
}

export async function exportImage(o: ImageExportOptions) {
  const { width, height } = exportSize(o);
  const { x0, y0, x1, y1 } = exportRect(o.region);
  const meta = useDoc.getState().meta!;
  useEditor.getState().set({ busy: t('Rendering…') });
  try {
    const blob = await renderToPng(x0, y0, x1, y1, width, height, o, {
      Title: meta.name,
      Software: 'Loremapper',
      Description: o.fog === 'revealed' ? 'Player map (revealed areas only, secrets left out)' : 'Complete map',
    });
    downloadBlob(blob, `${safeFileName(meta.name)}${o.fog === 'revealed' ? '-player' : ''}-${width}x${height}.png`);
  } finally {
    useEditor.getState().set({ busy: null });
  }
}

/** The open map as a picture to trace from on a drawn one: with its names or without, and how broad and high the ground on it is, metres. */
export async function snapshot(o: { region: 'world' | 'view'; names: boolean }): Promise<{ blob: Blob; w: number; h: number }> {
  const L = editor.layers!;
  const { x0, y0, x1, y1 } = exportRect(o.region);
  const width = x1 - x0 >= y1 - y0 ? 3072 : Math.round((3072 * (x1 - x0)) / (y1 - y0));
  const named = [L.names, L.labels].map((l) => l.container);
  const shown = named.map((c) => c.visible);
  if (!o.names) {
    for (const c of named) c.visible = false;
    L.territories.setLabelsVisible(false);
    L.settlements.namesShown = false;
  }
  try {
    const blob = await renderToPng(x0, y0, x1, y1, width, Math.round((width * (y1 - y0)) / (x1 - x0)), { region: o.region, width, fog: 'none', includePeaks: o.names, shrinkNames: false });
    const cell = editor.model!.geo.kmPerCellY * 1000;
    return { blob, w: (x1 - x0) * cell, h: (y1 - y0) * cell };
  } finally {
    named.forEach((c, i) => (c.visible = shown[i]));
    L.territories.setLabelsVisible(true);
    L.settlements.namesShown = true;
    useEditor.getState().set({ busy: null });
  }
}

/** Small PNG of the whole world for the projects list. */
export async function renderThumbnail(): Promise<Blob | null> {
  const r = editor.renderer;
  const m = editor.model;
  const L = editor.layers;
  if (!r || !m || !L) return null;
  const w = 320;
  const h = 160;
  const rt = RenderTexture.create({ width: w, height: h, resolution: 1 });
  const ov = L.overlay.container.visible;
  const pk = L.peaks.container.visible;
  L.overlay.container.visible = false;
  L.peaks.container.visible = false;
  r.showPicked(false);
  try {
    r.drawWorld(w / m.W, m.W / 2, m.H / 2, w, h, rt);
    const canvas = r.renderer.extract.canvas(rt) as HTMLCanvasElement;
    return await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), 'image/png'));
  } finally {
    rt.destroy(true);
    L.overlay.container.visible = ov;
    L.peaks.container.visible = pk;
    r.showPicked(true);
  }
}
