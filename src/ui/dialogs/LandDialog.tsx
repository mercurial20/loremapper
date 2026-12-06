import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatLength } from '../../core/units';
import { formatBytes } from '../../editor/areas';
import { editor } from '../../editor/Editor';
import { costOf, countsOf, landStyle, planLand, settle } from '../../editor/settleLand';
import { rectKm } from '../../model/areas';
import { DENSITIES, type Density } from '../../model/settleLand';
import { CULTURES, CULTURE_NAMES, FAITHS, FAITH_NAMES, FAITH_OF, type Culture, type Faith } from '../../model/styles';
import { useEditor } from '../../store/editorStore';
import { Segmented, Select } from '../controls/controls';
import { Modal } from './Modal';

/**
 * Confirming a land to settle, drawn with the area tool: how thickly, and what that makes of it
 * (so many towns, villages, castles, monasteries and lone farms, told from the land itself: see
 * model/settleLand.ts), with what it takes, said before anything is built.
 */
export function LandDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const r = useEditor((s) => s.landPending);
  const density = useEditor((s) => s.landDensity);
  const units = useEditor((s) => s.units);
  // (the plan is of the map as it is: its places, its settlements, its marks)
  const culture = useEditor((s) => s.settleCulture);
  const faith = useEditor((s) => s.settleFaith);
  const plan = useMemo(() => (r ? planLand(r, density, landStyle(r, culture, faith)) : null), [r, density, culture, faith]);
  const close = () => set({ dialog: null, landPending: null });
  if (!r || !editor.model) return null;
  const { wKm, hKm } = rectKm(editor.model.geo, r);
  // (the people the land itself makes likeliest, named in the list beside the choice of leaving it to the land)
  const byLand = landStyle(r, 'auto', 'auto').culture;
  const n = plan ? countsOf(plan) : null;
  const cost = plan ? costOf(plan) : null;
  const marked = plan?.settled.filter((o) => o.mark) ?? [];
  const labels: Record<Density, string> = { sparse: t('Thinly'), usual: t('As usual'), dense: t('Thickly') };
  const about: Record<Density, string> = {
    sparse: t('A frontier, a land newly taken: a village to some 20 km² of good land.'),
    usual: t('As England was settled when Domesday Book was made: a village to some 10 km² of good land, a market town to two dozen villages.'),
    dense: t('A crowded old land, as the country about Paris in 1300: a village to some 6 km² of good land.'),
  };
  const go = () => {
    close();
    void settle(r, density);
  };
  const time = (sec: number) => (sec < 90 ? t('about {n} s', { n: Math.max(5, Math.round(sec / 5) * 5) }) : t('about {n} min', { n: Math.round(sec / 60) }));
  return (
    <Modal
      title={t('Settle the land')}
      onClose={close}
      footer={
        <div className="btn-row end">
          <button className="btn" onClick={close}>
            {t('Cancel')}
          </button>
          <button className="btn primary" onClick={go} disabled={!plan?.settled.length}>
            {t('Settle')}
          </button>
        </div>
      }
    >
      <Segmented label={t('How thickly')} value={density} options={DENSITIES.map((d) => ({ value: d, label: labels[d] }))} onChange={(d) => set({ landDensity: d })} />
      <p className="muted">{about[density]}</p>
      <Select<Culture | 'auto'>
        label={t('People')}
        value={culture}
        options={[{ value: 'auto', label: t('By its land: {name}', { name: t(CULTURE_NAMES[byLand]) }) }, ...CULTURES.map((c) => ({ value: c, label: t(CULTURE_NAMES[c]) }))]}
        onChange={(c) => set({ settleCulture: c })}
      />
      <Select<Faith | 'auto'>
        label={t('Faith')}
        value={faith}
        options={[{ value: 'auto', label: t('By its people: {name}', { name: t(FAITH_NAMES[FAITH_OF[culture === 'auto' ? byLand : culture]]) }) }, ...FAITHS.map((f) => ({ value: f, label: t(FAITH_NAMES[f]) }))]}
        onChange={(f) => set({ settleFaith: f })}
      />
      <p className="muted">{t('A land belongs to one people: all its towns and villages are built as that people builds and keep its faith. Nomads pitch camps and keep no castles; an abbey stands only where the faith has one.')}</p>
      <div className="planet-stats">
        <div>
          <span>{t('Size')}</span>
          <b>
            {formatLength(wKm, units)} × {formatLength(hKm, units)}
          </b>
        </div>
        {plan && n && cost && (
          <>
            <div>
              <span>{t('Dry land')}</span>
              <b>{t('{land} km², worth {good} km² of good land', { land: Math.round(plan.landKm2), good: Math.round(plan.goodKm2) })}</b>
            </div>
            <div>
              <span>{t('Towns')}</span>
              <b>{n.cities ? t('{n}, of them a city', { n: n.town }) : n.town}</b>
            </div>
            <div>
              <span>{t('Villages')}</span>
              <b>{n.village}</b>
            </div>
            <div>
              <span>{t('Castles')}</span>
              <b>{n.castle}</b>
            </div>
            <div>
              <span>{t('Monasteries')}</span>
              <b>{n.monastery}</b>
            </div>
            <div>
              <span>{t('Lone farms')}</span>
              <b>{n.farm}</b>
            </div>
            <div>
              <span>{t('It takes')}</span>
              <b>{t('{time}, some {memory} of memory', { time: time(cost.seconds), memory: formatBytes(cost.bytes) })}</b>
            </div>
          </>
        )}
      </div>
      {plan && !plan.settled.length && <p className="error-text">{t('No one would settle here: there is no dry level land that bears anything, or it is settled already.')}</p>}
      {plan?.capped && <p className="error-text">{t('This land has room for more than is made at once: the best of it is settled now. Settle the rest part by part.')}</p>}
      {marked.length > 0 && <p className="muted">{t('Marked on the map and built where they are marked, under their names: {list}. Their marks are taken off the map: the settlements show their own.', { list: marked.map((o) => o.name).join(', ') })}</p>}
      <p className="muted">{t('Each settlement is given a detail place of its own and built there as one generated by hand: all of it can be changed afterwards. What stands on the map already is kept and counted. The work can be stopped; one Undo takes all of it away.')}</p>
    </Modal>
  );
}
