/**
 * The read-only viewer: the map is looked at and nothing on it is changed. It is asked for in the
 * address, `?viewer=1`. (Till 1.6 every phone and tablet was given it; they have the editor now:
 * the light one on a phone, the whole one on a tablet. See device.ts.)
 */
export function detectViewer(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('viewer');
    return q !== null && q !== '0';
  } catch {
    return false;
  }
}
