import { Link2, Unlink } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { updateFeature } from '../../../editor/commands';
import type { MapLabel } from '../../../model/types';
import { labelGroup, labelOwn, labelStyle } from '../../../model/names';
import { labelResetPatch, labelStylePatch } from '../../../editor/names';
import { ItemNameStyle } from '../NameStyles';
import { useDoc } from '../../../store/docStore';
import { useEditor } from '../../../store/editorStore';
import { NumberField, Slider, TextField } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import { Actions } from './Actions';
import { longSide } from './shared';

/** A name on the map: its text, its rotation, letter spacing and opacity; a name that follows a land or a water can be unlinked from it. */
export function LabelInspector({ l }: { l: MapLabel }) {
  const { t } = useTranslation();
  const focus = useEditor((s) => s.focusLabel);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus !== l.id) return;
    useEditor.getState().set({ focusLabel: null });
    // defer past the pointer event that created the label
    setTimeout(() => {
      ref.current?.focus();
      ref.current?.select();
    }, 0);
  }, [focus, l.id]);
  const upd = (patch: Partial<MapLabel>, key: string) => updateFeature('label', l.id, patch, t('Edit label'), `${key}:${l.id}`);
  const doc = useDoc((s) => s.doc);
  const own = labelOwn(l);
  return (
    <>
      {l.anchor && (
        <div className="linked-note">
          <Link2 size={14} />
          <span>{l.anchor.land ? t('Names this land: it goes with it.') : t('Names this water: it goes with it.')} {l.anchor.syncText ? t('The text follows its name.') : ''}</span>
          <button className="btn small" onClick={() => updateFeature('label', l.id, { anchor: undefined }, t('Unlink label'))} title={t('Make it a free label that stays even if the land or water is gone')}>
            <Unlink size={13} /> {t('Unlink')}
          </button>
        </div>
      )}
      <TextField label={t('Text')} value={l.text} multiline ref={ref} onChange={(v) => upd(l.anchor?.syncText ? { text: v, anchor: { ...l.anchor, syncText: false } } : { text: v }, 'text')} />
      <ItemNameStyle
        group={labelGroup(doc, l).id}
        onGroup={(id) => upd({ group: id }, 'group')}
        style={labelStyle(doc, l, longSide())}
        own={own}
        onSet={(k, v) => upd(labelStylePatch(l, k, v), 'ls-' + k)}
        onReset={(k) => upd(labelResetPatch(l, [k]), 'ls-' + k)}
        onResetAll={() => upd(labelResetPatch(l), 'ls-all')}
        sample={l.text}
      />
      <div className="grid2">
        <NumberField label={t('Rotation')} value={l.rotation} suffix="°" step={5} onChange={(v) => upd({ rotation: v }, 'rot')} />
        <NumberField label={t('Spacing')} value={Math.round(l.letterSpacing * 100)} suffix="%" step={2} onChange={(v) => upd({ letterSpacing: v / 100 }, 'ls')} />
      </div>
      <Slider label={t('Curve')} value={l.curve} min={-1} max={1} step={0.02} onChange={(v) => upd({ curve: Math.abs(v) < 0.03 ? 0 : v }, 'curve')} format={(v) => (v === 0 ? t('straight') : `${Math.round(v * 100)}%`)} />
      <Slider label={t('Opacity')} value={l.opacity} min={0} max={1} onChange={(v) => upd({ opacity: v }, 'opacity')} format={(v) => `${Math.round(v * 100)}%`} />
      <Actions locked={l.locked} hidden={l.hidden} onLock={() => upd({ locked: !l.locked }, 'lock')} onHide={() => upd({ hidden: !l.hidden }, 'hide')} />
    </>
  );
}
