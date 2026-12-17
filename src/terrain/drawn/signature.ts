import type { DrawnLine } from '../../model/drawn/types';

/** Ignore the id, which can change when a layer is merged. */
function signature({ id: _id, original: _original, ...line }: DrawnLine) {
  const s = JSON.stringify(line);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const signed = (l: DrawnLine): DrawnLine => l.generated === 'realm' || l.generated === 'journey' ? { ...l, original: signature(l) } : l;
export const intact = (l: DrawnLine) => !l.locked && l.original === signature(l);
