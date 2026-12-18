import { useEffect, useMemo, useState } from 'react';
import { estimateStorage } from '../../persistence/projects';
import { drawnAssetBytes } from '../../persistence/drawnMaps';
import type { DrawnDoc, DrawnPlace } from '../../model/drawn/types';

/*
 * What a drawn map and its places weigh, as a world's Places list tells it: the map as it is
 * kept, its own pictures with it, and how much of the browser's storage is taken.
 */

/** What a place takes in the map: itself, what was built in it, and its streets; bytes. */
export function placeBytes(doc: DrawnDoc, p: DrawnPlace): number {
  let n = JSON.stringify(p).length;
  for (const id in doc.lines) if (doc.lines[id].place === p.id) n += JSON.stringify(doc.lines[id]).length;
  return n;
}

/** The map and its pictures, bytes, and the browser's storage; told again a little after the map last changed. */
export function useMapWeight(doc: DrawnDoc | null) {
  const [told, setTold] = useState<{ bytes: number; storage: { usage: number; quota: number } | null } | null>(null);
  useEffect(() => {
    if (!doc) return;
    let live = true;
    const id = window.setTimeout(() => {
      const own = JSON.stringify(doc).length;
      void Promise.all([drawnAssetBytes(doc.id).catch(() => 0), estimateStorage()]).then(([pictures, storage]) => live && setTold({ bytes: own + pictures, storage }));
    }, 800);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [doc]);
  return told;
}

/** A place's weight, worked out again when it or the map's lines change. */
export function usePlaceBytes(doc: DrawnDoc | null, p: DrawnPlace): number {
  const lines = doc?.lines;
  // (its streets are among the map's lines)
  return useMemo(() => (doc && lines ? placeBytes(doc, p) : 0), [p, lines]);
}
