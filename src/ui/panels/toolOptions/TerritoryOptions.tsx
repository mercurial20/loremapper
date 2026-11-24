import { TERRITORY_TYPES, TERRITORY_TYPE_LABELS, type BorderStyle, type TerritoryType } from '../../../model/types';
import { useEditor } from '../../../store/editorStore';
import { ColorField, Hint, Segmented, Select, Toggle } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { SWATCHES } from '../swatches';

/** The Territory tool: drawn or filled between borders, its type, colour and border. */
export function TerritoryOptions() {
  const { t } = useTranslation();
  const st = useEditor();
  return (
    <>
      <Segmented<'draw' | 'fill'>
        label={t('Make a territory')}
        value={st.territoryDefaults.method}
        onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, method: v } })}
        options={[
          { value: 'draw', label: t('Draw'), title: t('Draw the outline yourself') },
          { value: 'fill', label: t('Fill between borders'), title: t('Click land: it becomes a realm as far as the borders and the shore') },
        ]}
      />
      {st.territoryDefaults.method === 'fill' && <Hint>{t('Click land: it is filled as far as the borders around it and the shore. Move a border after, and the realms on both sides follow it.')}</Hint>}
      <Select<TerritoryType>
        label={t('Type')}
        value={st.territoryDefaults.type}
        options={TERRITORY_TYPES.map((x) => ({ value: x, label: t(TERRITORY_TYPE_LABELS[x]) }))}
        onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, type: v } })}
      />
      <ColorField label={t('Colour')} value={st.territoryDefaults.color} swatches={SWATCHES} onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, color: v } })} />
      {st.territoryDefaults.method === 'draw' && (
        <Select<BorderStyle>
          label={t('Border')}
          value={st.territoryDefaults.borderStyle}
          options={[
            { value: 'dashed', label: t('Dashed') },
            { value: 'solid', label: t('Solid') },
            { value: 'dotted', label: t('Dotted') },
            { value: 'double', label: t('Double') },
          ]}
          onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, borderStyle: v } })}
        />
      )}
      <Toggle label={t('Add to the selected realm')} checked={st.territoryDefaults.piece} onChange={(v) => st.set({ territoryDefaults: { ...st.territoryDefaults, piece: v } })} />
      {st.territoryDefaults.piece && <Hint>{t('What you draw becomes one more piece of the selected territory’s realm, an island of it for one: the same name and colours.')}</Hint>}
    </>
  );
}
