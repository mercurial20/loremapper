import { localKind } from '../../model/architecture';
import { isGatehouse, isWall, STOREY_M, type RoofCover } from '../../model/buildings';
import type { HouseView } from './house';
import { lit } from './light';
import { courses } from './masonry';
import type { BuildingPalette } from '../buildingView';

type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
type Edge = { a: [number, number]; c: [number, number]; side: number; light: number };
interface Front {
  kind?: string;
  cover: RoofCover;
  height: number;
  storeys: number;
  round: boolean;
  stilt: boolean;
  stone: boolean;
  passage: boolean;
  defended: boolean;
  main: boolean;
  color: string;
}

/** At street scale the beams stay legible before the window bars and door hardware. */
const FRAME_PX = 10;
const JOINERY_PX = 16;

const LANCETS = new Set(['chapel', 'church', 'cathedral', 'monastery', 'campanile']);
const ARCADES = new Set(['riad', 'mosque', 'masjid', 'madrasa', 'iwan', 'caravanserai', 'hammam', 'bazaar', 'chapel-dome']);

/** Front elevations in metres, left to right and up, even on a skew plan. */
export function facade(ctx: Ctx, view: HouseView, edge: Edge, part: Front) {
  const { ppm, u, rise, style } = view;
  const { a, c, side } = edge;
  const { height: h, kind, stone, round } = part;
  const w = Math.hypot(a[0] - c[0], a[1] - c[1]) / ppm;
  const px = Math.min((a[0] - c[0]) / w, ppm * rise) / u;
  if (px * w < 1 || px < 0.6) return;
  const floors = Math.max(1, Math.round(part.storeys));
  const sh = h / floors;
  const base = part.stilt ? STOREY_M : 0;
  const fine = px * sh > JOINERY_PX;
  const brick = kind === 'wall-brick';
  ctx.save();
  ctx.transform((a[0] - c[0]) / w, (a[1] - c[1]) / w, 0, -ppm * rise, c[0], c[1]);
  ctx.strokeStyle = style.ink;
  ctx.lineWidth = Math.max(0.05, 0.7 / px);
  if (!part.stilt && (stone || brick || kind === 'house-cellar')) {
    courses(ctx, style, w, kind === 'house-cellar' ? h / 2 : h, px, brick, side);
  }
  const culture = localKind.get(kind ?? '')?.culture;
  if (px > 3 && (culture === 'north' || culture === 'slavic' || kind === 'wall-pakhsa')) {
    // Hewn logs or broad lifts of rammed earth.
    const earth = kind === 'wall-pakhsa';
    ctx.globalAlpha = earth ? 0.28 : 0.45;
    ctx.fillStyle = style.ink;
    for (let z = base + 0.32; z < h; z += earth ? 1.25 : 0.39) ctx.fillRect(0, z, w, 0.055);
    ctx.globalAlpha = 1;
  }
  if (fine && !round) {
    // The shadow just under the eaves, and a slightly darker footing.
    ctx.fillStyle = style.ink;
    ctx.globalAlpha = 0.21;
    ctx.fillRect(0, h - 0.22, w, 0.22);
    ctx.fillRect(0, base, w, Math.min(0.38, h * 0.09));
    ctx.globalAlpha = 1;
  }

  const along = side % 2 === 0;
  if (isWall(part)) {
    if (along && (kind === 'wall' || kind === 'wall-pakhsa')) slits(ctx, style, w, h, STOREY_M, 1, fine);
    if (along && brick) {
      const count = Math.max(1, Math.round(w / 3.2));
      const bay = w / count;
      for (let i = 0; i < count; i++) {
        arch(ctx, style, (i + 0.5) * bay, 0.3, bay * 0.67, h * 0.69, px, 'brick', part.color);
      }
    }
  } else if (part.passage) {
    if (along) arch(ctx, style, kind === 'steppe-gate' && side === 0 ? w * 0.39 : w / 2, 0, Math.min(4.2, w * 0.78), Math.min(4.4, h * 0.83), px,
      kind === 'gate-timber' || kind === 'gate-log' || kind === 'gate-turf' ? 'timber' : isGatehouse(part) ? 'gate' : 'passage');
  } else if (kind === 'coast-arcade' && along && floors === 1) {
    const count = Math.max(1, Math.round(w / 3));
    for (let i = 0; i < count; i++) arch(ctx, style, w * (i + 0.5) / count, 0, w * 0.72 / count, h * 0.82, px, 'passage');
  } else if (kind === 'gate-niches' && along) {
    for (const t of [0.28, 0.72]) windowArch(ctx, style, w * t, h * 0.44, w * 0.27, h * 0.36, true, fine);
  } else if (part.defended || round) {
    const mill = kind === 'windmill' || kind === 'lighthouse';
    if (!round || (part.defended && side % 3 === 1) || (mill && side % 5 === 2)) {
      const levels = mill ? 3 : floors;
      slits(ctx, style, w, h, h / levels, levels - 1, fine);
    }
  } else if (w >= 2.6) {
    if (kind === 'belfry-clock' && floors === 6) clock(ctx, style, w, h, rise);
    else {
      const wood = lit(style.roofs.shingle[0], 0.68 * edge.light);
      bays(ctx, style, part, w, floors, side, wood, px * sh);
    }
  }
  ctx.restore();
}

function bays(ctx: Ctx, style: BuildingPalette, part: Front, w: number, floors: number, side: number, wood: string, floorPx: number) {
  const { kind, stone, cover, height: h } = part;
  const sh = h / floors;
  const fine = floorPx > JOINERY_PX;
  const along = side % 2 === 0;
  const pointed = LANCETS.has(kind ?? '');
  const culture = localKind.get(kind ?? '')?.culture;
  const arched = ARCADES.has(kind ?? '') || culture === 'desert' || culture === 'nomad' || kind === 'coast-arcade';
  const barn = kind === 'barn';
  const shop = (kind === 'townhouse-shop' || kind === 'inn' || kind === 'east-shop') && part.main;
  const jettied = kind === 'house-jettied' && part.main;
  const timber = !stone && !arched && (cover === 'tile' || cover === 'shingle' || cover === 'thatch');
  // A large double door occupies the middle bay and part of the loft.
  const count = barn ? 1 + 2 * Math.floor(w / 7) : Math.max(1, Math.round(w / 3.4));
  const bay = w / count;
  // The bay window projects over the left of the jettied house.
  const entranceBay = jettied && side === 2 ? count - 1 : Math.floor((count - 1) / 2);
  const door = along && w >= 3.6 ? entranceBay : -1;
  if (culture === 'east') {
    ctx.fillStyle = style.roofs.tile[0];
    for (let i = 0; i <= count; i++) ctx.fillRect(i * (w - 0.21) / count, 0, 0.21, h);
    for (let i = 1; i <= floors; i++) ctx.fillRect(0, i * sh - 0.25, w, 0.25);
  }
  if (jettied) {
    ctx.fillStyle = style.ink;
    ctx.globalAlpha = 0.3;
    ctx.fillRect(0, 0, w, sh);
    ctx.globalAlpha = 1;
  }
  if (timber && floorPx > (jettied ? 5 : FRAME_PX)) {
    frame(ctx, wood, count, bay, sh, floors, part.stilt, jettied, barn ? door : -1);
  }
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5) * bay;
    const entrance = i === door && !part.stilt;
    if (entrance) {
      const wide = barn || pointed;
      const width = Math.min(wide ? 2.8 : 1.26, bay * 0.79);
      const height = Math.min(h * 0.81, sh * (wide ? 1.32 : 0.76));
      if (pointed) {
        const portal = Math.min(height + 0.62, h * 0.8);
        windowArch(ctx, style, x, 0, width, portal, true, fine);
        doorway(ctx, style, wood, x, width * 0.8, portal * 0.65, true, fine);
      } else doorway(ctx, style, wood, x, width, height, wide, fine);
    }
    if (pointed) {
      const sill = entrance ? sh * 1.53 : sh * 0.37;
      if (h * 0.9 - sill > 1.5) windowArch(ctx, style, x, sill, Math.min(1.52, bay * 0.58), h * 0.9 - sill, true, fine);
      continue;
    }
    for (let f = part.stilt ? 1 : 0; f < floors; f++) {
      if (entrance && (f === 0 || (barn && f === 1))) continue;
      const z = sh * f;
      if (kind === 'oasis-screen' && f > 0) {
        ctx.fillStyle = wood;
        ctx.fillRect(x - bay * 0.34, z + sh * 0.27, bay * 0.68, sh * 0.55);
        ctx.fillStyle = style.walls.light;
        for (let k = -3; k <= 3; k++) ctx.fillRect(x + bay * k * 0.08, z + sh * 0.29, 0.06, sh * 0.51);
        for (const t of [0.4, 0.57, 0.73]) ctx.fillRect(x - bay * 0.34, z + sh * t, bay * 0.68, 0.07);
      } else if (arched) windowArch(ctx, style, x, z + sh * 0.27, 1.18, sh * 0.55, false, fine);
      else if (shop && !f && along) counter(ctx, style, x, sh, bay * 0.72, fine);
      else casement(ctx, style, wood, x, z + sh * 0.33, Math.min(bay * 0.33, 1.02), sh * 0.42, fine, !stone && !barn);
    }
  }
}

function frame(ctx: Ctx, wood: string, n: number, bay: number, sh: number, floors: number, stilt: boolean, jettied: boolean, barnDoor: number) {
  ctx.fillStyle = wood;
  const base = stilt ? sh : 0;
  ctx.save();
  ctx.strokeStyle = wood;
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) ctx.fillRect(i * (bay - 0.16 / n), base, 0.16, floors * sh - base);
  for (let f = 1; f < floors; f++) {
    const z = f * sh;
    for (let i = 0; i < n; i++) {
      if (f !== 1 || i !== barnDoor) ctx.fillRect(i * bay, z - (stilt ? 0 : 0.11), bay, 0.22);
      if (jettied && f === 1) {
        for (const t of [0.14, 0.86]) ctx.fillRect((i + t) * bay - 0.11, z - 0.5, 0.22, 0.44);
      }
      // Knee braces run up to the sill, clear of the shutters.
      for (const t of [0, 1]) {
        ctx.moveTo((i + t) * bay, z + sh * 0.32);
        ctx.lineTo((i + (t ? 0.68 : 0.32)) * bay, z + 0.1);
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

function doorway(ctx: Ctx, style: BuildingPalette, wood: string, x: number, w: number, h: number, double: boolean, fine: boolean) {
  const left = x - w / 2;
  ctx.fillStyle = style.ink;
  ctx.fillRect(left - 0.08, 0, w + 0.16, h + 0.09);
  if (!fine) return;
  ctx.fillStyle = wood;
  ctx.fillRect(left + 0.07, 0, w - 0.14, h - 0.13);
  ctx.fillRect(left - 0.23, h + 0.08, w + 0.46, 0.15);
  ctx.fillStyle = style.ink;
  const boards = double ? 8 : 4;
  for (let k = 1; k < boards; k++) ctx.fillRect(left + k * w / boards - 0.02, 0, 0.04, h - 0.13);
  for (let i = 0; i < (double ? 2 : 1); i++) {
    const start = left + w * i;
    const sign = i ? -1 : 1;
    for (const t of [0.23, 0.74]) ctx.fillRect(start, t * h, w * (double ? 0.33 : 0.48) * sign, 0.1);
  }
  ctx.fillStyle = style.walls.light;
  ctx.beginPath();
  ctx.arc(x + w * (double ? 0.08 : 0.28), h * 0.43, 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = style.walls.shade;
  ctx.fillRect(left - 0.13, 0, w + 0.26, 0.16);
  ctx.strokeRect(left - 0.13, 0, w + 0.26, 0.16);
}

function casement(ctx: Ctx, style: BuildingPalette, wood: string, x: number, z: number, w: number, h: number, fine: boolean, shutters: boolean) {
  ctx.fillStyle = style.ink;
  ctx.fillRect(x - w / 2, z, w, h);
  if (!fine) return;
  if (shutters) {
    for (const side of [-1, 1]) {
      const edge = x + side * w * 0.57;
      ctx.fillStyle = wood;
      ctx.fillRect(edge, z, side * 0.41 * w, h);
      ctx.strokeRect(edge, z, side * 0.41 * w, h);
      ctx.fillStyle = style.walls.shade;
      for (const t of [0.18, 0.77]) ctx.fillRect(edge, z + h * t, side * 0.41 * w, 0.065);
    }
  }
  ctx.fillStyle = style.walls.light;
  ctx.fillRect(x - 0.04, z, 0.08, h);
  ctx.fillRect(x - w / 2, z + h * 0.53, w, 0.075);
  ctx.fillStyle = wood;
  ctx.fillRect(x - w * 0.68, z - 0.13, w * 1.36, 0.13);
}

function counter(ctx: Ctx, style: BuildingPalette, x: number, sh: number, w: number, fine: boolean) {
  const left = x - w / 2;
  ctx.fillStyle = style.ink;
  ctx.fillRect(left, sh * 0.28, w, sh * 0.52);
  if (!fine) return;
  ctx.fillStyle = style.roofs.shingle[0];
  for (const t of [0.25, 0.5, 0.75]) ctx.fillRect(left + t * w - 0.05, sh * 0.28, 0.1, sh * 0.52);
  ctx.fillRect(left - 0.14, sh * 0.25, w + 0.28, 0.21);
  ctx.strokeRect(left - 0.14, sh * 0.25, w + 0.28, 0.21);
}

function windowArch(ctx: Ctx, style: BuildingPalette, x: number, z: number, w: number, h: number, pointed: boolean, fine: boolean) {
  const r = w / 2;
  const spring = z + h - Math.min(h * 0.45, w * (pointed ? 0.96 : 0.45));
  ctx.beginPath();
  ctx.moveTo(x - r, z);
  ctx.lineTo(x - r, spring);
  if (pointed) {
    ctx.quadraticCurveTo(x - r, z + h - r * 0.65, x, z + h);
    ctx.quadraticCurveTo(x + r, z + h - r * 0.65, x + r, spring);
  } else ctx.ellipse(x, spring, r, z + h - spring, 0, Math.PI, 0, true);
  ctx.lineTo(x + r, z);
  ctx.closePath();
  ctx.fillStyle = style.ink;
  ctx.fill();
  if (!fine) return;
  ctx.save();
  ctx.strokeStyle = style.walls.shade;
  ctx.lineWidth = 0.18;
  ctx.stroke();
  ctx.strokeStyle = style.walls.light;
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  ctx.moveTo(x, z);
  ctx.lineTo(x, spring);
  if (pointed && z > 0) {
    for (const s of [-1, 1]) {
      ctx.moveTo(x, spring);
      ctx.quadraticCurveTo(x + s * r * 0.45, spring + r, x + s * r * 0.86, spring);
    }
    ctx.moveTo(x - r, z + h * 0.44);
    ctx.lineTo(x + r, z + h * 0.44);
  }
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = style.walls.shade;
  if (z > 0) ctx.fillRect(x - r - 0.2, z - 0.13, w + 0.4, 0.16);
}

function clock(ctx: Ctx, style: BuildingPalette, w: number, h: number, rise: number) {
  const x = w / 2;
  const z = h * 0.84;
  const radius = Math.min(1.65, w * 0.4, h * 0.14 * rise);
  ctx.fillStyle = style.ink;
  ctx.fillRect(x - 0.8, 0, 1.6, h * 0.18);
  for (const f of [0.3, 0.49]) {
    for (const t of [0.34, 0.66]) ctx.fillRect(t * w - 0.28, h * f, 0.56, h * 0.1);
  }
  ctx.beginPath();
  ctx.translate(x, z);
  ctx.scale(1, 1 / rise);
  ctx.arc(0, 0, radius, 0, 2 * Math.PI);
  ctx.fillStyle = style.roofs.canvas[0];
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-radius * 0.6, radius * 0.4);
  ctx.lineTo(0, 0);
  ctx.lineTo(radius * 0.55, radius * 0.7);
  ctx.stroke();
}

function slits(ctx: Ctx, style: BuildingPalette, w: number, h: number, sh: number, rows: number, fine: boolean) {
  if (w < 0.65) return;
  const bays = Math.max(1, Math.round(w / 4));
  for (let f = 1; f <= rows; f++) {
    for (let k = 0; k < bays; k++) {
      const x = (k + 0.5) * w / bays;
      const z = h - sh * (f - 0.24);
      if (fine) {
        ctx.fillStyle = style.walls.shade;
        ctx.fillRect(x - 0.28, z - 0.11, 0.56, sh * 0.48 + 0.22);
      }
      ctx.fillStyle = style.ink;
      ctx.fillRect(x - 0.14, z, 0.28, sh * 0.48);
      if (fine) ctx.fillRect(x - 0.27, z + sh * 0.32, 0.54, 0.1);
    }
  }
}

/** A ring of wedge-shaped stones, or the lintel of a timber gate. */
function arch(ctx: Ctx, style: BuildingPalette, x: number, z: number, w: number, h: number, px: number, kind: 'brick' | 'timber' | 'gate' | 'passage', color = style.walls.light) {
  const r = w / 2;
  const fine = px > 4;
  const depth = kind === 'brick' ? Math.min(0.23, w * 0.16) : Math.min(0.48, w * 0.13);
  const spring = z + h * (kind === 'brick' ? 0.65 : 0.55);
  const timber = kind === 'timber';
  const ring = (d: number) => {
    ctx.beginPath();
    if (timber) ctx.rect(x - r - d, z, w + 2 * d, h + d);
    else {
      ctx.moveTo(x - r - d, z);
      ctx.ellipse(x, spring, r + d, z + h - spring + d, 0, Math.PI, 0, true);
      ctx.lineTo(x + r + d, z);
      ctx.closePath();
    }
  };
  ctx.save();
  ring(depth);
  ctx.fillStyle = timber ? style.roofs.shingle[0] : kind === 'brick' ? lit(color, 1.32) : style.walls.light;
  ctx.fill();
  ctx.stroke();
  if (fine && !timber) {
    const n = kind === 'brick' ? 13 : 11;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const t = i * Math.PI / n;
      ctx.moveTo(x - r * Math.cos(t), spring + (z + h - spring) * Math.sin(t));
      ctx.lineTo(x - (r + depth) * Math.cos(t), spring + (z + h - spring + depth) * Math.sin(t));
    }
    for (let y = spring - 0.58; y > z; y -= 0.58) {
      for (const s of [-1, 1]) {
        ctx.moveTo(x + s * r, y);
        ctx.lineTo(x + s * (r + depth), y);
      }
    }
    ctx.stroke();
  }
  ring(0);
  ctx.fillStyle = kind === 'brick' ? lit(color, 0.54) : style.ink;
  ctx.fill();
  ctx.stroke();
  ctx.clip();
  if (kind === 'brick') {
    ctx.translate(x - r, z);
    courses(ctx, style, w, h, px, true);
  } else if (fine && (timber || kind === 'gate')) {
    ctx.strokeStyle = style.roofs.shingle[0];
    ctx.lineWidth = 0.12;
    ctx.beginPath();
    for (let i = 1; i < 8; i++) {
      const bar = x - r + w * i / 8;
      ctx.moveTo(bar, z + h);
      ctx.lineTo(bar, z + h * 0.57);
    }
    for (const f of [0.66, 0.83]) {
      ctx.moveTo(x - r, z + h * f);
      ctx.lineTo(x + r, z + h * f);
    }
    ctx.stroke();
  }
  ctx.restore();
}
