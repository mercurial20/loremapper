import { Container } from 'pixi.js';
import type { Scale } from '../model/buildings';
import { roundOf } from '../model/territory';
import type { VillagePlan } from '../model/village';
import { Part } from './BuildingLayer';
import { massMeshes, type ColourMesh } from './buildingGeometry';
import type { WorldLayer } from './MapRenderer';

/*
 * A settlement's plan shown before it is built (see editor/village.ts, previewSettlement): its
 * streets as pale lines, its buildings as their mass, its wall in stone, its squares, on a veil
 * of paper over the land, so that it reads as a drawing laid on the map and not as the thing
 * itself. The user looks, asks for another, or has it built.
 */
export class PlanPreviewLayer implements WorldLayer {
  readonly container = new Container();
  private veil = new Part();
  private streets = new Part();
  private mass = new Part();
  private redraw: () => void;

  constructor(redraw: () => void) {
    this.redraw = redraw;
    this.container.addChild(this.veil.mesh, this.streets.mesh, this.mass.mesh);
    this.veil.alpha(0.62);
    this.streets.alpha(0.95);
    this.mass.alpha(0.95);
    this.container.visible = false;
  }

  /** The plan to show (null: none), and the scale where it lies. */
  set(plan: VillagePlan | null, s: Scale | null) {
    this.container.visible = !!plan;
    if (!plan || !s) {
      this.veil.set(null);
      this.streets.set(null);
      this.mass.set(null);
      this.redraw();
      return;
    }
    const quad = (mesh: ColourMesh, pts: [number, number][], rgba: [number, number, number, number]) => {
      const base = mesh.pos.length / 2;
      for (const [x, y] of pts) {
        mesh.pos.push(x, y);
        mesh.col.push(...rgba);
      }
      for (let i = 1; i + 1 < pts.length; i++) mesh.idx.push(base, base + i, base + i + 1);
    };
    // ---- the veil: paper under all the plan, a round a little wider than it
    // (about what is built, not about its round of ground: a settlement whose fields were drawn has that round about them)
    let reach = 60;
    const { x: cx, y: cy } = plan.buildings.length ? roundOf(plan.buildings.map((b): [number, number] => [b.x, b.y]), s) : plan.fields;
    for (const b of plan.buildings) reach = Math.max(reach, Math.hypot((b.x - cx) * s.mx, (b.y - cy) * s.my));
    for (const st of plan.streets) for (const p of st.points) reach = Math.max(reach, Math.min(reach * 1.5, Math.hypot((p[0] - cx) * s.mx, (p[1] - cy) * s.my)));
    const veil: ColourMesh = { pos: [], col: [], idx: [] };
    quad(veil, Array.from({ length: 48 }, (_, k): [number, number] => [cx + (Math.cos((k / 48) * 2 * Math.PI) * (reach + 40)) / s.mx, cy + (Math.sin((k / 48) * 2 * Math.PI) * (reach + 40)) / s.my]), [0.93, 0.89, 0.78, 1]);
    this.veil.set(veil);
    // ---- the streets: each a line of its own breadth and a little more, to be seen from the view the plan is shown at
    const streets: ColourMesh = { pos: [], col: [], idx: [] };
    for (const st of plan.streets) {
      const half = Math.max(st.widthM, st.main ? 7 : 4) / 2;
      for (let i = 1; i < st.points.length; i++) {
        const [ax, ay] = st.points[i - 1];
        const [bx, by] = st.points[i];
        const dx = (bx - ax) * s.mx;
        const dy = (by - ay) * s.my;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * half;
        const ny = (dx / len) * half;
        quad(streets, [[ax + nx / s.mx, ay + ny / s.my], [bx + nx / s.mx, by + ny / s.my], [bx - nx / s.mx, by - ny / s.my], [ax - nx / s.mx, ay - ny / s.my]], st.main ? [0.55, 0.47, 0.36, 1] : [0.66, 0.59, 0.47, 1]);
      }
    }
    // (the squares: open ground of the town's own)
    for (const p of plan.plots) {
      if (p.use !== 'square' && p.use !== 'green') continue;
      const c = Math.cos(p.rot);
      const n = Math.sin(p.rot);
      quad(streets, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]): [number, number] => [p.x + ((u * p.w) / 2 * c - (v * p.d) / 2 * n) / s.mx, p.y + ((u * p.w) / 2 * n + (v * p.d) / 2 * c) / s.my]), p.use === 'square' ? [0.72, 0.68, 0.6, 1] : [0.62, 0.7, 0.45, 1]);
    }
    this.streets.set(streets);
    this.mass.set(massMeshes(plan.buildings, () => s));
    this.redraw();
  }

  prepare() {}

  destroy() {
    this.container.destroy({ children: true });
  }
}
