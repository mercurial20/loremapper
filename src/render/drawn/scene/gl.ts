/*
 * The few words the drawn map's picture says to the graphics card: programs, buffers and
 * textures, made in one way everywhere. Colours are premultiplied by their alpha throughout.
 */

export type GL = WebGL2RenderingContext;

export interface Program {
  use(): void;
  at(name: string): WebGLUniformLocation | null;
  readonly handle: WebGLProgram;
}

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
`;

export function program(gl: GL, vertex: string, fragment: string): Program {
  const made = gl.createProgram()!;
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, HEAD + text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
    gl.attachShader(made, s);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`program: ${gl.getProgramInfoLog(made)}`);
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    handle: made,
    use: () => gl.useProgram(made),
    at: (name) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(made, name));
      return places.get(name)!;
    },
  };
}

/** Floats told to a program row by row: each attribute's place and how many floats it takes. `each`: one row to a drawn copy, else to a corner. */
export function rows(gl: GL, p: Program, attributes: [name: string, size: number][], each: boolean): { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; stride: number } {
  const vao = gl.createVertexArray()!;
  const buffer = gl.createBuffer()!;
  const stride = attributes.reduce((n, [, s]) => n + s, 0);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let off = 0;
  for (const [name, size] of attributes) {
    const at = gl.getAttribLocation(p.handle, name);
    if (at >= 0) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, off * 4);
      if (each) gl.vertexAttribDivisor(at, 1);
    }
    off += size;
  }
  gl.bindVertexArray(null);
  return { vao, buffer, stride };
}

export function wrap(gl: GL, target: number, repeat: boolean, small: number, large: number) {
  const w = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, w);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, w);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, small);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, large);
}

/** Binds a texture to a unit and tells a program of it. */
export function hold(gl: GL, p: Program, name: string, unit: number, target: number, texture: WebGLTexture | null) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(target, texture);
  gl.uniform1i(p.at(name), unit);
}

/** A window of the map to be drawn. */
export interface View {
  /** Its north-west corner, metres. */
  x0: number;
  y0: number;
  /** Metres to a pixel of the picture. */
  mpp: number;
  /** The picture's sides, pixels. */
  w: number;
  h: number;
  /** Pixels of the picture to a css pixel: pens and drawings are as large on the screen at any scale, and are told in css pixels. */
  u: number;
  /** How far east of where it is told the view truly is, metres: a planet's sheet is laid round and round it, and its paper's grain runs on over the seam. */
  east?: number;
}

/** Metres to a css pixel. */
export const cssMpp = (v: View) => v.mpp * v.u;

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The remainder, never below nought: what is told to the card is kept small, for its floats are short. */
export const wrapped = (v: number, by: number) => v - Math.floor(v / by) * by;
