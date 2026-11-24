import { describe, expect, it } from 'vitest';
import { bendAt, bendOf, candidates, earth, earthAt, known, placeAt, type Place } from './earth';

/*
 * The library of the whole Earth (public/relief/earth.bin), as the generator reads it: the Earth's
 * own heights at their places; the pieces a map may take, and which of them hold a place people
 * know at sight.
 */

// (the library as the tests' setup has it at hand: see vitest.setup.ts)
const e = earth()!;

describe('the library of the Earth', () => {
  it('holds the Earth as it lies', () => {
    // (the Alps, the Tibetan plateau, the plain of the Amazon; the Atlantic's deep, the North Sea's shelf)
    expect(earthAt(e, 46.5, 10)).toBeGreaterThan(1500);
    expect(earthAt(e, 33, 88)).toBeGreaterThan(4500);
    const amazon = earthAt(e, -3.5, -62);
    expect(amazon).toBeGreaterThan(0);
    expect(amazon).toBeLessThan(150);
    expect(earthAt(e, 30, -45)).toBeLessThan(-2500);
    const shelf = earthAt(e, 56, 3);
    expect(shelf).toBeLessThan(0);
    expect(shelf).toBeGreaterThan(-200);
    // (ground no land is taken from: the ice of Greenland, the Caspian's hollow)
    expect(earthAt(e, 70, -40)).toBe(0);
    expect(earthAt(e, 42, 51)).toBe(0);
  }, 60000);

  it('knows a place people know at sight, and lets the rest be', () => {
    expect(known(37.6, 14.1, 0.7, 375)).toBe(true); // Sicily
    expect(known(36.4, 13.0, 2.1, 375)).toBe(true); // a piece that holds most of Sicily
    expect(known(23, 10, 0.7, 375)).toBe(false); // the Sahara's middle
    expect(known(-15, 12.5, 0.7, 375)).toBe(false); // the coast of Angola
  }, 60000);

  it('finds the pieces a map may take: land, none of it on ground not to be used', () => {
    const c = candidates(e, 375, 1);
    expect(c.n).toBeGreaterThan(100000);
    let shores = 0;
    let knownShores = 0;
    for (let k = 0; k < c.n; k++) {
      expect(c.share[k]).toBeGreaterThanOrEqual(0.06);
      expect(c.fold[k]).toBeLessThan(4);
      if (c.share[k] < 0.97) {
        shores++;
        knownShores += c.known[k];
      }
    }
    // (about a third of the pieces with a shore hold a known place)
    expect(knownShores / shores).toBeGreaterThan(0.2);
    expect(knownShores / shores).toBeLessThan(0.5);
    // (the same pieces when asked for again)
    expect(candidates(e, 375, 1)).toBe(c);
  }, 60000);

  it('bends a piece alike however far it is read, and mildly', () => {
    const near = bendOf(77, 190);
    const far = bendOf(77, 420);
    const a = new Float64Array(2);
    const b = new Float64Array(2);
    let sum = 0;
    let count = 0;
    for (let y = -180; y <= 180; y += 30)
      for (let x = -180; x <= 180; x += 30) {
        bendAt(near, x, y, a);
        bendAt(far, x, y, b);
        expect(a[0]).toBeCloseTo(b[0], 4);
        expect(a[1]).toBeCloseTo(b[1], 4);
        sum += a[0] * a[0] + a[1] * a[1];
        count += 2;
      }
    // (shifts of some km: a few times less than they change over)
    const size = Math.sqrt(sum / count);
    expect(size).toBeGreaterThan(2);
    expect(size).toBeLessThan(20);
  }, 60000);

  it('lays a piece out on the ground at true distances, turned and mirrored', () => {
    const p: Place = { lat: 48, lon: 20, theta: 0, turn: 0, mirror: false, bend: 0 };
    const at = new Float64Array(2);
    placeAt(e, p, null, 0, -111.195, at); // (up the map: north)
    expect(at[0]).toBeCloseTo(49, 2);
    expect(at[1]).toBeCloseTo(20, 2);
    placeAt(e, p, null, 100, 0, at); // (to the right: east)
    expect(at[1]).toBeGreaterThan(20);
    expect(at[0]).toBeCloseTo(48, 1);
    placeAt(e, { ...p, mirror: true }, null, 100, 0, at);
    expect(at[1]).toBeLessThan(20);
    placeAt(e, { ...p, turn: 1 }, null, 100, 0, at); // (a quarter turn: what lay to the right lies below)
    expect(at[0]).toBeLessThan(48);
    expect(at[1]).toBeCloseTo(20, 1);
  }, 60000);
});
