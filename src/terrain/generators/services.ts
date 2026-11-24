import type { GeneratorServices } from './contract';

/** A file from the net is waited for this long, ms. */
const WAIT_MS = 20000;

/**
 * The generators' services where there is a `fetch`: the app's own files from where the app is
 * served (`base`, its address ending in a slash), files of the net by their addresses.
 */
export function fetchServices(base: string): GeneratorServices {
  const read = (url: string, signal?: AbortSignal) =>
    fetch(url, { signal })
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
  return {
    asset: (path) => read(base + path),
    download: (url) => {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), WAIT_MS);
      return read(url, stop.signal).finally(() => clearTimeout(timer));
    },
  };
}
