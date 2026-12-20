import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fingers, type FingerTarget } from './fingers';

/** A pointer's event, as much of one as the module reads. */
const ev = (pointerId: number, x: number, y: number, pointerType = 'touch') => ({ pointerId, clientX: x, clientY: y, pointerType }) as PointerEvent;

function rig(drags = true) {
  const said: string[] = [];
  const to: FingerTarget = {
    drags: () => drags,
    press: (e) => said.push(`press ${e.clientX},${e.clientY}`),
    move: (e) => said.push(`move ${e.clientX},${e.clientY}`),
    release: () => said.push('release'),
    giveUp: () => said.push('give up'),
    pan: (dx, dy) => said.push(`pan ${dx},${dy}`),
    zoom: (k, sx, sy) => said.push(`zoom ${k.toFixed(2)} at ${sx},${sy}`),
  };
  const canvas = { getBoundingClientRect: () => ({ left: 10, top: 20 }) } as HTMLElement;
  return { said, f: fingers(canvas, to) };
}

describe('fingers on the map', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('leaves a mouse and a pen to the caller', () => {
    const { said, f } = rig();
    expect(f.pointerDown(ev(1, 0, 0, 'mouse'))).toBe(false);
    expect(f.pointerMove(ev(1, 5, 5, 'mouse'))).toBe(false);
    expect(f.pointerUp(ev(1, 5, 5, 'mouse'))).toBe(false);
    expect(said).toEqual([]);
  });

  it('gives a tap to the tool as a press and a release', () => {
    const { said, f } = rig();
    expect(f.pointerDown(ev(1, 100, 100))).toBe(true);
    expect(said).toEqual([]);
    f.pointerUp(ev(1, 100, 100));
    expect(said).toEqual(['press 100,100', 'release']);
  });

  it('gives a finger that rests to the tool after a moment, and one that moves at once', () => {
    const a = rig();
    a.f.pointerDown(ev(1, 100, 100));
    vi.advanceTimersByTime(200);
    expect(a.said).toEqual(['press 100,100']);

    const b = rig();
    b.f.pointerDown(ev(1, 100, 100));
    b.f.pointerMove(ev(1, 103, 100));
    expect(b.said).toEqual([]);
    b.f.pointerMove(ev(1, 120, 100));
    expect(b.said).toEqual(['press 100,100', 'move 120,100']);
    b.f.pointerUp(ev(1, 120, 100));
    expect(b.said.at(-1)).toBe('release');
  });

  it('never tells the tool of the first of two fingers, and moves and scales the map by the two', () => {
    const { said, f } = rig();
    f.pointerDown(ev(1, 100, 100));
    f.pointerDown(ev(2, 200, 100));
    vi.advanceTimersByTime(500);
    expect(said).toEqual([]);
    // (the second finger goes away from the first: the map is nearer, about the point between them)
    f.pointerMove(ev(2, 300, 100));
    expect(said).toEqual(['pan 50,0', 'zoom 2.00 at 190,80']);
    // (one finger lifted: the other goes on moving the map, and paints nothing)
    f.pointerUp(ev(2, 300, 100));
    f.pointerMove(ev(1, 110, 130));
    expect(said.at(-1)).toBe('pan 10,30');
    f.pointerUp(ev(1, 110, 130));
    expect(said.filter((w) => w.startsWith('press') || w === 'release')).toEqual([]);
  });

  it('gives up what the tool had begun when a second finger lands', () => {
    const { said, f } = rig();
    f.pointerDown(ev(1, 100, 100));
    f.pointerMove(ev(1, 150, 100));
    f.pointerDown(ev(2, 250, 100));
    expect(said).toEqual(['press 100,100', 'move 150,100', 'give up']);
    f.pointerUp(ev(1, 150, 100));
    f.pointerUp(ev(2, 250, 100));
    expect(said).not.toContain('release');
  });

  it('moves the map by a drag that is not the tool\'s, and still gives the tool a tap', () => {
    const { said, f } = rig(false);
    f.pointerDown(ev(1, 100, 100));
    vi.advanceTimersByTime(500);
    expect(said).toEqual([]);
    f.pointerMove(ev(1, 110, 100));
    f.pointerMove(ev(1, 130, 105));
    f.pointerUp(ev(1, 130, 105));
    expect(said).toEqual(['pan 10,0', 'pan 20,5']);
    // (a tap, even a slow one)
    f.pointerDown(ev(1, 50, 50));
    vi.advanceTimersByTime(500);
    f.pointerUp(ev(1, 51, 50));
    expect(said.slice(2)).toEqual(['press 50,50', 'release']);
  });

  it('lets a finger only move the map once a pen has drawn', () => {
    const { said, f } = rig();
    expect(f.pointerDown(ev(9, 0, 0, 'pen'))).toBe(false);
    f.pointerDown(ev(1, 100, 100));
    vi.advanceTimersByTime(500);
    f.pointerMove(ev(1, 130, 90));
    f.pointerUp(ev(1, 130, 90));
    expect(said).toEqual(['pan 30,-10']);
  });
});
