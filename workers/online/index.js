/*
 * How many people are using Loremapper now: a Cloudflare Worker with one Durable Object.
 *
 * The app says "here" while its user is doing something (POST /?id=<random id of this page load>,
 * at most once in BEAT seconds); the object remembers, in memory only, which ids it heard from in
 * the last WINDOW seconds, and answers with how many they are. A GET asks the number without
 * being counted. Nothing is stored, nothing is logged, and an id says nothing of whose it is: it
 * is made anew on every page load and never leaves the page's memory otherwise.
 *
 * Deploy: `npx wrangler deploy` in this folder (see wrangler.toml). The app is told the address
 * at build time: VITE_ONLINE_URL.
 */

/** How long an id counts after it was last heard from, ms (the app says "here" every 20 s while in use). */
const WINDOW_MS = 30_000;
/** No more ids than this are remembered (someone posting made-up ids cannot fill the memory). */
const MOST = 50_000;
/** The pages that may ask: the official app, and a copy run on one's own machine. */
const ALLOWED = [/^https:\/\/mercurial20\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];

const cors = (origin) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
});

/** The one object that counts: ids and when each was last heard from. */
export class Online {
  constructor() {
    this.seen = new Map();
  }

  async fetch(request) {
    const now = Date.now();
    const id = new URL(request.url).searchParams.get('id');
    if (request.method === 'POST' && id && /^[a-z0-9]{8,32}$/.test(id) && (this.seen.has(id) || this.seen.size < MOST)) {
      // (moved to the end, so that the ids lie in the order they were last heard from)
      this.seen.delete(id);
      this.seen.set(id, now);
    }
    for (const [key, at] of this.seen) {
      if (now - at <= WINDOW_MS) break;
      this.seen.delete(key);
    }
    return Response.json({ online: this.seen.size });
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    if (!ALLOWED.some((re) => re.test(origin))) return new Response('Not found', { status: 404 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== 'GET' && request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors(origin) });
    const counted = await env.ONLINE.get(env.ONLINE.idFromName('all')).fetch(request);
    return new Response(counted.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(origin) } });
  },
};
