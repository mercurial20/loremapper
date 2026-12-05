import { Container, Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import { buildingsOf, type Building, type Scale } from '../model/buildings';
import type { DetailArea } from '../model/types';
import { buildingMeshes, outlineMesh, type ColourMesh } from './buildingGeometry';
import type { WorldLayer } from './MapRenderer';
import type { ViewRect } from './vectorGeometry';

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aColor;
out vec4 vColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vColor = aColor;
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;
uniform float uAlpha;

void main() {
  float a = vColor.a * uAlpha;
  fragColor = vec4(vColor.rgb * a, a);
}
`;

let program: GlProgram | null = null;

/** A building is drawn once a metre is this wide on the screen, px, and in full from twice that: from farther off a house is under a few pixels. */
const SHOWN_FROM_PX_PER_M = 0.18;

/** One of the layer's meshes: triangles with a colour to a corner, made again whole when what it shows changes. */
class Part {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly uniforms = new UniformGroup({ uAlpha: { value: 1, type: 'f32' } });

  constructor() {
    program ??= GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'buildings' });
    this.mesh = new Mesh({ geometry: Part.geometry({ pos: [], col: [], idx: [] }), shader: new Shader({ glProgram: program, resources: { part: this.uniforms } }) });
    this.mesh.visible = false;
  }

  private static geometry(m: ColourMesh): Geometry {
    return new Geometry({
      attributes: { aPosition: { buffer: new Float32Array(m.pos), format: 'float32x2' }, aColor: { buffer: new Float32Array(m.col), format: 'float32x4' } },
      indexBuffer: new Uint32Array(m.idx),
    });
  }

  set(m: ColourMesh | null) {
    const old = this.mesh.geometry;
    this.mesh.geometry = Part.geometry(m ?? { pos: [], col: [], idx: [] });
    old.destroy();
    this.mesh.visible = !!m && m.idx.length > 0;
  }

  alpha(a: number) {
    this.uniforms.uniforms.uAlpha = a;
  }
}

/**
 * The buildings of the map's places, drawn from above: every roof with its slopes lit and shaded
 * and its shadow on the ground, all the shadows under all the roofs. Over them, the mark of the
 * building picked and the ghost of one about to be placed. Buildings are things of a close view:
 * from afar the layer fades out.
 */
export class BuildingLayer implements WorldLayer {
  readonly container = new Container();
  private shadows = new Part();
  private roofs = new Part();
  private ghost = new Part();
  private ghostShadow = new Part();
  private mark = new Part();
  private shown: Record<string, DetailArea> | null = null;
  private picked: Building | null = null;
  private draft: { b: Building; ok: boolean } | null = null;
  private markZoom = 0;
  private scale: (y: number) => Scale;
  private redraw: () => void;

  constructor(scale: (y: number) => Scale, redraw: () => void) {
    this.scale = scale;
    this.redraw = redraw;
    this.container.addChild(this.shadows.mesh, this.ghostShadow.mesh, this.roofs.mesh, this.ghost.mesh, this.mark.mesh);
  }

  /** The places' buildings changed: drawn again (nothing to do while no place's content is another). */
  sync(areas: Record<string, DetailArea>) {
    const was = this.shown;
    this.shown = areas;
    if (was) {
      const ids = new Set([...Object.keys(was), ...Object.keys(areas)]);
      let same = true;
      for (const id of ids) if (was[id]?.content !== areas[id]?.content) same = false;
      if (same) return;
    }
    const all: Building[] = [];
    for (const a of Object.values(areas)) all.push(...Object.values(buildingsOf(a)));
    const { roofs, shadows } = buildingMeshes(all, (b) => this.scale(b.y));
    this.roofs.set(roofs);
    this.shadows.set(shadows);
    this.redraw();
  }

  /** The building picked, marked with a line about it (null: none). */
  setPicked(b: Building | null) {
    this.picked = b;
    this.markZoom = 0;
    this.redraw();
  }

  /** The ghost of a building about to be placed (null: none); `ok`: whether it may stand there. */
  setDraft(b: Building | null, ok = true) {
    this.draft = b ? { b, ok } : null;
    if (!b) {
      this.ghost.set(null);
      this.ghostShadow.set(null);
    } else {
      const { roofs, shadows } = buildingMeshes([b], (x) => this.scale(x.y));
      this.ghost.set(roofs);
      this.ghostShadow.set(shadows);
    }
    this.markZoom = 0;
    this.redraw();
  }

  prepare(zoom: number, _zoomChanged: boolean, view: ViewRect) {
    // (how wide a metre is on the screen, at the middle of the view)
    const s = this.scale((view.y0 + view.y1) / 2);
    const pxPerM = zoom / s.my;
    const k = Math.min(1, Math.max(0, (pxPerM - SHOWN_FROM_PX_PER_M) / SHOWN_FROM_PX_PER_M));
    this.container.visible = k > 0;
    this.roofs.alpha(k);
    this.shadows.alpha(k);
    this.ghost.alpha(0.75 * k);
    this.ghostShadow.alpha(0.6 * k);
    this.mark.alpha(1);
    // (the mark is a line of two pixels whatever the zoom: made again when the zoom changes)
    if (zoom !== this.markZoom) {
      this.markZoom = zoom;
      const width = 2 / zoom;
      const line: ColourMesh = { pos: [], col: [], idx: [] };
      const add = (m: ColourMesh) => {
        const base = line.pos.length / 2;
        line.pos.push(...m.pos);
        line.col.push(...m.col);
        for (const i of m.idx) line.idx.push(base + i);
      };
      if (this.picked) add(outlineMesh(this.picked, this.scale(this.picked.y), width, 0.8, [1, 0.86, 0.35, 1]));
      if (this.draft) add(outlineMesh(this.draft.b, this.scale(this.draft.b.y), width, 0.5, this.draft.ok ? [1, 1, 1, 0.9] : [0.95, 0.3, 0.25, 1]));
      this.mark.set(line.idx.length ? line : null);
    }
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
