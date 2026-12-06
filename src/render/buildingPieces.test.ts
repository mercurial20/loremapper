import { describe, expect, it } from 'vitest';
import type { Building } from '../model/buildings';
import { buildingsOfPieces, changedPieces, pieceOf, type PieceGrid } from './buildingPieces';

const grid: PieceGrid = { ox: 100, oy: 200, cells: 10 };
const house = (id: string, x: number, y: number): Building => ({ id, x, y, w: 8, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' });
/** A town of 20 by 20 houses, 3 cells apart: 36 pieces. */
const town = (): Record<string, Building> => {
  const all: Record<string, Building> = {};
  for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) all[`b${j}-${i}`] = house(`b${j}-${i}`, 101 + i * 3, 201 + j * 3);
  return all;
};

describe('the pieces a place is drawn in', () => {
  it('makes nothing again when nothing changed', () => {
    const all = town();
    expect(changedPieces(grid, all, all).size).toBe(0);
    expect(changedPieces(grid, all, { ...all }).size).toBe(0);
  });

  it('makes one piece again for a house moved within it', () => {
    const all = town();
    const next = { ...all, 'b0-0': { ...all['b0-0'], x: 102 } };
    expect([...changedPieces(grid, all, next)]).toEqual([pieceOf(grid, all['b0-0'])]);
  });

  it('makes two pieces again for a house moved from one to another', () => {
    const all = town();
    const next = { ...all, 'b0-0': { ...all['b0-0'], x: 150 } };
    const pieces = changedPieces(grid, all, next);
    expect(pieces.size).toBe(2);
    expect(pieces.has(pieceOf(grid, all['b0-0']))).toBe(true);
    expect(pieces.has(pieceOf(grid, next['b0-0']))).toBe(true);
  });

  it('makes a piece again for a house built in it and for one taken away', () => {
    const all = town();
    const more = { ...all, n: house('n', 155, 255) };
    expect([...changedPieces(grid, all, more)]).toEqual([pieceOf(grid, more.n)]);
    const { 'b3-3': gone, ...less } = all;
    expect([...changedPieces(grid, all, less)]).toEqual([pieceOf(grid, gone)]);
  });

  it('gives a house outside the frame a piece of its own', () => {
    expect(pieceOf(grid, { x: 95, y: 195 })).not.toBe(pieceOf(grid, { x: 101, y: 201 }));
    expect(pieceOf(grid, { x: 95, y: 201 })).not.toBe(pieceOf(grid, { x: 101, y: 195 }));
  });

  it('gathers the buildings of the pieces asked for, in the place’s order, and every building once over all the pieces', () => {
    const all = town();
    const every = new Set(Object.values(all).map((b) => pieceOf(grid, b)));
    expect(every.size).toBe(36);
    const lists = buildingsOfPieces(grid, all, every);
    expect([...lists.values()].reduce((n, l) => n + l.length, 0)).toBe(400);
    const one = buildingsOfPieces(grid, all, new Set([pieceOf(grid, all['b0-0'])])).get(pieceOf(grid, all['b0-0']))!;
    const order = Object.keys(all);
    expect(one.map((b) => b.id)).toEqual(order.filter((id) => pieceOf(grid, all[id]) === pieceOf(grid, all['b0-0'])));
    // (a piece no building stands in any more is given back empty: it is to be taken away)
    expect(buildingsOfPieces(grid, {}, new Set([7])).get(7)).toEqual([]);
  });
});
