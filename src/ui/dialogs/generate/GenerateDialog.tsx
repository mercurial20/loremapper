import { useTranslation } from 'react-i18next';
import { generateWorld, isWhole } from '../../../editor/generation/generateWorld';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { Modal } from '../Modal';
import { AdvancedSettings } from './AdvancedSettings';
import { ClimateZoneChoice } from './ClimateZoneChoice';
import { GenerateFooter } from './GenerateFooter';
import { GeneratorChoice } from './GeneratorChoice';
import { PresetPicker } from './PresetPicker';
import { PreviewPane } from './PreviewPane';
import { REALISM, type Preset } from './presets';
import { RealismChoice } from './RealismChoice';
import { useGeneratorSays } from './useGeneratorSays';
import { useWorldChoices } from './useWorldChoices';
import { useWorldPreview } from './useWorldPreview';

/*
 * The Generate dialog: the map maker chooses a generator, a kind of world and its settings, sees
 * what they come to, and has the world made.
 *
 *   presets.ts            the kinds of world, the levels of realism, the climate belts (data)
 *   useWorldChoices.ts    what is chosen, and how it is set
 *   useWorldPreview.ts    the small pictures of worlds
 *   useGeneratorSays.ts   what the chosen generator says of the map asked for
 *   the rest              one part of the dialog each
 *
 * This file only puts the parts together.
 */
export function GenerateDialog() {
  const { t } = useTranslation();
  const setEditor = useEditor((s) => s.set);
  const planet = useDoc((s) => s.meta?.planet);
  const choices = useWorldChoices(planet);
  const { settings, set, preset, map } = choices;
  const preview = useWorldPreview(settings.generator, choices.previewOptions);
  const says = useGeneratorSays(choices.chosen, settings.seed);

  const close = () => setEditor({ dialog: null });
  const choosePreset = (p: Preset) => {
    choices.choosePreset(p);
    preview.clearVariants();
  };
  const generate = () => {
    const options = choices.options(settings.seed);
    close();
    void generateWorld(options);
  };

  const level = REALISM.find((x) => x.value === settings.realism)!;
  const time = says.timeAt(settings.realism);
  // (a new world takes away what is drawn on the old land: said before it is asked for, where there is any)
  const drawn = useDoc((s) => Object.keys(s.doc.paths).length + Object.keys(s.doc.objects).length + Object.keys(s.doc.areas).length + Object.keys(s.doc.territories).length + Object.keys(s.doc.labels).length > 0);
  const clears = drawn && isWhole(choices.options(settings.seed));
  const footHint = (says.byRealism.applies ? t('{level}: {time} · you can undo it', { level: t(level.label), time }) : t('{time} · you can undo it', { time })) + (clears ? ` · ${t('what is drawn on the old land goes with it')}` : '');
  const aspect = map.flat && planet ? `${planet.gridWidth} / ${planet.gridHeight}` : '2 / 1';

  return (
    <Modal title={t('Generate world')} wide onClose={close} footer={<GenerateFooter time={footHint} onCancel={close} onGenerate={generate} />}>
      <div className="gen-layout">
        <div className="gen-left">
          <GeneratorChoice value={settings.generator} onChange={(id) => set('generator', id)} offers={says.offers} />
          <PresetPicker map={map} chosen={preset} onChoose={choosePreset} />
          {map.flat && <ClimateZoneChoice value={settings.climateLat} onChange={(lat) => set('climateLat', lat)} />}
          <RealismChoice value={settings.realism} onChange={(r) => set('realism', r)} says={says} />
        </div>
        <PreviewPane preset={preset} image={preview.image} busy={preview.busy} aspect={aspect} seed={settings.seed} onSeed={(seed) => set('seed', seed)} variants={preview.variants} onVariants={() => preview.showVariants(choices.options)} />
      </div>
      <AdvancedSettings choices={choices} info={says.info} planet={planet} />
    </Modal>
  );
}
