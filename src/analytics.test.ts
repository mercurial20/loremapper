import { describe, expect, it, vi } from 'vitest';
import { toolName } from './editor/drawn/counted';
import { DRAWN_STYLES } from './render/drawn/styles';
import { DRAWN_TASK_TOOLS } from './store/drawn';
import { SCALES } from './terrain/drawn/scale';
import { SHAPES } from './terrain/drawn/wish';
import { WORLDS } from './terrain/drawn/worlds';
import { fenceOfKind, analyticsAllowed, cleanProps, createTracker, OFFICIAL_SITE, scrub, type ProductEvent } from './analytics';

const env = { prod: true, token: 'phc_test', host: 'https://us.i.posthog.com' };
const site = { hostname: OFFICIAL_SITE.hostname, pathname: OFFICIAL_SITE.path };
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('where analytics may run', () => {
  it('runs only in the official production build, at the official address', () => {
    expect(analyticsAllowed(env, site, {})).toBe(true);
    expect(analyticsAllowed(env, { ...site, pathname: '/loremapper/?viewer=1' }, {})).toBe(true);
    // development, a build without a token, or a non-HTTPS host
    expect(analyticsAllowed({ ...env, prod: false }, site, {})).toBe(false);
    expect(analyticsAllowed({ ...env, token: '' }, site, {})).toBe(false);
    expect(analyticsAllowed({ ...env, token: undefined }, site, {})).toBe(false);
    expect(analyticsAllowed({ ...env, host: 'http://us.i.posthog.com' }, site, {})).toBe(false);
    // localhost, previews, forks and other apps on the same GitHub Pages origin
    expect(analyticsAllowed(env, { hostname: 'localhost', pathname: '/loremapper/' }, {})).toBe(false);
    expect(analyticsAllowed(env, { hostname: 'someone.github.io', pathname: '/loremapper/' }, {})).toBe(false);
    expect(analyticsAllowed(env, { hostname: OFFICIAL_SITE.hostname, pathname: '/other-app/' }, {})).toBe(false);
    expect(analyticsAllowed(env, { hostname: OFFICIAL_SITE.hostname, pathname: '/loremapper-fork/' }, {})).toBe(false);
  });

  it('respects Do Not Track and Global Privacy Control', () => {
    expect(analyticsAllowed(env, site, { doNotTrack: '1' })).toBe(false);
    expect(analyticsAllowed(env, site, { doNotTrack: 'yes' })).toBe(false);
    expect(analyticsAllowed(env, site, { globalPrivacyControl: true })).toBe(false);
    expect(analyticsAllowed(env, site, { doNotTrack: '0', globalPrivacyControl: false })).toBe(true);
  });
});

describe('what may leave the browser', () => {
  it('drops every event that is not on the list', () => {
    for (const name of ['$pageview', '$pageleave', '$autocapture', '$identify', '$exception', '$web_vitals', 'map_created_extra', 'viewer_opened', 'toString', '__proto__', ''])
      expect(scrub({ event: name, properties: { token: 't' } })).toBeNull();
    expect(scrub(null)).toBeNull();
  });

  it('keeps only the technical fields PostHog needs, and never a person', () => {
    const out = scrub({
      event: 'map_exported',
      uuid: 'u',
      timestamp: 't',
      properties: {
        token: 'phc',
        distinct_id: 'anon',
        $lib: 'web',
        $lib_version: '1',
        $current_url: 'https://mercurial20.github.io/loremapper/?map=Secret',
        $pathname: '/loremapper/',
        $referrer: 'https://example.com',
        $browser: 'Chrome',
        $os: 'Mac OS X',
        $screen_width: 1440,
        $session_id: 's',
        $device_id: 'd',
        name: 'My World',
        seed: 12345,
        format: 'image',
        projection: 'Secret projection',
      },
      $set: { email: 'x' },
      $set_once: { first: 'y' },
    });
    expect(out?.properties).toEqual({ token: 'phc', distinct_id: 'anon', $lib: 'web', $lib_version: '1', format: 'image', projection: 'other', $process_person_profile: false });
    expect(out).not.toHaveProperty('$set');
    expect(out).not.toHaveProperty('$set_once');
    expect(out).toMatchObject({ event: 'map_exported', uuid: 'u', timestamp: 't' });
    expect(JSON.stringify(out)).not.toMatch(/Secret|My World|12345|example\.com|Chrome/);
  });
});

describe('event properties', () => {
  it('keeps only listed keys, with listed values; anything else becomes other', () => {
    expect(cleanProps('map_created', { kind: 'flat', start: 'builtin' })).toEqual({ kind: 'flat', start: 'builtin' });
    expect(cleanProps('world_generated', { preset: 'Shinobi World', realism: 'ultra', seed: 42 })).toEqual({ preset: 'other', realism: 'ultra' });
    expect(cleanProps('tool_used', { tool: 'raise', x: 120, y: 80 })).toEqual({ tool: 'raise' });
    expect(cleanProps('tool_used', { tool: 7 })).toEqual({ tool: 'other' });
    expect(cleanProps('first_edit', { label: 'Raise terrain' })).toEqual({});
    expect(cleanProps('operation_failed', { op: 'export', message: 'Failed to save My World.png' })).toEqual({ op: 'export' });
    expect(cleanProps('nope', { a: 'b' })).toEqual({});
    // (a settlement: what it is and whose, never its name or where it stands)
    expect(cleanProps('settlement_generated', { what: 'town', size: 'city', people: 'highland', faith: 'sky', by: 'user', name: 'Yrarmoor', x: 632 })).toEqual({ what: 'town', size: 'city', people: 'highland', faith: 'sky', by: 'user' });
    expect(cleanProps('settlement_generated', { what: 'village', people: 'west', faith: 'church', by: 'land' })).toEqual({ what: 'village', people: 'west', faith: 'church', by: 'land' });
    // (a place entered: by which way, never which place)
    expect(cleanProps('place_entered', { via: 'double_click', id: 'area-1', name: 'Yrarmoor' })).toEqual({ via: 'double_click' });
    expect(cleanProps('land_settled', { places: '30+', density: 'usual', people: 'nomad', faith: 'sky', end: 'stopped', count: 37 })).toEqual({ places: '30+', density: 'usual', people: 'nomad', faith: 'sky', end: 'stopped' });
    expect(cleanProps('secret_marked', { kind: 'territory', action: 'keep', id: 'terr-1', name: 'Hidden Vale' })).toEqual({ kind: 'territory', action: 'keep' });
    expect(cleanProps('map_exported', { format: 'image', projection: 'flat', audience: 'players', secrets: 'some' })).toEqual({ format: 'image', projection: 'flat', audience: 'players', secrets: 'some' });
    // (a town's part marked, a road laid straight, snapping switched, a river drawn, what Select picked: never where or which)
    expect(cleanProps('settlement_plan', { action: 'mark', mark: 'citadel', x: 12, y: 40 })).toEqual({ action: 'mark', mark: 'citadel' });
    expect(cleanProps('road_drawn', { snap: 'end', kind: 'own', lay: 'straight', id: 'path-1', length: 248 })).toEqual({ snap: 'end', kind: 'own', lay: 'straight' });
    expect(cleanProps('snap_switched', { what: 'buildings', to: 'off' })).toEqual({ what: 'buildings', to: 'off' });
    expect(cleanProps('building_edit', { action: 'fence', fence: fenceOfKind('fence-hedge'), id: 'bld-1' })).toEqual({ action: 'fence', fence: 'hedge' });
    expect(cleanProps('river_drawn', { follow: 'on', carve: 'off', into: 'river', name: 'Arn' })).toEqual({ follow: 'on', carve: 'off', into: 'river' });
    expect(cleanProps('select_built', { what: 'plot', id: 'h-3' })).toEqual({ what: 'plot' });
    // (a device worked by a finger: how wide its window is, never which device nor its exact size)
    expect(cleanProps('touch', { action: 'open', size: 'medium', installed: 'no', width: 884, agent: 'Mozilla/5.0' })).toEqual({ action: 'open', size: 'medium', installed: 'no' });
    expect(cleanProps('touch', { action: 'stick' })).toEqual({ action: 'stick' });
    // (a place seen in 3D: opened, left, what the visit was; never which place, nor where the camera went)
    expect(cleanProps('place_3d', { action: 'open', built: 'over_500', id: 'area-1', name: 'Yrarmoor' })).toEqual({ action: 'open', built: 'over_500' });
    expect(cleanProps('place_3d', { action: 'close', stay: '1_5m', fps: 'over_50', cameras: 'orbit_fly', far: 'near', did: 'built', seconds: 184, x: 12 })).toEqual({ action: 'close', stay: '1_5m', fps: 'over_50', cameras: 'orbit_fly', far: 'near', did: 'built' });
    expect(cleanProps('place_3d', { action: 'failed', why: 'graphics', message: 'WebGL2 is not available' })).toEqual({ action: 'failed', why: 'graphics' });
    expect(cleanProps('place_3d', { action: 'relief', relief: '1.5' })).toEqual({ action: 'relief', relief: '1.5' });
    expect(cleanProps('road_drawn', { snap: 'none', kind: 'own', lay: 'curve', view: '3d' })).toEqual({ snap: 'none', kind: 'own', lay: 'curve', view: '3d' });
    // (the symbol given away for a day, the New Year's lights: what was done with them, nothing of the map)
    expect(cleanProps('gift', { action: 'taken', id: 'builtin:fallen-star', x: 12 })).toEqual({ action: 'taken' });
    expect(cleanProps('gift', { action: 'dress_wall', pieces: 60 })).toEqual({ action: 'dress_wall' });
    expect(cleanProps('holiday', { action: 'off', at: '2026-12-31' })).toEqual({ action: 'off' });
    // (a generator's world peopled and one of its towns built: how many realms, what size, never their names)
    expect(cleanProps('world_peopled', { realms: '2-4', names: ['Arn', 'Vel'] })).toEqual({ realms: '2-4' });
    expect(cleanProps('mark_built', { size: 'city', end: 'done', name: 'Yrarmoor' })).toEqual({ size: 'city', end: 'done' });
  });
});

describe('event counting', () => {
  it('sends each event through the client, loading it once', async () => {
    const capture = vi.fn();
    const load = vi.fn(async () => ({ capture }));
    const track = createTracker(true, load);
    for (const e of ['map_created', 'world_generated', 'map_exported', 'map_created'] as ProductEvent[]) track(e);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls.map((c) => c[0])).toEqual(['map_created', 'world_generated', 'map_exported', 'map_created']);
    // only the event name: no properties are ever passed
    expect(capture.mock.calls.every((c) => c.length === 1)).toBe(true);
  });

  it('counts a return to a project and the first edit at most once per page load', async () => {
    const capture = vi.fn();
    const track = createTracker(true, async () => ({ capture }));
    for (let i = 0; i < 3; i++) {
      track('project_reopened');
      track('first_edit');
    }
    await flush();
    expect(capture.mock.calls.map((c) => c[0])).toEqual(['project_reopened', 'first_edit']);
  });

  it('counts tools, styles and projections once per value per page load, and sends only clean properties', async () => {
    const capture = vi.fn();
    const track = createTracker(true, async () => ({ capture }));
    track('tool_used', { tool: 'raise' });
    track('tool_used', { tool: 'raise' });
    track('tool_used', { tool: 'river' });
    track('style_changed', { style: 'anime' });
    track('style_changed', { style: 'anime' });
    track('map_exported', { format: 'image', projection: 'gott' });
    track('map_exported', { format: 'image', projection: 'gott' });
    track('world_generated', { preset: 'Naruto' as 'sand' });
    await flush();
    expect(capture.mock.calls).toEqual([
      ['tool_used', { tool: 'raise' }],
      ['tool_used', { tool: 'river' }],
      ['style_changed', { style: 'anime' }],
      ['map_exported', { format: 'image', projection: 'gott' }],
      ['map_exported', { format: 'image', projection: 'gott' }],
      ['world_generated', { preset: 'other' }],
    ]);
  });

  it('does nothing at all when disabled', async () => {
    const load = vi.fn(async () => ({ capture: vi.fn() }));
    const track = createTracker(false, load);
    track('map_created');
    track('first_edit');
    await flush();
    expect(load).not.toHaveBeenCalled();
  });

  it('never throws when the SDK is blocked or broken', async () => {
    const failing = createTracker(true, () => Promise.reject(new Error('blocked by an ad blocker')));
    expect(() => failing('map_created')).not.toThrow();
    const throwing = createTracker(true, async () => ({
      capture: () => {
        throw new Error('network down');
      },
    }));
    expect(() => throwing('map_exported')).not.toThrow();
    await flush();
  });
});

describe('the two kinds of maps', () => {
  it('are told apart on every event, by the page or by the event itself', async () => {
    const capture = vi.fn();
    const track = createTracker(true, async () => ({ capture }), () => 'drawn');
    track('first_edit');
    track('tool_used', { tool: 'river' });
    track('map_created', { map_type: 'world', kind: 'flat', start: 'trace' });
    await flush();
    expect(capture.mock.calls).toEqual([
      ['first_edit', { map_type: 'drawn' }],
      ['tool_used', { tool: 'river', map_type: 'drawn' }],
      ['map_created', { kind: 'flat', start: 'trace', map_type: 'world' }],
    ]);
  });
  it('are named from a fixed list like all else, and the name passes the last check', () => {
    expect(cleanProps('first_edit', { map_type: 'My World' })).toEqual({ map_type: 'other' });
    expect(scrub({ event: 'first_edit', properties: { token: 't', map_type: 'drawn' } })?.properties).toEqual({ token: 't', map_type: 'drawn', $process_person_profile: false });
  });
  it('have every world, shape, size, tool and style of drawn maps known', () => {
    for (const { id } of WORLDS) expect(cleanProps('world_generated', { world: id })).toEqual({ world: id });
    for (const { id } of SHAPES) expect(cleanProps('world_generated', { shape: id })).toEqual({ shape: id });
    for (const { id } of SCALES) expect(cleanProps('map_created', { size: id })).toEqual({ size: id });
    for (const tool of Object.values(DRAWN_TASK_TOOLS).flat()) expect(cleanProps('tool_used', { tool: toolName(tool) })).toEqual({ tool: toolName(tool) });
    for (const style of Object.keys(DRAWN_STYLES)) expect(cleanProps('style_changed', { style })).toEqual({ style });
  });
  it('tell nothing of the map itself', () => {
    expect(cleanProps('world_generated', { world: 'My secret world', seed: 7, name: 'Isteraria' })).toEqual({ world: 'other' });
  });
});
