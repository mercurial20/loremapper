import { RegionNear, type RegionMask } from '../../../model/drawn/regionMask';
import type { Region } from '../../../model/drawn/regions';
import type { Box, DrawnDoc } from '../../../model/drawn/types';
import { hold, wrap, wrapped, type GL, type Program, type View } from './gl';

/*
 * The picked region on the card: its points as coarsely as it was found, and finer about the view.
 * The ground's painter lights its shore by them (see ground.glsl.ts), on the very line it draws
 * the shore by, at any scale. The finer ones are told once the view has come to rest: until then
 * those it had serve, and past them the coarse ones.
 */

/** How long the view is to rest before the region is told anew for it, milliseconds. */
const REST_MS = 110;

export class PickedShore {
  private gl: GL;
  private changed: () => void;
  private region: Region | null = null;
  private doc: DrawnDoc | null = null;
  private near: RegionNear | null = null;
  private fine: RegionMask | null = null;
  private far: WebGLTexture;
  private close: WebGLTexture;
  private timer = 0;

  constructor(gl: GL, changed: () => void) {
    this.gl = gl;
    this.changed = changed;
    const [far, close] = [gl.createTexture()!, gl.createTexture()!];
    for (const t of [far, close]) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 1, 1, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array(2));
      wrap(gl, gl.TEXTURE_2D, false, gl.LINEAR, gl.LINEAR);
    }
    this.far = far;
    this.close = close;
  }

  private give(t: WebGLTexture, m: RegionMask) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, m.g.nx, m.g.ny, 0, gl.RG, gl.UNSIGNED_BYTE, m.told);
  }

  /** What is picked on the map as it is now, and the view it is seen in. */
  look(region: Region | null, doc: DrawnDoc, view: Box, css: number) {
    const fresh = region !== this.region;
    if (fresh || (region && doc.ground !== this.doc?.ground)) {
      this.near = region && new RegionNear(doc, region);
      if (fresh) this.fine = null;
      if (fresh && region) this.give(this.far, region.own);
    } else if (!region || this.near!.serves(view, css)) return;
    this.region = region;
    this.doc = doc;
    clearTimeout(this.timer);
    if (!region) return;
    if (fresh) this.tell(view, css);
    else
      this.timer = window.setTimeout(() => {
        this.tell(view, css);
        this.changed();
      }, REST_MS);
  }

  private tell(view: Box, css: number) {
    if (!this.near || this.gl.isContextLost()) return;
    const m = this.near.tell(view, css);
    if (m && m !== this.fine) this.give(this.close, m);
    this.fine = m;
  }

  /** Tells the ground's painter of it; `shown` false: nothing is picked in this picture. */
  light(p: Program, v: View, doc: DrawnDoc, shown: boolean) {
    const { gl, region } = this;
    hold(gl, p, 'uPickedFar', 1, gl.TEXTURE_2D, this.far);
    hold(gl, p, 'uPickedNear', 2, gl.TEXTURE_2D, this.close);
    gl.uniform1f(p.at('uPicked'), shown && region ? (region.water ? -1 : 1) : 0);
    if (!region) return;
    for (const [name, m] of [['Far', region.own], ['Near', this.fine]] as const) {
      const on = p.at(`uPicked${name}At`);
      if (!m) {
        gl.uniform4f(on, 2, 2, 0, 0);
        continue;
      }
      // (from the lattice's corner, its sides as the measure: the texture's own places are the middles of its points)
      const { g } = m;
      const [w, h] = [g.nx * g.step, g.ny * g.step];
      const across = v.x0 - g.x0 + g.step / 2;
      gl.uniform4f(on, (doc.kind === 'planet' ? wrapped(across, doc.w) : across) / w, (v.y0 - g.y0 + g.step / 2) / h, v.mpp / w, v.mpp / h);
      gl.uniform1f(p.at(`uPicked${name}Turn`), doc.kind === 'planet' ? doc.w / w : 0);
    }
  }

  destroy() {
    clearTimeout(this.timer);
  }
}
