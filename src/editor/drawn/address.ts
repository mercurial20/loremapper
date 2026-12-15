/** The page of a drawn map, and the page of the world's maps. Each kind of map is an app of its own, so the page is loaded anew. */

/** The drawn map the address tells of. */
export const drawnInAddress = (): string | null => /^#drawn=([\w-]+)$/.exec(location.hash)?.[1] ?? null;

export function goToDrawn(id: string) {
  location.hash = `drawn=${id}`;
  location.reload();
}

export function goToWorlds() {
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}
