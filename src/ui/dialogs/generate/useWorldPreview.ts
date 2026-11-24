import { useEffect, useRef, useState } from 'react';
import { PreviewWorker } from '../../../editor/generation/generatorWorker';
import { worldRequest, type GenerateOptions } from '../../../editor/generation/request';
import type { GeneratorId } from '../../../terrain/generators/contract';
import { PREVIEW } from './presets';
import { randomSeed } from './seeds';

/** A world by another seed, offered to choose: its picture comes when it is drawn. */
export interface Variant {
  seed: string;
  image: ImageData | null;
}

/** A change of the settings is waited out this long, ms, before the preview is drawn again. */
const SETTLE_MS = 220;
/** How many other seeds are shown at a time. */
const VARIANTS = 6;

/**
 * The dialog's pictures of worlds, drawn in a worker of their own: the live preview of the
 * choices as they stand (`options`; null: none), and, when asked, the same choices by other seeds.
 */
export function useWorldPreview(generator: GeneratorId, options: GenerateOptions | null) {
  const worker = useRef<PreviewWorker | null>(null);
  const [image, setImage] = useState<ImageData | null>(null);
  const [busy, setBusy] = useState(false);
  const [variants, setVariants] = useState<Variant[] | null>(null);

  useEffect(() => {
    worker.current = new PreviewWorker();
    return () => worker.current?.dispose();
  }, []);

  useEffect(() => {
    if (!options) return;
    let live = true;
    const timer = setTimeout(() => {
      setBusy(true);
      void worker.current?.render(generator, worldRequest(options, PREVIEW)).then((img) => {
        if (!live) return;
        if (img) setImage(img);
        setBusy(false);
      });
    }, SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [options, generator]);

  /** Show the choices by other seeds (`optionsFor` gives the choices with a seed). */
  const showVariants = (optionsFor: (seed: string) => GenerateOptions) => {
    const seeds = Array.from({ length: VARIANTS }, randomSeed);
    setVariants(seeds.map((seed) => ({ seed, image: null })));
    seeds.forEach((seed, i) => {
      void worker.current?.render(generator, worldRequest(optionsFor(seed), PREVIEW)).then((img) => {
        setVariants((v) => (v && v[i]?.seed === seed ? v.map((x, k) => (k === i ? { ...x, image: img } : x)) : v));
      });
    });
  };

  return { image, busy, variants, showVariants, clearVariants: () => setVariants(null) };
}
