import { describe, expect, it } from 'vitest';
import { PLACE_FORMAT } from '../model/buildings';
import { history } from '../model/history';
import type { DetailArea } from '../model/types';
import { useDoc } from './docStore';

describe('a step of the document', () => {
  it('weighs what it made anew in the places, so the history keeps no more city builds than it may hold', () => {
    // (a city of 5000 buildings built again and again: each step holds some 4 MB of its own)
    const buildings = Object.fromEntries(Array.from({ length: 5000 }, (_, k) => [`b${k}`, {}]));
    const place: DetailArea = { id: 'a', name: 'a', kind: 'relief', x: 0, y: 0, w: 1, h: 1, cells: 256, createdAt: 0 };
    history.clear();
    for (let k = 0; k < 120; k++) useDoc.getState().commit('build', (doc) => ({ areas: { ...doc.areas, a: { ...place, content: { format: PLACE_FORMAT, data: { buildings } } } } }));
    expect(history.depth).toBeLessThan(110);
    expect(history.depth).toBeGreaterThan(80);
    // (small steps weigh little: as many as the history keeps)
    history.clear();
    for (let k = 0; k < 120; k++) useDoc.getState().commit('name', (doc) => ({ labels: { ...doc.labels } }));
    expect(history.depth).toBe(120);
  });
});
