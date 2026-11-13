import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeTile, encodeTile, knownEncoding, shuffleBytes, unshuffleBytes } from './tileCodec';

const SIDE = 256;

/** A smooth hilly tile with a coast, as heights in metres. */
function terrain(side = SIDE, seed = 1): Float32Array<ArrayBuffer> {
  const a = new Float32Array(side * side);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) a[y * side + x] = 900 * Math.sin(x / 37 + seed) * Math.cos(y / 23) + 300 * Math.sin((x + 2 * y) / 9) + 0.37 * ((x * 7919 + y * 104729) % 97) - 200;
  return a;
}

const same = (a: ArrayBuffer, b: ArrayBuffer) => {
  expect(a.byteLength).toBe(b.byteLength);
  expect(new Uint8Array(a)).toEqual(new Uint8Array(b));
};

describe('tile codec', () => {
  it('reads a record without an encoding as the bytes it holds', () => {
    const raw = terrain().buffer;
    expect(decodeTile(undefined, raw)).toBe(raw);
  });

  it('keeps every bit of 32-bit floats', () => {
    const a = terrain();
    // the awkward ones too: no water, both zeros, the extremes, infinities and NaN
    a.set([-30000, 0, -0, 3.4e38, -3.4e38, 1e-45, -1e-45, Infinity, -Infinity, NaN], 0);
    const { enc, data } = encodeTile(a);
    expect(enc).toBe('f32');
    same(decodeTile(enc, data), a.buffer);
  });

  it('keeps every bit of random floats', () => {
    const bits = new Uint32Array(SIDE * SIDE);
    let s = 12345;
    for (let i = 0; i < bits.length; i++) bits[i] = s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const a = new Float32Array(bits.buffer);
    const { enc, data } = encodeTile(a);
    same(decodeTile(enc, data), a.buffer);
  });

  it('keeps every byte of byte tiles', () => {
    const a = new Uint8Array(128 * 128 * 4);
    for (let i = 0; i < a.length; i++) a[i] = (i * 31) % 7 === 0 ? 3 : (i >> 9) & 15;
    const { enc, data } = encodeTile(a);
    expect(enc).toBe('z');
    same(decodeTile(enc, data), a.buffer);
  });

  it('rounds heights to centimetres, no further than half of one', () => {
    const a = terrain();
    const { enc, data } = encodeTile(a, 'cm');
    expect(enc).toBe('cm');
    const b = new Float32Array(decodeTile(enc, data));
    let worst = 0;
    for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
    expect(worst).toBeLessThanOrEqual(0.0051);
    // saving what was read changes nothing more
    const again = encodeTile(b, 'cm');
    same(decodeTile(again.enc, again.data), b.buffer);
  });

  it('keeps tiles exact that are not heights in centimetres', () => {
    const a = terrain();
    a[5] = NaN;
    expect(encodeTile(a, 'cm').enc).toBe('f32');
    a[5] = 2e7;
    expect(encodeTile(a, 'cm').enc).toBe('f32');
  });

  it('packs heights smaller than the project file does, and centimetres smaller still', () => {
    const a = terrain();
    const file = deflateSync(shuffleBytes(new Uint8Array(a.buffer), 4), { level: 6 }).length;
    const exact = encodeTile(a).data.byteLength;
    expect(exact).toBeLessThan(file);
    expect(encodeTile(a, 'cm').data.byteLength).toBeLessThan(exact / 2);
  });

  it('refuses an encoding it does not know', () => {
    expect(knownEncoding('f32')).toBe(true);
    expect(knownEncoding('zstd')).toBe(false);
    expect(() => decodeTile('zstd' as never, new ArrayBuffer(4))).toThrow(/newer version/);
  });

  it('undoes the project file shuffle', () => {
    const a = new Uint8Array(terrain(64).buffer);
    expect(unshuffleBytes(shuffleBytes(a, 4), 4)).toEqual(a);
  });
});
