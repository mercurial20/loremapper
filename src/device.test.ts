import { describe, expect, it } from 'vitest';
import { compactOf, NARROW_BELOW, sizeOf, WIDE_FROM } from './device';

describe('the device', () => {
  it('tells a window by its width: a phone, an open folding phone or an upright tablet, a tablet on its side', () => {
    expect(sizeOf(375)).toBe('narrow');
    expect(sizeOf(430)).toBe('narrow');
    expect(sizeOf(NARROW_BELOW)).toBe('medium');
    expect(sizeOf(700)).toBe('medium');
    expect(sizeOf(820)).toBe('medium');
    expect(sizeOf(WIDE_FROM)).toBe('wide');
    expect(sizeOf(1180)).toBe('wide');
  });

  it('lays a window out compactly on a phone, and under a finger wherever the panels do not fit beside the map', () => {
    expect(compactOf(true, 'narrow')).toBe(true);
    expect(compactOf(true, 'medium')).toBe(true);
    expect(compactOf(true, 'wide')).toBe(false);
    // (a computer's window keeps its panels beside the map till it is as narrow as a phone's)
    expect(compactOf(false, 'medium')).toBe(false);
    expect(compactOf(false, 'wide')).toBe(false);
    expect(compactOf(false, 'narrow')).toBe(true);
  });
});
