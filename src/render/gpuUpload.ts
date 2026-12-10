import type { BufferImageSource, Renderer } from 'pixi.js';
import type { RasterArray } from '../terrain/TileGrid';

/**
 * Textures sent to the GPU the moment they are filled, from buffers every layer shares, so the
 * page keeps no copy of what the GPU holds: a 4096 map's terrain had some 300 to 570 MB of such
 * copies. A texture is filled whole each time (see RasterTileLayer.fill), so nothing is lost.
 *
 * What a lost WebGL context takes with it (every texture) cannot then be put back from the
 * copies: the layers are told, and fill their tiles again from the land's data.
 */
export class GpuUpload {
  private readonly lost = new Set<() => void>();
  private readonly spare = new Map<string, RasterArray>();
  private readonly renderer: Renderer;

  constructor(renderer: Renderer) {
    this.renderer = renderer;
    // (told only when a context comes back after it was lost: the first came before)
    renderer.runners.contextChange.add(this as never);
  }

  contextChange() {
    for (const f of this.lost) f();
  }

  /** `f` is told when the GPU's textures were lost; the returned function stops it. */
  onLost(f: () => void): () => void {
    this.lost.add(f);
    return () => this.lost.delete(f);
  }

  /**
   * Fill textures and send them: `fill` writes the buffers given, one a texture, which are the
   * textures' only while it runs.
   */
  put(srcs: BufferImageSource[], fill: (outs: RasterArray[]) => void) {
    const outs = srcs.map((s, i) => this.buffer(s, i));
    srcs.forEach((s, i) => (s.resource = outs[i]));
    fill(outs);
    for (const s of srcs) {
      // (a texture already on the GPU is sent at `update`; a new one when it is first bound)
      s.update();
      this.renderer.texture.initSource(s);
      // (bound again without one, after a lost context, the texture is made empty until filled)
      dropCopy(s);
    }
  }

  /** A buffer of a texture's size and kind, the `slot`th of those filled together. */
  private buffer(s: BufferImageSource, slot: number): RasterArray {
    const channels = s.format.startsWith('rgba') ? 4 : 1;
    const float = s.format.endsWith('float');
    const n = s.pixelWidth * s.pixelHeight * channels;
    const key = `${float ? 'f' : 'u'}${n}:${slot}`;
    let b = this.spare.get(key);
    if (!b) this.spare.set(key, (b = float ? new Float32Array(n) : new Uint8Array(n)));
    return b;
  }
}

/** A texture's data let go of on the page (see GpuUpload.put). */
export function dropCopy(s: BufferImageSource) {
  (s as { resource: unknown }).resource = null;
}

/** An empty stand-in a texture is made with, until it is filled (see GpuUpload.put). */
export function emptyOf(format: string): RasterArray {
  return format.endsWith('float') ? EMPTY_F : EMPTY_U;
}
const EMPTY_F = new Float32Array(0);
const EMPTY_U = new Uint8Array(0);
