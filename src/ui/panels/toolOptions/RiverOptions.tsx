import { brushGroupOf, useEditor } from '../../../store/editorStore';
import { SourceControls } from '../SourceControls';
import { AlphaBadge, Hint, Segmented, Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { BrushControls } from './BrushControls';
import { PathDefaults } from './PathDefaults';

/** The River tool: drawn by hand (or painted) or left to run from a source. */
export function RiverOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  const group = brushGroupOf('river');
  return (
    <>
      <Segmented
        label={t('Make a river')}
        value={st.riverMode === 'source' ? 'source' : 'path'}
        onChange={(v) => st.set({ riverMode: v })}
        options={[
          { value: 'path', label: t('Draw'), title: t('Draw the river where you want it') },
          {
            value: 'source',
            label: (
              <>
                {t('From a source')}
                <AlphaBadge tip={t('A new tool that is still being tested: it may work unstably or not quite right.')} />
              </>
            ),
            title: t('Place a source and let its water find the way: rivers and lakes follow the land'),
          },
        ]}
      />
      <Hint>
        {t('Zoom in to see the banks. Point at the water to read its depth and speed. Water updates automatically after you reshape the ground.')}
      </Hint>
      {st.riverMode === 'source' && <SourceControls />}
      {st.riverMode !== 'source' && (
        <>
          <Hint>{t('End a river at the sea, a lake or another river and it joins it: the mouth opens into the water. A river keeps its width below the rivers that join it, unless you set it to widen in its panel. Drawn from the mouth upstream, it is turned around.')}</Hint>
          <Toggle
            label={t('Follow the land')}
            checked={st.riverFollow}
            onChange={(v) => st.set({ riverFollow: v, riverCarve: v ? false : st.riverCarve })}
            hint={t('Between the points you click, the river finds its way down the valleys, as water would, and climbs as little as it can. Off, it runs straight from point to point.')}
          />
          <Toggle
            label={t('Carve a valley')}
            checked={st.riverCarve}
            onChange={(v) => st.set({ riverCarve: v, riverFollow: !v })}
            hint={t('The river cuts its bed until it runs downhill all the way to its mouth; valley sides settle to the slopes of the hills around, and lowland rivers get a floodplain. One undo removes it with the river.')}
          />
        </>
      )}
      {group && <BrushControls group={group} />}
      {st.riverMode === 'path' && <PathDefaults tool="river" />}
    </>
  );
}
