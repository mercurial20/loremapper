import { afterEach, describe, expect, it, vi } from 'vitest';
import { history } from '../model/history';
import { emptyDocument } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { riverScene } from '../terrain/riverFixtures';
import { editor } from './Editor';
import { addSource, rerunAllSources, setSourceWidth } from './sources';

vi.mock('./Editor', () => ({ editor: { model: null } }));

afterEach(() => {
  history.clear();
  useDoc.setState({ doc: emptyDocument(), meta: null });
  useEditor.setState({ sourceWidthM: null });
  editor.model = null;
});

describe('physical widths of sources', () => {
  it.each([1, 2] as const)('makes a physical river on C%i and keeps manual width through a rerun', (scene) => {
    const { model, at } = riverScene(scene);
    editor.model = model;
    const id = addSource(at, 100)!;
    const paths = useDoc.getState().doc.paths;
    const main = Object.values(paths).find((p) => p.flow)!;
    expect(useDoc.getState().doc.sources[id].widthM).toBeNull();
    expect(main.physicalWidth).toBe(true);
    expect(main.width * model.geo.kmPerCellY * 1000).toBeCloseTo(4.5 * Math.sqrt(Math.max(...main.flow!)), 10);
    expect(main.width).toBeLessThan(0.25);

    setSourceWidth(id, 600);
    const changed = useDoc.getState().doc.paths[main.id];
    expect(changed.points).toBe(main.points);
    expect(changed.width * model.geo.kmPerCellY * 1000).toBeCloseTo(600, 10);
    history.undo();
    expect(useDoc.getState().doc.paths).toBe(paths);
    expect(useDoc.getState().doc.sources[id].widthM).toBeNull();
    history.redo();
    rerunAllSources();
    expect(useDoc.getState().doc.sources[id].widthM).toBe(600);
    for (const p of Object.values(useDoc.getState().doc.paths)) if (p.flow) expect(p.width * model.geo.kmPerCellY * 1000).toBeCloseTo(600, 10);
  });
});
