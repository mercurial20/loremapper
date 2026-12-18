import { freePicks, removePicked } from '../../editor/drawn/edit';
import { say } from '../../i18n/drawn';
import { useDrawn } from '../../store/drawn';

/** What is picked deleted, as on a world's map: a place may hold hours of work, so it is asked first. */
export function deletePicked() {
  const doc = useDrawn.getState().doc;
  const places = doc ? freePicks().flatMap((p) => (p.kind === 'place' && doc.places[p.id] ? [doc.places[p.id]] : [])) : [];
  if (places.length) {
    const p = places[0];
    const made = places.some((q) => q.buildings.length || q.plots.length || q.settled.length);
    const text =
      places.length > 1
        ? say('Delete {n} places? Everything made in them goes with them: their buildings, yards, fields and streets. Undo brings them back until the map is closed.', { n: places.length })
        : made
          ? say('Delete “{name}”? Everything made in it goes with it: its buildings, yards, fields and streets. Undo brings it back until the map is closed.', { name: p.name })
          : say('Delete “{name}”? Nothing was made in it yet.', { name: p.name });
    if (!confirm(text)) return;
  }
  removePicked();
}
