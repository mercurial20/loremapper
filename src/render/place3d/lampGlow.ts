import { LAMP_STRIDE } from './holidayDress3d';

/*
 * The light about the lamps of the holiday dress (see holidayDress3d.ts): a soft round of a lamp's
 * colour drawn over what is behind it, so that by evening the stone by a string of lamps is lit by
 * it, and from afar a dressed wall is a line of lights. By day there is hardly any.
 */

/** How bright a lamp is as they go out in three turns (none: it burns). The same for the lamp and the light about it. */
export const LAMP_BEAT_GLSL = /* glsl */ `
float lampBeat(float beat, float time) {
  if (beat > 3.0) return 1.0;
  float t = fract(time / 3.6 + beat / 3.0);
  return 1.0 - 0.72 * smoothstep(0.62, 0.7, t) * (1.0 - smoothstep(0.92, 1.0, t));
}`;

const LAMP_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec4 iAt; // x, the ground under it, z, how high over that
layout(location = 1) in vec3 iColor;
layout(location = 2) in vec2 iLight; // how far its light is seen, metres; which of three it goes out with

uniform mat4 uVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;
uniform float uVisRange;
uniform float uWindowGlow;
uniform float uCloudTime;
// how many pixels a metre is across at a metre from the eye
uniform float uPixels;

out vec2 vAt;
out vec3 vColor;

${LAMP_BEAT_GLSL}

void main() {
  vec3 at = vec3(iAt.x, iAt.y * uReliefScale + iAt.w, iAt.z);
  vec2 d = at.xz - uEyePos.xz;
  at.y -= dot(d, d) * uInv2Reff;
  vec3 toEye = uEyePos - at;
  float far = max(length(toEye), 0.5);
  toEye /= far;
  // (never less than a pixel and a half: a small light far off is fainter, and does not flicker as the view moves)
  float r = iLight.x;
  float least = 1.5 * far / uPixels;
  float faint = min(1.0, (r * r) / (least * least));
  r = max(r, least);
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toEye) + vec3(1e-5, 0.0, 0.0));
  vec3 up = cross(toEye, side);
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  // (brought nearer the eye by its own size, so that the wall it hangs on does not cut it in two)
  vec3 p = at + (side * vAt.x + up * vAt.y) * r + toEye * min(iLight.x, far * 0.4);
  gl_Position = uVP * vec4(p, 1.0);
  float haze = exp(-2.4 * far / max(uVisRange, 500.0));
  vColor = iColor * lampBeat(iLight.y, uCloudTime) * (0.05 + 0.5 * uWindowGlow) * faint * haze;
}
`;

const LAMP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vAt;
in vec3 vColor;
out vec4 fragColor;
void main() {
  float r = length(vAt);
  if (r > 1.0) discard;
  float near = 1.0 - r;
  fragColor = vec4(vColor * (0.55 * near * near + 0.45 * near * near * near * near * near), 0.0);
}
`;

export const LAMP_SHADERS = { vs: LAMP_VS, fs: LAMP_FS };

interface Lit {
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  count: number;
}

/** The lamps in the view, by what they were built with: the place's own, and each unit beyond it. */
export class LampGlow {
  private lit = new Map<string, Lit>();
  private gl: WebGL2RenderingContext;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  get any(): boolean {
    return this.lit.size > 0;
  }

  /** The lamps of one mesh, in place of those it had; none, and it is let go. */
  set(id: string, lamps: Float32Array) {
    const gl = this.gl;
    let d = this.lit.get(id);
    if (!lamps.length) {
      if (d) this.free(d);
      this.lit.delete(id);
      return;
    }
    if (!d) {
      d = { vao: gl.createVertexArray()!, vbo: gl.createBuffer()!, count: 0 };
      this.lit.set(id, d);
      gl.bindVertexArray(d.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, d.vbo);
      const sizes = [4, 3, 2];
      let offset = 0;
      sizes.forEach((size, i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, LAMP_STRIDE * 4, offset * 4);
        gl.vertexAttribDivisor(i, 1);
        offset += size;
      });
      gl.bindVertexArray(null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, d.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, lamps, gl.STATIC_DRAW);
    d.count = lamps.length / LAMP_STRIDE;
  }

  /** Drawn over what is there, with the program in use and its uniforms set. */
  draw() {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    for (const d of this.lit.values()) {
      gl.bindVertexArray(d.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, d.count);
    }
    gl.bindVertexArray(null);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  private free(d: Lit) {
    this.gl.deleteVertexArray(d.vao);
    this.gl.deleteBuffer(d.vbo);
  }

  destroy() {
    for (const d of this.lit.values()) this.free(d);
    this.lit.clear();
  }
}
