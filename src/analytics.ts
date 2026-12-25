/**
 * Minimal product analytics for the official hosted app only: anonymous counts
 * of a few actions (a map was created, generated, edited, reopened, exported,
 * imported; which tools, styles and projections were used; what failed).
 *
 * - Enabled only in production builds that carry a PostHog token, served from
 *   the official address, and when the browser sends no Do Not Track or
 *   Global Privacy Control signal. Self-hosted copies and forks build without
 *   a token, and their address doesn't match: nothing is loaded there.
 * - The SDK is loaded lazily, in its smallest build, which contains no
 *   autocapture, replay, heatmap, survey or error-tracking code and cannot
 *   load external scripts.
 * - Nothing is stored on the device: the anonymous ID lives in memory for one
 *   page load. No person profiles, no identify/alias.
 * - Every outgoing event passes `scrub`: only the listed events are allowed,
 *   with the technical fields PostHog needs plus their own properties, whose
 *   values must come from the fixed lists in SCHEMA.
 *   Map contents, names, seeds, coordinates and URLs are never sent.
 * - Failures (blocked requests, offline, a broken SDK) are swallowed: the
 *   editor never waits for analytics.
 */

/**
 * Every event that may be sent, with the only properties it may carry and
 * the only values each property may take. Values come from fixed lists in
 * the app (map types, presets, tools…), never from anything a user types or
 * from a map's contents; anything else becomes 'other'.
 */
const SCHEMA = {
  // (`trace`: over a picture of another map or of one's own; `size`: a drawn map's)
  map_created: { kind: ['planet', 'flat'], start: ['generate', 'builtin', 'real', 'empty', 'trace'], size: ['world', 'continent', 'country', 'region', 'valley'] },
  // (a map of a region of the real Earth made: which region, by its id in presets/realWorld.ts)
  real_world: { region: ['europe', 'mediterranean', 'caucasus', 'levant', 'central-asia', 'cis', 'india', 'east-asia', 'southeast-asia', 'oceania', 'africa', 'north-america', 'central-america', 'south-america'] },
  world_generated: {
    preset: ['continents', 'pangaea', 'twoWorlds', 'innerSea', 'polar', 'shattered', 'mainland', 'oceanWorld', 'part', 'coast', 'peninsula', 'inland', 'isle', 'crater', 'island', 'archipelago', 'sand', 'snow', 'builtin'],
    realism: ['easy', 'medium', 'high', 'ultra'],
    generator: ['procedural', 'earth'],
    // (a drawn map's: of what world and shape of land, how large, its settlements built or left as frames; `anew`: an open map made over)
    world: ['earth', 'islands', 'volcanoes', 'meteors', 'frozen', 'desert', 'jungle', 'mushrooms', 'crystal', 'ashes', 'patchwork'],
    shape: ['continents', 'continent', 'twolands', 'part', 'coast', 'bay', 'peninsula', 'strait', 'island', 'archipelago', 'inland', 'land', 'shards', 'ring', 'spiral'],
    size: ['world', 'continent', 'country', 'region', 'valley'],
    built: ['yes', 'no'],
    anew: ['yes', 'no'],
  },
  project_reopened: {},
  first_edit: {},
  map_exported: {
    format: ['image', 'heightmap', 'project'],
    projection: ['flat', 'equirectangular', 'mercator', 'mollweide', 'equalEarth', 'orthographic', 'azimuthal', 'gott'],
    // (an image: whom it was made for, and whether the map had anything marked secret)
    audience: ['master', 'players'],
    secrets: ['none', 'some'],
  },
  project_imported: {},
  reference_image_added: {},
  share_clicked: {},
  projection_viewed: { projection: ['mercator', 'mollweide', 'equalEarth', 'orthographic', 'azimuthal', 'gott'] },
  style_changed: { style: ['parchment', 'atlas', 'political', 'relief', 'anime', 'strategy', 'pixel', 'antique', 'chronicle', 'plan'] },
  tool_used: {
    tool: ['select', 'info', 'pan', 'raise', 'lower', 'ridge', 'smooth', 'flatten', 'paint', 'erase', 'river', 'lake', 'road', 'border', 'object', 'label', 'territory', 'fog', 'peak', 'measure', 'area', 'building',
      // (a drawn map's own; a tool both kinds of maps have bears one name, see editor/drawn/counted.ts)
      'land', 'water', 'mountains', 'slope', 'route'],
  },
  operation_failed: { op: ['generate', 'export', 'import', 'settle', 'create'] },
  // (a settlement built in a place: what, a town's size, whose it is and what faith it keeps; `by`: its people chosen by the user or left to the land)
  settlement_generated: {
    what: ['village', 'town', 'aul', 'orda', 'country', 'farm', 'fort', 'castle', 'monastery', 'camp'],
    size: ['town', 'city', 'metropolis'],
    // (a town's: built with its fields, farmsteads, hamlets and granges about it, or alone)
    farms: ['yes', 'no'],
    people: ['west', 'desert', 'highland', 'coast', 'nomad', 'north', 'slavic', 'east'],
    faith: ['church', 'mosque', 'temple', 'sky'],
    by: ['land', 'user'],
  },
  // (the way to a settlement, step by step: sites offered, one of them or a point of the user's own chosen, another plan or place asked for, built, given up)
  // (`ground`: with a plan asked for ground drawn by hand, what was drawn: where it is built, where its fields lie, or both)
  // (`mark`: a town's part marked by hand as its ground is drawn, which: its middle, citadel, harbour or wall)
  settlement_plan: { action: ['offered', 'site_offered', 'site_own', 'site_drawn', 'another_plan', 'another_place', 'build', 'cancel', 'mark'], ground: ['built', 'fields', 'both'], mark: ['centre', 'citadel', 'harbour', 'wall'] },
  settlement_changed: { action: ['remove', 'rebuild'] },
  // (a town drawn by hand with the Building tool: a wall laid from corner to corner (once a wall), a tower or a gatehouse set into a wall, a row drawn out along a stretch of a road, several buildings picked with a frame, moved, taken away, or made again beside themselves; a plot laid by hand)
  building_edit: { action: ['wall', 'joint', 'row', 'frame', 'group_move', 'group_remove', 'duplicate', 'kind_search', 'kind_recent', 'plot', 'fence', 'gate'], fence: ['rail', 'wattle', 'picket', 'palisade', 'stone', 'hedge', 'iron'] },
  // (a place seen in 3D. `open`: the view opened, and how much is built in the place. `failed`: it could not be opened,
  // and for want of what: the browser's 3D graphics, the place's ground, or something else. `camera`: a camera chosen:
  // round the place, on foot in it, or a flight over the world. `sun`, `relief`: the time of day and how tall the land
  // is drawn, chosen. `reset`: the whole place brought back into view. `build`, `road`: building begun in the view,
  // the Road tool taken up in it. `close`: the view left, and of that visit: how long it was, how smoothly the view
  // was drawn (frames a second), which cameras were used, how far from the place a flight went (not out of it, within
  // 5 km, within 50 km, farther), and whether anything was built or a road laid in it)
  place_3d: {
    action: ['open', 'failed', 'close', 'camera', 'sun', 'relief', 'reset', 'build', 'road'],
    camera: ['orbit', 'walk', 'fly'],
    built: ['none', 'under_50', '50_500', 'over_500'],
    why: ['graphics', 'ground', 'lost', 'other'],
    sun: ['morning', 'day', 'golden', 'dusk'],
    relief: ['1', '1.5', '2', '3'],
    stay: ['under_10s', '10_60s', '1_5m', '5_15m', 'over_15m'],
    fps: ['under_15', '15_30', '30_50', 'over_50', 'unknown'],
    cameras: ['orbit', 'walk', 'fly', 'orbit_walk', 'orbit_fly', 'walk_fly', 'all'],
    far: ['place', 'near', 'far', 'world'],
    did: ['looked', 'built', 'road', 'both'],
  },
  // (the app on a device worked by a finger. `open`: opened there, and how wide its window is (a phone, an open folding
  // phone or an upright tablet, a tablet on its side) and whether from the Home Screen. `resized`: the window became of
  // another width while open (a fold opened or closed, a tablet turned), and of which. Then, once a visit each, what
  // was used of what stands for a mouse and a keyboard: the map moved or scaled by two fingers, a key lit on the screen,
  // a line ended or shortened by its button, the stick of the 3D view)
  touch: { action: ['open', 'resized', 'two_fingers', 'held_key', 'line_button', 'stick'], size: ['narrow', 'medium', 'wide'], installed: ['yes', 'no'] },
  // (what stands in a place picked with Select, as a road is: a building, a plot, buildings in a frame; once a visit for each)
  select_built: { what: ['building', 'plot', 'frame'] },
  // (a road drawn: which of its ends were put on another road, whether it took the kind of the road it was begun on, whether it was laid straight from click to click, and where: on the map or in a place's 3D view)
  road_drawn: { snap: ['none', 'start', 'end', 'both'], kind: ['own', 'as_joined'], lay: ['curve', 'straight'], view: ['2d', '3d'] },
  // (roads, buildings, plots or fences no longer drawn to what is near them, or drawn again)
  snap_switched: { what: ['roads', 'buildings', 'plots', 'fences'], to: ['on', 'off'] },
  // (a river drawn: whether it found its way down the land between the points, whether it cut a valley, and where it ended: the sea or a lake, another river, or on land)
  river_drawn: { follow: ['on', 'off'], carve: ['on', 'off'], into: ['water', 'river', 'land'] },
  // (a place entered, and by which way: the offer shown when it is made, a double click on it with Select, its button in the list of places)
  place_entered: { via: ['offer', 'double_click', 'panel'] },
  // (the list of places: a search begun, a kind chosen, more shown, the list brought back from a tool)
  places_list: { action: ['search', 'filter', 'more', 'back'] },
  // (a world's people made with it: how many realms its generator drew; a town of the generator's built where its mark stands, by its size)
  world_peopled: { realms: ['0', '1', '2-4', '5+'] },
  mark_built: { size: ['village', 'town', 'city', 'metropolis'], end: ['done', 'none'] },
  // (a land settled whole: how many places were made, how closely, whose they are; whether the work was stopped)
  land_settled: {
    places: ['1-9', '10-29', '30+'],
    density: ['sparse', 'usual', 'dense'],
    people: ['west', 'desert', 'highland', 'coast', 'nomad', 'north', 'slavic', 'east'],
    faith: ['church', 'mosque', 'temple', 'sky'],
    end: ['done', 'stopped'],
  },
  // (a thing kept from the players or no longer; fog laid over a secret; the lists of hidden and secret things used)
  secret_marked: { kind: ['territory', 'path', 'object', 'label', 'place', 'several'], action: ['keep', 'end'] },
  fog_cover: { kind: ['territory', 'path', 'object', 'label', 'place', 'several'] },
  set_aside: { action: ['show', 'show_all', 'go'] },
  // ---- what only a drawn map has
  // (a picture of one's own brought in: to set down, or for a ground; a biome of one's own made or changed)
  picture_added: { as: ['drawing', 'texture'] },
  biome_made: { action: ['made', 'changed'] },
  // (a lake, a sea, an island or a land taken as one thing: named, taken away, painted with a biome)
  region_changed: { what: ['water', 'land'], action: ['name', 'remove', 'biome'] },
  // (a way to support the project: the card shown or closed, a way opened and from where)
  support: { action: ['shown', 'opened', 'closed'], from: ['bar', 'card', 'export', 'news'] },
  // (the symbol given away for a day: its card came by itself, was opened from the top bar, closed, the symbol taken)
  gift: { action: ['shown', 'opened', 'closed', 'taken', 'dress_shown', 'dress', 'dress_wall', 'undress'] },
  // (the New Year's lights over the interface: turned off, turned on again, the new year greeted with fireworks in an open page)
  holiday: { action: ['off', 'on', 'greeted'] },
  whats_new: { action: ['shown', 'close', 'ideas', 'drawn', 'drawnWorlds', 'drawnStreets', 'drawnOwn', 'real', 'cities', 'peopled', 'shores', 'marks', 'straight', 'places', 'fields', 'walls', 'group', 'ground', 'snap', 'secrets', 'settle', 'towns', 'peoples', 'steads', 'land', 'workspace', 'realms', 'areas', 'roads'] },
} as const;

/** What every event may carry: which kind of map it is of, a world's, modelled with heights, or a drawn one, painted by hand. */
const COMMON = { map_type: ['world', 'drawn'] } as const;
export type MapType = (typeof COMMON.map_type)[number];

type Schema = typeof SCHEMA;
export type ProductEvent = keyof Schema;
/** The properties of an event, typed from its schema (all optional). */
export type EventProps<E extends ProductEvent> = { [K in keyof Schema[E]]?: Schema[E][K] extends readonly (infer V)[] ? V : never } & { map_type?: MapType };

/** Counted at most once per page load (whatever their properties). */
const ONCE: ReadonlySet<ProductEvent> = new Set<ProductEvent>(['project_reopened', 'first_edit']);
/** Counted at most once per page load for each value (which tools, styles, projections, lists were used in a visit). */
const ONCE_PER_VALUE: ReadonlySet<ProductEvent> = new Set<ProductEvent>(['tool_used', 'style_changed', 'projection_viewed', 'set_aside', 'select_built', 'touch']);
/** Technical fields PostHog needs to accept an anonymous event. */
const KEEP = ['token', 'distinct_id', '$lib', '$lib_version', '$process_person_profile'] as const;

/** An event's own properties, cut down to its schema: unknown keys dropped, unknown values made 'other'. */
export function cleanProps(event: string, props: Record<string, unknown> | undefined): Record<string, string> {
  const schema = (SCHEMA as Record<string, Record<string, readonly string[]>>)[event];
  const out: Record<string, string> = {};
  if (!schema || !props) return out;
  for (const [k, allowed] of Object.entries<readonly string[]>({ ...schema, ...COMMON })) {
    if (!(k in props)) continue;
    const v = props[k];
    out[k] = typeof v === 'string' && allowed.includes(v) ? v : 'other';
  }
  return out;
}

/** Where the official app lives; nothing is tracked anywhere else. */
export const OFFICIAL_SITE = { hostname: 'mercurial20.github.io', path: '/loremapper/' };

export interface AnalyticsEnv {
  prod: boolean;
  token?: string;
  host?: string;
}

/** Whether analytics may run here: the official production build, at its address, without a privacy signal. */
export function analyticsAllowed(env: AnalyticsEnv, loc: Pick<Location, 'hostname' | 'pathname'>, nav: { doNotTrack?: string | null; globalPrivacyControl?: boolean }): boolean {
  if (!env.prod || !env.token || !env.host?.startsWith('https://')) return false;
  if (loc.hostname !== OFFICIAL_SITE.hostname || !loc.pathname.startsWith(OFFICIAL_SITE.path)) return false;
  if (nav.globalPrivacyControl === true || nav.doNotTrack === '1' || nav.doNotTrack === 'yes') return false;
  return true;
}

/** The shape of an event just before it is sent (as PostHog's `before_send` sees it). */
export interface OutgoingEvent {
  event: string;
  properties?: Record<string, unknown>;
  $set?: unknown;
  $set_once?: unknown;
}

/** Last check before anything leaves: unknown events are dropped; properties cut to the technical minimum plus the event's schema. */
export function scrub<T extends OutgoingEvent>(e: T | null): T | null {
  if (!e || !Object.hasOwn(SCHEMA, e.event)) return null;
  const props = e.properties ?? {};
  const kept: Record<string, unknown> = {};
  for (const k of KEEP) if (k in props) kept[k] = props[k];
  Object.assign(kept, cleanProps(e.event, props));
  // never create or update a person
  kept.$process_person_profile = false;
  const out = { ...e, properties: kept } as T;
  delete out.$set;
  delete out.$set_once;
  return out;
}

/** What the tracker needs from the SDK. */
export interface AnalyticsClient {
  capture(event: string, properties?: Record<string, string>): unknown;
}

/** Event counting with a lazily loaded client; repeated events are deduplicated per page load where that's the point. `mapType`: of which kind of map an event is that does not say so itself. */
export function createTracker(enabled: boolean, load: () => Promise<AnalyticsClient | null>, mapType?: () => MapType) {
  const fired = new Set<string>();
  let client: Promise<AnalyticsClient | null> | null = null;
  return <E extends ProductEvent>(event: E, props?: EventProps<E>) => {
    const clean = cleanProps(event, mapType ? { map_type: mapType(), ...props } : (props as Record<string, unknown> | undefined));
    if (ONCE.has(event) || ONCE_PER_VALUE.has(event)) {
      const key = ONCE.has(event) ? event : event + JSON.stringify(clean);
      if (fired.has(key)) return;
      fired.add(key);
    }
    if (!enabled) return;
    client ??= load().catch(() => null);
    void client
      .then((c) => (Object.keys(clean).length ? c?.capture(event, clean) : c?.capture(event)))
      .catch(() => {
        // analytics must never affect the editor
      });
  };
}

const env: AnalyticsEnv = { prod: import.meta.env.PROD, token: import.meta.env.VITE_POSTHOG_TOKEN, host: import.meta.env.VITE_POSTHOG_HOST };

async function loadPostHog(): Promise<AnalyticsClient | null> {
  // the slim build without external loading: no autocapture, replay, surveys or remote scripts in the code at all
  const { default: posthog } = await import('posthog-js/dist/module.slim.no-external');
  return posthog.init(env.token!, {
    api_host: env.host!,
    // nothing automatic
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_exceptions: false,
    capture_performance: false,
    rageclick: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_web_experiments: true,
    disable_conversations: true,
    // no feature flags, remote config or extra scripts (and the requests they make)
    advanced_disable_flags: true,
    advanced_disable_feature_flags: true,
    advanced_disable_toolbar_metrics: true,
    disable_external_dependency_loading: true,
    // nothing stored on the device; an anonymous ID in memory for this page load only
    persistence: 'memory',
    disable_persistence: true,
    person_profiles: 'never',
    save_referrer: false,
    save_campaign_params: false,
    // plain JSON bodies, so what is sent can be read in the browser's network panel
    disable_compression: true,
    before_send: (e) => scrub(e),
  }) ?? null;
}

const allowed = typeof window !== 'undefined' && analyticsAllowed(env, window.location, navigator as Navigator & { globalPrivacyControl?: boolean });

// (the two kinds of maps are two pages, see main.tsx: a page is of one kind for as long as it is open)
let page: MapType = 'world';
export const pageIsOf = (type: MapType) => void (page = type);

/**
 * Count a product event (a no-op outside the official site). It says of itself which kind of map
 * the open page is of; what is done from here to a map of the other kind gives its own `map_type`.
 */
export const track = createTracker(allowed, loadPostHog, () => page);

/** How many realms, as it is counted. */
export const realmBand = (n: number): '0' | '1' | '2-4' | '5+' => (n === 0 ? '0' : n === 1 ? '1' : n < 5 ? '2-4' : '5+');

type Fence = (typeof SCHEMA.building_edit.fence)[number];
/** A fence's kind as the events name it: the building pack's own name without what all of them begin with. */
export const fenceOfKind = (kind?: string): Fence | undefined => SCHEMA.building_edit.fence.find((f) => kind === `fence-${f}`);
