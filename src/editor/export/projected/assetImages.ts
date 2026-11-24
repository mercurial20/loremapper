import { assetLibrary } from '../../../assets/library';

// ---------------------------------------------------------------- vector layers

const images = new Map<string, Promise<HTMLImageElement | null>>();
const loadedImages = new Map<string, HTMLImageElement | null>();
/** An asset's picture if it has loaded; otherwise starts loading it and calls `onLoad` when ready. */
export function assetImageNow(id: string, onLoad?: () => void): HTMLImageElement | null {
  if (loadedImages.has(id)) return loadedImages.get(id)!;
  void assetImage(id).then(() => onLoad?.());
  return null;
}
export function assetImage(id: string): Promise<HTMLImageElement | null> {
  let p = images.get(id);
  if (!p) {
    const url = assetLibrary.get(id)?.url;
    p = url
      ? new Promise((res) => {
          const img = new Image();
          img.onload = () => {
            loadedImages.set(id, img);
            res(img);
          };
          img.onerror = () => {
            loadedImages.set(id, null);
            res(null);
          };
          img.src = url;
        })
      : Promise.resolve(null);
    images.set(id, p);
  }
  return p;
}
