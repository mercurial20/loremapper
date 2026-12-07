import { useEditor } from '../../../store/editorStore';
import { ALL_TOOLS } from '../../toolDefs';
import { Hint } from '../../controls/controls';
import { useTranslation } from 'react-i18next';
import type { ComponentType } from 'react';
import type { ToolId } from '../../../store/tools';
import { AreaOptions } from './AreaOptions';
import { BuildingOptions } from './BuildingOptions';
import { EraseOptions } from './EraseOptions';
import { FogOptions } from './FogOptions';
import { LabelOptions } from './LabelOptions';
import { LakeOptions } from './LakeOptions';
import { ObjectOptions } from './ObjectOptions';
import { PaintOptions } from './PaintOptions';
import { BorderOptions, RoadOptions } from './PathDefaults';
import { MeasureOptions, PeakOptions } from './PeakOptions';
import { RangeOptions } from './RangeOptions';
import { FlattenOptions, RaiseLowerOptions, SmoothOptions } from './ReliefOptions';
import { RiverOptions } from './RiverOptions';
import { TerritoryOptions } from './TerritoryOptions';

/*
 * The options of the tool in hand: its line of help, and below it the tool's own settings (a
 * tool with much to tell folds its help under its settings itself: see OWN_HELP). Each
 * tool's settings are a component of their own in this folder; a tool with nothing to set has none.
 */
const OPTIONS: Partial<Record<ToolId, ComponentType>> = {
  raise: RaiseLowerOptions,
  lower: RaiseLowerOptions,
  smooth: SmoothOptions,
  flatten: FlattenOptions,
  ridge: RangeOptions,
  paint: PaintOptions,
  erase: EraseOptions,
  fog: FogOptions,
  lake: LakeOptions,
  river: RiverOptions,
  road: RoadOptions,
  border: BorderOptions,
  object: ObjectOptions,
  territory: TerritoryOptions,
  label: LabelOptions,
  peak: PeakOptions,
  measure: MeasureOptions,
  area: AreaOptions,
  building: BuildingOptions,
};

/** The tools whose settings tell the help themselves (folded, under the settings: it is long, and read once). */
const OWN_HELP: ReadonlySet<ToolId> = new Set(['building']);

export function ToolOptions() {
  const { t } = useTranslation();
  const tool = useEditor((s) => s.tool);
  const def = ALL_TOOLS.find((t) => t.id === tool);
  const Options = OPTIONS[tool];
  return (
    <div className="tool-options">
      {def && !OWN_HELP.has(tool) && <Hint>{t(def.help)}</Hint>}
      {Options && <Options />}
    </div>
  );
}
