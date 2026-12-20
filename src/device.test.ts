import { describe, expect, it } from 'vitest';
import { compactOf, NARROW_BELOW, sizeOf, wantsHomeScreen, WIDE_FROM } from './device';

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

  it('takes a phone held on its side for a phone, and a low window of a computer for what its width says', () => {
    expect(sizeOf(812, 375, true)).toBe('narrow');
    expect(sizeOf(932, 430, true)).toBe('narrow');
    // (an open folding phone and a tablet are high enough either way)
    expect(sizeOf(720, 800, true)).toBe('medium');
    expect(sizeOf(1024, 768, true)).toBe('wide');
    expect(sizeOf(1400, 500, false)).toBe('wide');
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

  it('advises the Home Screen on an iPhone or iPad whose page was not opened from it', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
    expect(wantsHomeScreen({ userAgent: iphone }, false)).toBe(true);
    // (an iPad says it is a Mac, and has a touch screen)
    expect(wantsHomeScreen({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 5 }, false)).toBe(true);
    expect(wantsHomeScreen({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 0 }, false)).toBe(false);
    // (opened from the Home Screen: nothing to advise)
    expect(wantsHomeScreen({ userAgent: iphone, standalone: true }, false)).toBe(false);
    expect(wantsHomeScreen({ userAgent: iphone }, true)).toBe(false);
    expect(wantsHomeScreen({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36' }, false)).toBe(false);
  });
});
