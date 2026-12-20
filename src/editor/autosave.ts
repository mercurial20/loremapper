import { outOfRoom } from '../persistence/db';
import { putProjectRecord, saveDirtyTiles } from '../persistence/projects';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { areaLands } from './areaLands';
import { renderThumbnail } from './export/image';
import type { OpenMap } from './mapLayers';
import { t } from '../i18n';

const SAVE_DELAY = 900;

/** The open map kept in the browser: a moment after each change, and at once when asked. One save runs at a time. */
export class Autosave {
  private timer = 0;
  private saving: Promise<void> | null = null;
  private resaveRequested = false;
  private thumbAt = 0;

  private map: OpenMap;

  constructor(map: OpenMap) {
    this.map = map;
  }

  schedule() {
    useEditor.getState().set({ saveStatus: 'pending' });
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.now(), SAVE_DELAY);
  }

  async now(): Promise<void> {
    clearTimeout(this.timer);
    if (this.saving) {
      this.resaveRequested = true;
      return this.saving;
    }
    const model = this.map.model;
    const { meta, doc } = useDoc.getState();
    if (!model || !meta) return;
    const dirty =
      useEditor.getState().saveStatus === 'pending' || model.persistReset.size > 0 || Object.values(model.persistDirty).some((s) => s.size > 0) || areaLands.dirty();
    if (!dirty) return;
    useEditor.getState().set({ saveStatus: 'saving' });
    this.saving = (async () => {
      try {
        let thumb: Blob | undefined;
        if (Date.now() - this.thumbAt > 20000 && this.map.renderer) {
          this.thumbAt = Date.now();
          thumb = (await renderThumbnail().catch(() => null)) ?? undefined;
        }
        await putProjectRecord({ ...meta, updatedAt: Date.now() }, doc, model, thumb);
        await saveDirtyTiles(meta.id, model);
        await areaLands.save(meta.id);
        useEditor.getState().set({ saveStatus: 'saved', lastSavedAt: Date.now() });
      } catch (e) {
        console.error(e);
        useEditor.getState().set({ saveStatus: 'error' });
        useEditor.getState().notify(outOfRoom(e) ? t('The browser has no room left to save this map. Export it to a file now, then delete maps you no longer need.') : t('Saving failed: {error}', { error: e instanceof Error ? e.message : String(e) }), 'error');
      } finally {
        this.saving = null;
      }
    })();
    await this.saving;
    if (this.resaveRequested) {
      this.resaveRequested = false;
      await this.now();
    }
  }
}
