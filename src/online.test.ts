import { describe, expect, it, vi } from 'vitest';
import { OFFICIAL_SITE } from './analytics';
import { BEAT_MS, createPresence, presenceAllowed } from './online';

const url = 'https://online.example.workers.dev/';
const site = { hostname: OFFICIAL_SITE.hostname, pathname: OFFICIAL_SITE.path };
const built = { prod: true, dev: false, url };

describe('where the page says it is here', () => {
  it('says so only from the official build at its address, with a counter', () => {
    expect(presenceAllowed(built, site, {})).toBe(true);
    expect(presenceAllowed({ ...built, url: undefined }, site, {})).toBe(false);
    expect(presenceAllowed({ ...built, url: 'http://online.example.com/' }, site, {})).toBe(false);
    expect(presenceAllowed(built, { hostname: 'someone.github.io', pathname: '/loremapper/' }, {})).toBe(false);
    expect(presenceAllowed(built, { hostname: OFFICIAL_SITE.hostname, pathname: '/other-app/' }, {})).toBe(false);
    // (a copy in development says it to the counter it was given, and to none if it was given none)
    expect(presenceAllowed({ prod: false, dev: true, url: 'http://localhost:8787/' }, { hostname: 'localhost', pathname: '/' }, {})).toBe(true);
    expect(presenceAllowed({ prod: false, dev: true }, { hostname: 'localhost', pathname: '/' }, {})).toBe(false);
  });

  it('respects Do Not Track and Global Privacy Control', () => {
    expect(presenceAllowed(built, site, { doNotTrack: '1' })).toBe(false);
    expect(presenceAllowed(built, site, { globalPrivacyControl: true })).toBe(false);
    expect(presenceAllowed(built, site, { doNotTrack: '0', globalPrivacyControl: false })).toBe(true);
  });
});

describe('the page\'s part in the count', () => {
  it('says "here" when its user does something, at most once in a beat, with its id and nothing else', () => {
    const ask = vi.fn(async () => ({ online: 3 }));
    let now = 1000;
    const p = createPresence(url, true, ask, () => now, 'abcdef0123456789');
    for (let i = 0; i < 50; i++) p.active();
    now += BEAT_MS - 1;
    p.active();
    expect(ask.mock.calls).toEqual([[url + '?id=abcdef0123456789', 'POST']]);
    now += 1;
    p.active();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('says nothing where it may not, or has no counter; and nothing by itself', () => {
    const ask = vi.fn(async () => ({ online: 1 }));
    createPresence(url, false, ask).active();
    createPresence(undefined, true, ask).active();
    createPresence(url, true, ask);
    expect(ask).not.toHaveBeenCalled();
  });

  it('tells how many are here, or that it cannot be told', async () => {
    expect(await createPresence(url, false, async () => ({ online: 12 })).count()).toBe(12);
    expect(await createPresence(url, false, async () => null).count()).toBeNull();
    expect(await createPresence(url, false, async () => ({ online: 'many' })).count()).toBeNull();
    expect(await createPresence(url, false, async () => Promise.reject(new Error('offline'))).count()).toBeNull();
    expect(await createPresence(undefined, true, async () => ({ online: 12 })).count()).toBeNull();
  });

  it('is not stopped by a counter that fails', async () => {
    const p = createPresence(url, true, async () => Promise.reject(new Error('blocked')));
    expect(() => p.active()).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });

  it('makes an id of letters and digits anew each time', () => {
    const asked: string[] = [];
    const ask = async (u: string) => void asked.push(u);
    createPresence(url, true, ask).active();
    createPresence(url, true, ask).active();
    expect(asked[0]).toMatch(/\?id=[a-f0-9]{32}$/);
    expect(asked[0]).not.toBe(asked[1]);
  });
});
