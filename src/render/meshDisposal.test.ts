import { DOMAdapter, type Adapter } from 'pixi.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { Part } from './BuildingLayer';

// (a shader program asks a canvas once how precise its numbers are: there is no canvas here)
beforeAll(() => {
  const gl = { isContextLost: () => false, getShaderPrecisionFormat: () => ({ precision: 23 }) };
  DOMAdapter.set({ createCanvas: () => ({ getContext: () => gl }) } as unknown as Adapter);
});

const square = { pos: [0, 0, 1, 0, 1, 1, 0, 1], col: new Array(16).fill(1), idx: [0, 1, 2, 0, 2, 3] };

describe('a mesh made again lets go of what it had', () => {
  it('destroys the buffers of the geometry it replaces, at once', () => {
    const part = new Part();
    part.set(square);
    const old = part.mesh.geometry;
    const buffers = [...old.buffers];
    expect(buffers.length).toBeGreaterThan(0);
    part.set(square);
    expect(part.mesh.geometry).not.toBe(old);
    for (const b of buffers) expect(b.destroyed).toBe(true);
  });

  it('destroys its buffers with the mesh', () => {
    const part = new Part();
    part.set(square);
    const buffers = [...part.mesh.geometry.buffers];
    part.mesh.destroy();
    for (const b of buffers) expect(b.destroyed).toBe(true);
  });
});
