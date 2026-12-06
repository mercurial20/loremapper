import { assetLibrary } from '../../../assets/library';
import { polygonCentroid } from '../../../core/math';
import { namedPieces } from '../../../model/realms';
import { formatHeight } from '../../../core/units';
import type { MapDocument, MapLabel, NameGroup, NameStyle } from '../../../model/types';
import { objectSize } from '../../../assets/objectGeometry';
import { labelGroup, labelStyle, mapLong, MIN_ICON_PX, MIN_NAME_PX, objectNameGroup, objectNameStyle, objectShowsName, pathNameGroup, pathNameStyle, pathShowsName, peakNameGroup, peakNameStyle, readableAt, screenPx } from '../../../model/names';
import { besidePath, pathAnchor } from '../../../render/NameLayer';
import { isOpenWater } from '../../../terrain/lakes';
import type { StylePreset } from '../../../render/styles';
import { outlineCurve, sampleSpline } from '../../../model/curves';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { editor } from '../../Editor';
import { freshGeography, regionAt } from '../../geography/current';
import { Painter } from './Painter';
import { PI } from './source';
import { drawText, fontCss } from './text';

export interface VectorOptions {
  /** The document drawn (default: the kept one; a picture for the players is drawn from theirs). */
  doc?: MapDocument;
  includePeaks: boolean;
  /** Territories, rivers and roads (the live view gets them from the terrain render instead). */
  shapes: boolean;
  image: (assetId: string) => HTMLImageElement | null;
  /** How many of the picture's pixels one pixel of the screen is (the live view: 1): names are drawn as the screen shows them, their letters as many times larger. */
  screenScale?: number;
}

/** What lies over the land on a projected picture: realms, rivers and roads, symbols, names and peaks, each drawn through the painter's projection in the map's style. */
export function drawVectors(p: Painter, style: StylePreset, opts: VectorOptions) {
  const ctx = p.ctx;
  const doc = opts.doc ?? useDoc.getState().doc;
  const sys = doc.systemLayers;
  const u = p.u;
  const includePeaks = opts.includePeaks;

  // territories: fill, the soft inner band and the border
  if (opts.shapes && sys.territories.visible) {
    ctx.save();
    ctx.globalAlpha = sys.territories.opacity;
    for (const t of Object.values(doc.territories)) {
      if (t.hidden || t.points.length < 3) continue;
      const pts = outlineCurve(t, p.cell);
      p.fillPolygon(pts, () => {
        ctx.fillStyle = t.color;
        ctx.globalAlpha = sys.territories.opacity * Math.min(1, t.fillOpacity * style.territoryFill);
        ctx.fill();
        if (t.fillOnly) return;
        ctx.globalAlpha = sys.territories.opacity * 0.3;
        ctx.strokeStyle = t.color;
        ctx.lineWidth = 10 * u;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.globalAlpha = sys.territories.opacity;
      });
      // (its edge is the borders and the shore: no line of its own)
      if (t.fillOnly) continue;
      const runs = p.runs([...pts, pts[0]]);
      const w = Math.max(t.borderWidth, 0.6) * u;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = t.borderColor;
      if (t.borderStyle === 'double') {
        ctx.lineWidth = w * 3.2;
        p.strokeRuns(runs);
        ctx.strokeStyle = style.paper;
        ctx.lineWidth = w * 1.4;
        p.strokeRuns(runs);
      } else {
        ctx.lineWidth = t.borderStyle === 'dotted' ? w * 1.4 : w;
        ctx.setLineDash(t.borderStyle === 'dashed' ? [w * 5, w * 3] : t.borderStyle === 'dotted' ? [0.01, w * 2.8] : []);
        p.strokeRuns(runs);
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  // borders, with the territories they divide, then roads
  for (const kind of ['border', 'road'] as const) {
    const layer = kind === 'border' ? sys.territories : sys.roads;
    if (!opts.shapes || !layer.visible) continue;
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // (rivers are water: they come with the terrain)
    for (const path of Object.values(doc.paths).filter((x) => !x.hidden && x.points.length >= 2 && x.kind === kind)) {
      const pts = sampleSpline(path.points, p.cell, false, 4);
      const runs = p.runs(pts);
      const w = Math.max(path.width * p.cell, 1.2 * u);
      ctx.strokeStyle = path.color;
      if (path.style === 'double') {
        ctx.lineWidth = w * 1.8;
        p.strokeRuns(runs);
        ctx.strokeStyle = style.paper;
        ctx.lineWidth = w * 0.8;
        p.strokeRuns(runs);
        continue;
      }
      ctx.lineWidth = path.style === 'dotted' ? w * 1.2 : w;
      ctx.setLineDash(path.style === 'solid' ? [] : path.style === 'dotted' ? [0.01, w * 2.6] : [w * 4, w * 2.6]);
      p.strokeRuns(runs);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // symbols, in their layers' order and each layer's opacity
  if (sys.objects.visible) {
    const layers = new Map(doc.objectLayers.map((l, i) => [l.id, { ...l, order: i }]));
    const objs = Object.values(doc.objects)
      .filter((o) => !o.hidden && (layers.get(o.layerId)?.visible ?? true))
      .sort((a, b) => (layers.get(a.layerId)?.order ?? 0) - (layers.get(b.layerId)?.order ?? 0) || a.z - b.z);
    for (const o of objs) {
      const q = p.at(o.x, o.y);
      if (!q) continue;
      const img = opts.image(o.assetId);
      if (!img) continue;
      const aspect = assetLibrary.get(o.assetId)?.aspect ?? img.naturalHeight / Math.max(1, img.naturalWidth);
      const w = o.size * o.scale * p.cell;
      const h = w * aspect * (o.stretch ?? 1);
      ctx.save();
      ctx.translate(q[0], q[1]);
      ctx.rotate((o.rotation * PI) / 180);
      ctx.scale(o.flipX ? -1 : 1, 1);
      ctx.globalAlpha = sys.objects.opacity * o.opacity * (layers.get(o.layerId)?.opacity ?? 1);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }

  // realm names, then free labels
  if (sys.territories.visible) {
    const named = namedPieces(doc.territories);
    for (const t of Object.values(doc.territories)) {
      if (!named.has(t.id)) continue;
      const [lx, ly] = t.labelPos ?? polygonCentroid(t.points);
      const q = p.at(lx, ly);
      if (!q) continue;
      ctx.globalAlpha = sys.territories.opacity;
      drawText(ctx, q[0], q[1], { text: t.name, font: 'display', size: t.labelSize * p.cell, color: t.borderColor, halo: style.labelHalo, letterSpacing: 0.18, uppercase: true, italic: false, curve: 0, rotation: 0, alpha: 0.92 });
    }
  }
  const model = editor.model!;
  const L = mapLong(model.W, model.H);
  // a name too small to read on the picture is left out, as on screen; an adaptive one keeps its
  // group's size on the picture, and is left out when what it names is smaller than it there
  const scale = opts.screenScale ?? 1;
  const fsOf = (st: NameStyle, g: NameGroup) => scale * screenPx(st, g, p.cell / scale);
  const readable = (st: NameStyle, g: NameGroup) => readableAt(st, g, p.cell / scale);
  const textW = (text: string, fs: number, spacing: number) => text.length * fs * (0.62 + spacing);
  const meets = (a: number[], b: number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  // where names are drawn (names and peak markers keep clear of what is drawn first)
  const taken: [number, number, number, number][] = [];
  if (sys.labels.visible) {
    // labels of lands and waters, and free labels: fixed ones always, adaptive ones larger regions first
    const geo = freshGeography();
    const labels: { l: MapLabel; s: NameStyle; fs: number; prio: number; fixed: boolean }[] = [];
    for (const l of Object.values(doc.labels)) {
      if (l.hidden || !l.text) continue;
      const g = labelGroup(doc, l);
      const s = labelStyle(doc, l, L);
      if (!g.visible || !readable(s, g)) continue;
      // a label naming a landmass or body of water that is gone is left out
      if (l.anchor && isOpenWater(model, l.anchor.x, l.anchor.y) === l.anchor.land) continue;
      const fs = fsOf(s, g);
      const fixed = !s.adaptive || g.always;
      let span = 0;
      if (!fixed && l.anchor) {
        const r = geo ? regionAt(geo, l.anchor.x, l.anchor.y) : null;
        span = r && r.land === l.anchor.land ? Math.max(r.x1 - r.x0, r.y1 - r.y0) : Math.max(l.anchor.w ?? 0, l.anchor.h ?? 0);
        if (span && span * p.cell < 0.8 * textW(l.text, fs, l.letterSpacing)) continue;
      }
      labels.push({ l, s, fs, prio: fixed ? Infinity : (span || fs) * (l.anchor?.land ? 1.3 : 1), fixed });
    }
    labels.sort((a, b) => b.prio - a.prio);
    for (const { l, s, fs, fixed } of labels) {
      const q = p.at(l.x, l.y);
      if (!q) continue;
      const hw = textW(l.text, fs, l.letterSpacing) / 2 + 2;
      const box: [number, number, number, number] = [q[0] - hw, q[1] - fs * 0.7, q[0] + hw, q[1] + fs * 0.7];
      if (!fixed && taken.some((b) => meets(b, box))) continue;
      taken.push(box);
      ctx.globalAlpha = sys.labels.opacity;
      drawText(ctx, q[0], q[1], {
        text: l.text,
        font: s.font,
        size: fs,
        color: s.color,
        halo: s.halo ? style.labelHalo : null,
        letterSpacing: l.letterSpacing,
        uppercase: s.uppercase,
        italic: s.italic,
        curve: l.curve,
        rotation: l.rotation,
        alpha: l.opacity,
      });
    }
    // the names of objects and rivers, larger first where they crowd
    const names: { x: number; y: number; rotation: number; text: string; s: NameStyle; fs: number; prio: number; always: boolean }[] = [];
    if (sys.objects.visible)
      for (const o of Object.values(doc.objects)) {
        if (o.hidden || !objectShowsName(o) || !(doc.objectLayers.find((l) => l.id === o.layerId)?.visible ?? true)) continue;
        const g = objectNameGroup(doc, o);
        const s = objectNameStyle(doc, o, L);
        const { w, h } = objectSize(o);
        if (!g.visible || !readable(s, g) || w * p.cell < MIN_ICON_PX) continue;
        const fs = fsOf(s, g);
        const [ox, oy] = o.nameOffset ?? [0, h / 2 + (fs / p.cell) * 0.95];
        names.push({ x: o.x + ox, y: o.y + oy, rotation: 0, text: o.name, s, fs, prio: w, always: g.always });
      }
    for (const path of Object.values(doc.paths)) {
        if (!(path.kind === 'road' ? sys.roads : sys.paths).visible) continue;
        if (path.hidden || path.oxbow || !pathShowsName(path) || path.points.length < 2) continue;
        const g = pathNameGroup(doc, path);
        const s = pathNameStyle(doc, path, L);
        if (!g.visible || !readable(s, g)) continue;
        const fs = fsOf(s, g);
        const at = pathAnchor(path);
        if (s.adaptive && !g.always && at.length * p.cell < 1.2 * textW(path.name, fs, 0.02)) continue;
        names.push({ ...besidePath(path, at, fs / p.cell), text: path.name, s, fs, prio: path.width * 4 + at.length * 0.02, always: g.always });
      }
    names.sort((a, b) => Number(b.always) - Number(a.always) || b.prio - a.prio);
    for (const n of names) {
      const q = p.at(n.x, n.y);
      if (!q) continue;
      const fs = n.fs;
      const hw = n.text.length * fs * 0.38 + 3;
      const box: [number, number, number, number] = [q[0] - hw, q[1] - fs * 0.7, q[0] + hw, q[1] + fs * 0.7];
      if (!n.always && taken.some((b) => meets(b, box))) continue;
      taken.push(box);
      ctx.globalAlpha = sys.labels.opacity;
      drawText(ctx, q[0], q[1], { text: n.text, font: n.s.font, size: fs, color: n.s.color, halo: n.s.halo ? style.labelHalo : null, letterSpacing: n.s.uppercase ? 0.1 : 0.02, uppercase: n.s.uppercase, italic: n.s.italic, curve: 0, rotation: n.rotation, alpha: 1 });
    }
  }
  ctx.globalAlpha = 1;

  // peaks: ▲ name · elevation, decluttered like the editor's markers
  if (includePeaks && doc.view.showPeaks && sys.peaks.visible) {
    const units = useEditor.getState().units;
    const ranked = useEditor
      .getState()
      .peaks.filter((k) => k.designated || k.elevation >= doc.view.peakMinElevation)
      .sort((a, b) => Number(b.designated) - Number(a.designated) || b.elevation - a.elevation);
    const placed: [number, number, number, number][] = [];
    for (const k of ranked) {
      if (placed.length >= 150) break;
      const ann = k.annotationId ? doc.peaks[k.annotationId] : undefined;
      const pg = peakNameGroup(doc, ann);
      const ps = peakNameStyle(doc, ann, L);
      if (!pg.visible || (!k.designated && !readable(ps, pg))) continue;
      // the marker's own scale: its letter size on the picture, against the editor's 12 px font
      const fs = Math.max(fsOf(ps, pg), scale * MIN_NAME_PX * 0.7);
      const ku = fs / 12;
      const q = p.at(k.x, k.y);
      if (!q) continue;
      const lines = [...(k.name ? [ps.uppercase ? k.name.toUpperCase() : k.name] : []), formatHeight(k.elevation, units)];
      const bw = Math.max(96 * ku, Math.max(...lines.map((l) => l.length)) * 6.6 * ku + 24 * ku);
      const box: [number, number, number, number] = [q[0] - bw / 2, q[1] - 24 * ku, q[0] + bw / 2, q[1] + (lines.length * 13 + 30) * ku];
      // against names, only what the marker covers: its triangle and its text
      const tw = (Math.max(...lines.map((l) => l.length)) * 6.6 * ku) / 2;
      const ink: [number, number, number, number] = [q[0] - Math.max(tw, 8 * ku), q[1] - 10 * ku, q[0] + Math.max(tw, 8 * ku), q[1] + (6 + lines.length * 13) * ku];
      const over = (a: [number, number, number, number]) => (b: [number, number, number, number]) => b[0] < a[2] && b[2] > a[0] && b[1] < a[3] && b[3] > a[1];
      if (!k.designated && (placed.some(over(box)) || taken.some(over(ink)))) continue;
      // a label running off the map's rim would be cut: leave that peak out
      if (!p.inside(q[0] - tw, q[1] + 6 * ku) || !p.inside(q[0] + tw, q[1] + (6 + lines.length * 13) * ku)) continue;
      placed.push(box);
      ctx.save();
      ctx.globalAlpha = sys.peaks.opacity;
      ctx.beginPath();
      ctx.moveTo(q[0], q[1] - 9 * ku);
      ctx.lineTo(q[0] + 7 * ku, q[1] + 3 * ku);
      ctx.lineTo(q[0] - 7 * ku, q[1] + 3 * ku);
      ctx.closePath();
      ctx.fillStyle = k.designated ? '#8f2a1e' : ps.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.6 * ku;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.font = fontCss(ps.font, fs, ps.italic).replace(/^400/, '600');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 3.2 * ku;
      ctx.strokeStyle = style.labelHalo;
      ctx.fillStyle = ps.color;
      lines.forEach((line, i) => {
        if (ps.halo) ctx.strokeText(line, q[0], q[1] + 6 * ku + i * 13 * ku);
        ctx.fillText(line, q[0], q[1] + 6 * ku + i * 13 * ku);
      });
      ctx.restore();
    }
  }
}
