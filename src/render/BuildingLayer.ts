import { Container, Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import { buildingsOf, type Building, type Scale } from '../model/buildings';
import type { DetailArea } from '../model/types';
import { plotsOf, type Plot } from '../model/plots';
import { buildingMeshes, outlineMesh, plotMeshes, type ColourMesh } from './buildingGeometry';
import type { WorldLayer } from './MapRenderer';
import type { ViewRect } from './vectorGeometry';

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aColor;
in vec3 aPattern;
out vec4 vColor;
out vec3 vPat;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vColor = aColor;
  vPat = aPattern;
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
in vec4 vColor;
// metres along the eaves and down the slope, and the roofing's pattern (0: none)
in vec3 vPat;
out vec4 fragColor;
uniform float uAlpha;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 rgb = vColor.rgb;
  if (vPat.z > 0.5) {
    // a roofing close up: courses of tile or slate, streaks of thatch, boards of shingle, tufts of turf
    vec2 p = vPat.xy;
    float k = 1.0;
    if (vPat.z < 1.5) {
      float row = floor(p.y / 0.45);
      k = (0.9 + 0.12 * smoothstep(0.0, 0.3, fract(p.y / 0.45))) * (0.95 + 0.1 * hash(vec2(floor(p.x / 0.3 + 0.5 * mod(row, 2.0)), row)));
    } else if (vPat.z < 2.5) {
      k = (0.9 + 0.16 * hash(vec2(floor(p.x / 0.22), floor(p.y / 1.7)))) * (0.96 + 0.06 * fract(p.y / 2.3));
    } else if (vPat.z < 3.5) {
      float row = floor(p.y / 0.35);
      k = (0.94 + 0.08 * smoothstep(0.0, 0.3, fract(p.y / 0.35))) * (0.93 + 0.12 * hash(vec2(floor(p.x / 0.42 + 0.5 * mod(row, 2.0)), row)));
    } else if (vPat.z < 4.5) {
      k = 0.88 + 0.2 * hash(vec2(floor(p.x / 0.24), floor(p.y / 0.6)));
    } else if (vPat.z < 5.5) {
      k = 0.84 + 0.3 * hash(floor(p / 0.7));
    } else if (vPat.z < 6.5) {
      // a kitchen garden: beds in rows across the plot, each of its own green, paths between
      float bed = floor(p.y / 2.4);
      float in_ = smoothstep(0.12, 0.3, fract(p.y / 2.4)) * (1.0 - smoothstep(0.8, 0.95, fract(p.y / 2.4)));
      rgb = mix(rgb * 0.9, mix(vec3(0.36, 0.5, 0.24), vec3(0.5, 0.56, 0.28), hash(vec2(bed, 3.0))) * (0.9 + 0.2 * hash(floor(p / 0.5))), in_);
    } else if (vPat.z < 7.5) {
      // an orchard: trees in rows, each a round crown
      vec2 c = fract(p / 5.0) - 0.5;
      float crown = 1.0 - smoothstep(0.24, 0.34, length(c + 0.08 * (hash(floor(p / 5.0)) - 0.5)));
      rgb = mix(rgb * (0.95 + 0.1 * hash(floor(p / 0.8))), vec3(0.24, 0.4, 0.2) * (0.85 + 0.3 * hash(floor(p / 5.0) + 7.0)), crown);
    } else if (vPat.z < 8.5) {
      // a pen: earth trodden bare, darker by the fence where the beasts stand
      k = 0.86 + 0.22 * hash(floor(p / 0.9));
    } else if (vPat.z < 9.5) {
      // a strip of the common fields: furrows along it, a little uneven from one to the next
      k = (0.93 + 0.1 * hash(vec2(floor(p.y / 0.9), 5.0))) * (0.96 + 0.06 * hash(floor(p / vec2(6.0, 0.9))));
    } else {
      // the green: grass worn by feet and beasts
      k = 0.9 + 0.16 * hash(floor(p / 1.3));
    }
    // (from afar, where a course is under a pixel, the pattern goes: it would only flicker)
    rgb *= mix(1.0, k, clamp(1.0 - fwidth(p.y) / 0.25, 0.0, 1.0));
  }
  float a = vColor.a * uAlpha;
  fragColor = vec4(rgb * a, a);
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
      attributes: {
        aPosition: { buffer: new Float32Array(m.pos), format: 'float32x2' },
        aColor: { buffer: new Float32Array(m.col), format: 'float32x4' },
        // (a mesh with no pattern of its own: none at every corner)
        aPattern: { buffer: m.pat?.length ? new Float32Array(m.pat) : new Float32Array((m.pos.length / 2) * 3), format: 'float32x3' },
      },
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
  private plots = new Part();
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
    this.container.addChild(this.plots.mesh, this.shadows.mesh, this.ghostShadow.mesh, this.roofs.mesh, this.ghost.mesh, this.mark.mesh);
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
    const plots: Plot[] = [];
    for (const a of Object.values(areas)) {
      all.push(...Object.values(buildingsOf(a)));
      plots.push(...Object.values(plotsOf(a)));
    }
    this.plots.set(plotMeshes(plots, this.scale));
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
    this.plots.alpha(k);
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
