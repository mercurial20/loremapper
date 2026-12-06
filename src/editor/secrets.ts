import { track } from '../analytics';
import { t } from '../i18n';
import type { Rect } from '../model/areas';
import { outlineCurve, sampleSpline } from '../model/curves';
import { patchTerritory, realmPieces } from '../model/realms';
import type { Thing, ThingKind } from '../model/secrets';
import type { MapDocument } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { layFog, type FogShape } from '../terrain/fogCover';
import { flyTo } from './areas';
import { editor } from './Editor';
import { pushTileChange } from './rasterHistory';

/*
 * What is done to things hidden from the map or kept from the players (see model/secrets.ts):
 * shown again or hidden, marked secret or no longer, found on the map, covered with fog.
 */

const KEY = { territory: 'territories', path: 'paths', object: 'objects', label: 'labels' } as const;

/** What kind the things are, for the count of what was done to them (see analytics.ts): one kind, or several. */
const kindOf = (things: Thing[]): ThingKind | 'several' => (things.every((x) => x.kind === things[0].kind) ? things[0].kind : 'several');

/** Hide or show things, or mark them secret or no longer, as one step. A realm is secret whole: its other pieces follow. */
export function markThings(things: Thing[], patch: { hidden?: boolean; secret?: boolean }, label: string) {
  if (!things.length) return;
  if (patch.secret !== undefined) track('secret_marked', { kind: kindOf(things), action: patch.secret ? 'keep' : 'end' });
  useDoc.getState().commit(label, (d) => {
    const out: Partial<MapDocument> = {};
    for (const kind of Object.keys(KEY) as ThingKind[]) {
      const ids = things.filter((x) => x.kind === kind).map((x) => x.id);
      if (!ids.length) continue;
      if (kind === 'territory') {
        let ts = d.territories;
        for (const id of ids) ts = patchTerritory(ts, id, patch);
        out.territories = ts;
        continue;
      }
      const coll = { ...(d[KEY[kind]] as Record<string, { id: string }>) };
      for (const id of ids) if (coll[id]) coll[id] = { ...coll[id], ...patch };
      (out as Record<string, unknown>)[KEY[kind]] = coll;
    }
    return out;
  });
}

/** How far past a thing its fog reaches, cells: its line or its edge is under the fog with it. */
const MARGIN = 4;

/** What a thing takes up on the map, as shapes to lay fog over (a realm: every piece of it). */
export function shapesOf(doc: MapDocument, thing: Thing): FogShape[] {
  if (thing.kind === 'territory') {
    const terr = doc.territories[thing.id];
    if (!terr) return [];
    return realmPieces(doc.territories, terr)
      .filter((p) => p.points.length >= 3)
      .map((p) => ({ kind: 'area', outline: outlineCurve(p, 1, 4), pad: MARGIN }));
  }
  if (thing.kind === 'path') {
    const p = doc.paths[thing.id];
    if (!p || p.points.length < 2) return [];
    return [{ kind: 'line', points: sampleSpline(p.points, 1, false, 4), reach: p.width / 2 + MARGIN }];
  }
  if (thing.kind === 'object') {
    const o = doc.objects[thing.id];
    return o ? [{ kind: 'spot', x: o.x, y: o.y, reach: o.size * 0.75 + MARGIN }] : [];
  }
  const l = doc.labels[thing.id];
  // (a name may be turned and bent: the fog lies about its middle as far as half its length)
  return l ? [{ kind: 'spot', x: l.x, y: l.y, reach: Math.max(l.size, l.text.length * l.size * 0.3) + MARGIN }] : [];
}

/** The frame about a thing on the map (its own piece of a realm), or null when it takes up nothing. */
export function frameOf(doc: MapDocument, thing: Thing): Rect | null {
  const terr = thing.kind === 'territory' ? doc.territories[thing.id] : null;
  const shapes: FogShape[] = terr ? (terr.points.length >= 3 ? [{ kind: 'area', outline: terr.points, pad: 0 }] : []) : shapesOf(doc, thing);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x: number, y: number, r: number) => {
    x0 = Math.min(x0, x - r);
    y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r);
    y1 = Math.max(y1, y + r);
  };
  for (const s of shapes) {
    if (s.kind === 'area') for (const [x, y] of s.outline) grow(x, y, 0);
    else if (s.kind === 'line') for (const [x, y] of s.points) grow(x, y, 0);
    else grow(s.x, s.y, s.reach);
  }
  return x1 >= x0 ? { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) } : null;
}

/** Take a thing up and bring the view to it: a hidden one cannot be clicked on the map, so this is the way back to it. */
export function goToThing(thing: Thing) {
  const frame = frameOf(useDoc.getState().doc, thing);
  useEditor.getState().select([thing]);
  if (frame) flyTo(frame, 0.5);
}

/** Lay fog over things, as one step that can be undone. The fog layer is shown, so that what was done is seen. */
export function coverWithFog(things: Thing[]) {
  const model = editor.model;
  if (!model) return;
  const st = useDoc.getState();
  const say = useEditor.getState().notify;
  if (st.doc.systemLayers.fog.locked) {
    say(t('The Fog layer is locked: unlock it to cover things with fog'), 'error');
    return;
  }
  const change = layFog(model, things.flatMap((x) => shapesOf(st.doc, x)));
  if (!change) {
    say(t('The fog already covers it'));
    return;
  }
  pushTileChange(change, t('Cover with fog'), model);
  track('fog_cover', { kind: kindOf(things) });
  if (!st.doc.systemLayers.fog.visible) st.setSystemLayer('fog', { visible: true });
  say(t('Covered with fog: the players’ map shows fog there'));
}
