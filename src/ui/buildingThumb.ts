import { isFenceRun, isWall, kindOf, type Building, type RoofCover } from '../model/buildings';
import { buildingMeshes, type ColourMesh } from '../render/buildingGeometry';

/*
 * A kind of building as a small picture: its roofs and its shadow as the map draws them, from
 * above, fitted to a square. Drawn once for a kind, a roofing and a tone and kept.
 */

const kept = new Map<string, string>();

/** The picture of a kind of building, `px` pixels a side, as a data URL (empty: there is no such kind, or no canvas to draw on). */
export function buildingThumb(kind: string, px: number, cover?: RoofCover, tone = 0): string {
  const key = `${kind}|${px}|${cover ?? ''}|${tone}`;
  const had = kept.get(key);
  if (had !== undefined) return had;
  const k = kindOf(kind);
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const ctx = canvas?.getContext('2d');
  if (!k || !canvas || !ctx) return '';
  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = canvas.height = Math.round(px * scale);
  // (turned a little, as a building on the map seldom lies square to it; of a fence a short length, for it to be seen what it is made of)
  const b: Building = { id: `thumb-${kind}`, x: 0, y: 0, ...k.shape, ...(isFenceRun({ kind }) ? { w: 3.2 } : isWall({ kind }) ? { w: 16 } : {}), kind: kind === 'house' ? undefined : kind, cover: cover ?? k.shape.cover, tone, rot: -0.3 };
  const { roofs, shadows } = buildingMeshes([b], () => ({ mx: 1, my: 1 }));
  let reach = 1;
  for (const m of [roofs, shadows]) for (const v of m.pos) reach = Math.max(reach, Math.abs(v));
  const fit = (canvas.width * 0.47) / reach;
  const draw = (m: ColourMesh) => {
    for (let i = 0; i < m.idx.length; i += 3) {
      const [a, c, e] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]];
      ctx.fillStyle = `rgba(${Math.round(m.col[a * 4] * 255)}, ${Math.round(m.col[a * 4 + 1] * 255)}, ${Math.round(m.col[a * 4 + 2] * 255)}, ${m.col[a * 4 + 3]})`;
      ctx.beginPath();
      for (const v of [a, c, e]) ctx.lineTo(canvas.width / 2 + m.pos[v * 2] * fit, canvas.height / 2 + m.pos[v * 2 + 1] * fit);
      ctx.closePath();
      ctx.fill();
      // (the triangles of one face are closed up: no hair of the ground between them)
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  };
  // (a shadow is one figure, not its triangles: they would be seen where they lie over one another)
  ctx.fillStyle = `rgba(0, 0, 0, ${shadows.col[3] ?? 0})`;
  ctx.beginPath();
  for (let i = 0; i < shadows.idx.length; i += 3) {
    for (const [k, v] of shadows.idx.slice(i, i + 3).entries()) ctx[k ? 'lineTo' : 'moveTo'](canvas.width / 2 + shadows.pos[v * 2] * fit, canvas.height / 2 + shadows.pos[v * 2 + 1] * fit);
    ctx.closePath();
  }
  ctx.fill();
  draw(roofs);
  const url = canvas.toDataURL();
  kept.set(key, url);
  return url;
}
