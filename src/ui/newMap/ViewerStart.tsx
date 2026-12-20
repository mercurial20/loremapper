import { Castle, Map as Upload, WandSparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { defaultPlanet } from '../../core/planet';
import { editor } from '../../editor/Editor';
import { importProject } from '../../editor/export/projectFile';
import { generateWorld } from '../../editor/generation/generateWorld';
import { useEditor } from '../../store/editorStore';
import { WorldPicker } from '../WorldPicker';
import { useTranslation } from 'react-i18next';
import { Card } from './Card';

/**
 * The viewer with nothing to look at yet. Maps live in the browser that made
 * them, so offer something to explore instead.
 */
export function ViewerStart() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const notify = useEditor((s) => s.notify);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [worlds, setWorlds] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const run = async (fn: () => Promise<void>) => {
    setWorking(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      set({ busy: null });
      setWorking(false);
    }
  };
  if (worlds) return <WorldPicker onBack={() => setWorlds(false)} sample />;
  return (
    <div className="new-map">
      <p className="hint">
        {t('Maps are saved in the browser where they were made, so maps from your other devices aren’t here. This is the viewer: explore a map here. Your own maps are made in the editor, on a computer, a tablet or a phone.')}
      </p>
      <div className="start-cards two">
        <Card icon={<Castle size={22} />} title={t('Explore a built-in world')} onClick={() => setWorlds(true)}>
          {t('An inland sea, a walled isle, an archipelago and more.')}
        </Card>
        <Card
          icon={<WandSparkles size={22} />}
          title={t('Explore a sample world')}
          onClick={() =>
            void run(async () => {
              await editor.createMap(t('Sample world'), defaultPlanet('standard'), { start: 'generate' });
              await generateWorld(
                { type: 'continents', template: 'none', realism: 'easy', seed: 4242, landFraction: 0.29, mountains: 0.75, roughness: 0.35, warmth: 0, wetness: 0, biomes: true, rivers: 'normal', settlements: true, region: 'world' },
                { sample: true },
              );
            })
          }
        >
          {t('A generated planet with rivers, biomes and towns.')}
        </Card>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="new-map-foot">
        <button className="btn ghost small" onClick={() => fileRef.current?.click()} disabled={working}>
          <Upload size={13} /> {t('Open a .loremap file…')}
        </button>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".loremap,.fantasymap,.zip"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              await importProject(f);
              set({ welcome: false });
            } catch (err) {
              notify(t('Could not open the file: {error}', { error: err instanceof Error ? err.message : String(err) }), 'error');
            }
          }}
        />
      </div>
    </div>
  );
}
