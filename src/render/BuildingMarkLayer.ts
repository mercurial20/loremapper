import { Container, Graphics } from 'pixi.js';
import { buildingsOf, type Building, type Scale } from '../model/buildings';
import type { DetailArea } from '../model/types';
import type { Camera } from './Camera';
import type { WorldLayer } from './MapRenderer';

/*
 * Small signs over the buildings that matter, where a settlement is near enough for its houses
 * to be seen but too far to tell which is which: a cross over the church, a mug over the inn, a
 * hammer over the smithy. Each a white round with its sign in ink, the same size on the screen
 * whatever the zoom; gone when the view is close enough to know a building by its roofs, and
 * when it is so far that the settlement's own mark stands for it (see SettlementLayer).
 */

/** The signs: which kinds bear which, and which come first where two would lie on each other. */
type Sign = 'cross' | 'castle' | 'flag' | 'mug' | 'hammer' | 'sails' | 'stall' | 'crate' | 'shoe' | 'shield' | 'anchor' | 'gate' | 'crescent' | 'temple' | 'yurt' | 'cairn' | 'light';
const SIGN_OF: Record<string, [Sign, number]> = {
  castle: ['castle', 10],
  church: ['cross', 9],
  townhall: ['flag', 8],
  monastery: ['cross', 7],
  markethall: ['stall', 6],
  gatehouse: ['gate', 5],
  inn: ['mug', 5],
  guildhall: ['flag', 4],
  barracks: ['shield', 4],
  smithy: ['hammer', 3],
  mill: ['sails', 3],
  windmill: ['sails', 3],
  stable: ['shoe', 2],
  warehouse: ['crate', 2],
  boathouse: ['anchor', 2],
  customs: ['flag', 4],
  shipyard: ['anchor', 3],
  chapel: ['cross', 2],
  manor: ['castle', 2],
  pavilion: ['flag', 6],
  // (other faiths and peoples: see model/styles.ts)
  mosque: ['crescent', 9],
  masjid: ['crescent', 2],
  madrasa: ['flag', 4],
  temple: ['temple', 9],
  shrine: ['temple', 2],
  ovoo: ['cairn', 7],
  'chapel-dome': ['cross', 2],
  caravanserai: ['mug', 5],
  bazaar: ['stall', 6],
  'yurt-great': ['yurt', 8],
  lighthouse: ['light', 6],
};

/** A sign is there while a metre is between these many pixels on the screen, in full between the inner two. */
const FROM = 0.22;
const FULL_FROM = 0.32;
const FULL_TO = 1.3;
const TO = 2;
/** A sign's round, px; and no more signs than this at once. */
const R = 7.5;
const MOST = 160;

/** A sign drawn in ink, about (0, 0), within a box of 9 px. */
function draw(g: Graphics, sign: Sign, ink: number) {
  const line = { width: 1.6, color: ink, cap: 'round' as const, join: 'round' as const };
  if (sign === 'cross') g.moveTo(0, -4.5).lineTo(0, 4.5).moveTo(-3, -1.5).lineTo(3, -1.5).stroke(line);
  else if (sign === 'castle') g.poly([-4, 4, -4, -3, -2.4, -3, -2.4, -1.4, -0.8, -1.4, -0.8, -3, 0.8, -3, 0.8, -1.4, 2.4, -1.4, 2.4, -3, 4, -3, 4, 4]).fill({ color: ink });
  else if (sign === 'flag') g.moveTo(-2.5, 4.5).lineTo(-2.5, -4.5).stroke(line).poly([-2.5, -4.5, 3.8, -2.4, -2.5, -0.3]).fill({ color: ink });
  else if (sign === 'mug') g.roundRect(-3.6, -3.2, 5.2, 6.8, 1).fill({ color: ink }).arc(1.6, 0.2, 2.3, -Math.PI / 2, Math.PI / 2).stroke(line);
  else if (sign === 'hammer') g.moveTo(-3, 4).lineTo(1.2, -0.8).stroke(line).poly([-0.6, -4.2, 4.2, -0.2, 2.6, 1.6, -2.2, -2.4]).fill({ color: ink });
  else if (sign === 'sails') g.moveTo(-4, -4).lineTo(4, 4).moveTo(4, -4).lineTo(-4, 4).stroke(line).circle(0, 0, 1.5).fill({ color: ink });
  else if (sign === 'stall') g.poly([-4.6, -0.6, 0, -4.4, 4.6, -0.6]).fill({ color: ink }).moveTo(-3.2, -0.6).lineTo(-3.2, 4.2).moveTo(3.2, -0.6).lineTo(3.2, 4.2).stroke(line);
  else if (sign === 'crate') g.rect(-3.6, -3.6, 7.2, 7.2).stroke(line).moveTo(-3.6, -3.6).lineTo(3.6, 3.6).moveTo(3.6, -3.6).lineTo(-3.6, 3.6).stroke({ ...line, width: 1.1 });
  else if (sign === 'shoe') g.moveTo(-3, 4).lineTo(-3, -0.5).arc(0, -0.5, 3, Math.PI, 0).lineTo(3, 4).stroke({ ...line, width: 2 });
  else if (sign === 'shield') g.poly([-3.6, -4, 3.6, -4, 3.6, 0.6, 0, 4.6, -3.6, 0.6]).fill({ color: ink });
  else if (sign === 'crescent') g.circle(-0.5, 0, 4.4).fill({ color: ink }).circle(1.5, 0, 3.5).cut();
  else if (sign === 'temple') g.poly([-4.8, -1.6, 0, -4.6, 4.8, -1.6]).fill({ color: ink }).moveTo(-3.2, -1.2).lineTo(-3.2, 3.4).moveTo(0, -1.2).lineTo(0, 3.4).moveTo(3.2, -1.2).lineTo(3.2, 3.4).moveTo(-4.4, 4.2).lineTo(4.4, 4.2).stroke(line);
  else if (sign === 'yurt') g.poly([-4.3, 4, -4.3, 0.4, -2.4, -2.6, 0, -3.8, 2.4, -2.6, 4.3, 0.4, 4.3, 4, 1.2, 4, 1.2, 1, -1.2, 1, -1.2, 4]).fill({ color: ink });
  else if (sign === 'cairn') g.circle(-2.3, 2.5, 2.1).circle(2.3, 2.5, 2.1).circle(0, -1.2, 2.1).fill({ color: ink });
  else if (sign === 'light') g.poly([-1.6, 4.4, -1, -1, 1, -1, 1.6, 4.4]).fill({ color: ink }).circle(0, -2.6, 1.3).fill({ color: ink }).moveTo(-4.6, -3.6).lineTo(-2.6, -3).moveTo(4.6, -3.6).lineTo(2.6, -3).moveTo(-4.4, -1).lineTo(-2.8, -1.6).moveTo(4.4, -1).lineTo(2.8, -1.6).stroke({ ...line, width: 1.1 });
  else if (sign === 'anchor') g.moveTo(0, -4.4).lineTo(0, 4).moveTo(-2, -2.4).lineTo(2, -2.4).stroke(line).arc(0, 0.6, 3.6, 0.15, Math.PI - 0.15).stroke(line);
  else g.poly([-4, 4.2, -4, -0.6, 0, -4.4, 4, -0.6, 4, 4.2, 1.4, 4.2, 1.4, 0.6, -1.4, 0.6, -1.4, 4.2]).fill({ color: ink });
}

export class BuildingMarkLayer implements WorldLayer {
  readonly container = new Container();
  private nodes = new Map<string, Container>();
  private all: { b: Building; sign: Sign; rank: number }[] = [];
  private shown: Record<string, DetailArea> | null = null;
  private ink = 0x2b2016;
  private on = true;
  private key = '';
  private camera: Camera;
  private scale: (y: number) => Scale;

  constructor(camera: Camera, scale: (y: number) => Scale) {
    this.camera = camera;
    this.scale = scale;
  }

  /** The places' buildings changed: which of them bear a sign is worked out again. */
  sync(areas: Record<string, DetailArea>) {
    const was = this.shown;
    this.shown = areas;
    if (was) {
      const ids = new Set([...Object.keys(was), ...Object.keys(areas)]);
      let same = true;
      for (const id of ids) if (was[id]?.content !== areas[id]?.content) same = false;
      if (same) return;
    }
    this.all = [];
    for (const a of Object.values(areas))
      for (const b of Object.values(buildingsOf(a))) {
        const sign = SIGN_OF[b.kind ?? ''];
        if (sign) this.all.push({ b, sign: sign[0], rank: sign[1] });
      }
    this.all.sort((p, q) => q.rank - p.rank);
    this.key = '';
  }

  /** Whether signs are shown at all, and the ink they are drawn in. */
  set(on: boolean, ink: number) {
    if (on === this.on && ink === this.ink) return;
    this.on = on;
    if (ink !== this.ink) {
      this.ink = ink;
      for (const n of this.nodes.values()) n.destroy({ children: true });
      this.nodes.clear();
    }
    this.key = '';
  }

  prepare(zoom: number) {
    const cam = this.camera;
    const key = `${zoom}|${cam.x.toFixed(2)},${cam.y.toFixed(2)},${cam.viewW},${cam.viewH}`;
    if (key === this.key) return;
    this.key = key;
    const used = new Set<string>();
    const pxPerM = zoom / this.scale(cam.y).my;
    const alpha = Math.min(1, Math.max(0, (pxPerM - FROM) / (FULL_FROM - FROM))) * Math.min(1, Math.max(0, (TO - pxPerM) / (TO - FULL_TO)));
    this.container.visible = this.on && alpha > 0;
    if (this.container.visible) {
      const placed: [number, number][] = [];
      for (const { b, sign } of this.all) {
        if (used.size >= MOST) break;
        const [sx, sy] = cam.worldToScreen(b.x, b.y);
        if (sx < -20 || sy < -20 || sx > cam.viewW + 20 || sy > cam.viewH + 20) continue;
        if (placed.some(([px, py]) => Math.abs(px - sx) < R * 2.1 && Math.abs(py - sy) < R * 2.1)) continue;
        placed.push([sx, sy]);
        used.add(b.id);
        let node = this.nodes.get(b.id);
        if (!node) {
          node = new Container();
          const g = new Graphics();
          g.circle(0, 0, R).fill({ color: 0xfffdf5, alpha: 0.94 }).stroke({ width: 1.2, color: this.ink, alpha: 0.85 });
          draw(g, sign, this.ink);
          node.addChild(g);
          this.container.addChild(node);
          this.nodes.set(b.id, node);
        }
        node.position.set(b.x, b.y);
        node.scale.set(1 / zoom);
        node.alpha = alpha;
      }
    }
    for (const [id, node] of this.nodes) {
      if (used.has(id)) continue;
      node.destroy({ children: true });
      this.nodes.delete(id);
    }
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
