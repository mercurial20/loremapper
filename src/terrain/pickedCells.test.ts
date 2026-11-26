import { describe, expect, it } from 'vitest';
import type { Geography } from './geography';
import { pickedCells } from './pickedCells';

/** A geography of rows of text: a digit a land's cell, a dot the sea (one water, id 0). */
function geography(rows: string[]): Geography {
  const W = rows[0].length;
  const H = rows.length;
  const labels = new Int32Array(W * H);
  rows.forEach((row, j) => [...row].forEach((c, i) => (labels[j * W + i] = c === '.' ? -1 : Number(c))));
  return { W, H, labels, land: [], water: [], outlines: [], landKm2: 0, mapKm2: 0 };
}
const shown = (own: Uint8Array, W: number) => Array.from({ length: own.length / W }, (_, j) => [...own.subarray(j * W, (j + 1) * W)].map((v) => (v ? '#' : '.')).join(''));

describe('the cells of a picked land', () => {
  it('are its own and the water two cells about it', () => {
    const g = geography(['.......', '.......', '.......', '...0...', '.......', '.......', '.......']);
    expect(shown(pickedCells(g, true, [0], false), 7)).toEqual(['.......', '.#####.', '.#####.', '.#####.', '.#####.', '.#####.', '.......']);
  });

  it('take none of the water that lies nearer a neighbouring land, nor that land', () => {
    const g = geography(['........', '.0..1...', '........']);
    // (the strait's two cells: each goes with the island beside it)
    expect(shown(pickedCells(g, true, [0], false), 8)).toEqual(['###.....', '###.....', '###.....']);
    expect(shown(pickedCells(g, true, [1], false), 8)).toEqual(['...####.', '...####.', '...####.']);
    // (the two drawn as one: the strait between them is theirs too)
    expect(shown(pickedCells(g, true, [0, 1], false), 8)).toEqual(['#######.', '#######.', '#######.']);
  });

  it('go round the map where it wraps', () => {
    const g = geography(['0......', '.......']);
    expect(shown(pickedCells(g, true, [0], true), 7)).toEqual(['###..##', '###..##']);
    expect(shown(pickedCells(g, true, [0], false), 7)).toEqual(['###....', '###....']);
  });

  it('of a water: its cells and the land about them', () => {
    const g = geography(['00000', '00.00', '00000']);
    expect(shown(pickedCells(g, false, [0], false), 5)).toEqual(['#####', '#####', '#####']);
  });
});
