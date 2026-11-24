import { useEditor } from '../store/editorStore';
import { useInspectedRegion } from '../editor/geography/inspect';

/** The editor's panel on the right has something to show: a selection, a lake, a land or sea. */
export function useInspecting(): boolean {
  const sel = useEditor((s) => s.selection.length > 0);
  const lake = useEditor((s) => !!s.selectedLake);
  const region = useInspectedRegion();
  return sel || lake || !!region;
}
