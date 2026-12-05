import { Download, FolderOpen, Settings2, WandSparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { SystemLayerId } from '../model/types';
import { TASK_TOOLS, UNIVERSAL_TOOLS, taskOf, type TaskId, type ToolId } from '../store/tools';
import { useEditor } from '../store/editorStore';
import { useDoc } from '../store/docStore';
import { useDrawProbes } from '../store/viewInfo';
import { Segmented, Toggle } from './controls/controls';
import { AreasList } from './panels/AreasPanel';
import { LandsList } from './panels/geography/LandsList';
import { LayersPanel } from './panels/layers/LayersPanel';
import { NameGroupsPanel } from './panels/NameStyles';
import { ToolOptions } from './panels/toolOptions/ToolOptions';
import { TASKS, toolDef } from './toolDefs';
import { ViewMenu } from './topbar/ViewMenu';

/**
 * The left side of the editor: a rail with the tools at hand everywhere and the tasks (world,
 * relief, water, climate, countries, names, display), and beside it the open task's panel: its
 * tools, the settings of the tool in hand, what else the task needs, and its layers.
 */

/** Each task's own layers (Display lists all of them). */
const TASK_LAYERS: Record<TaskId, SystemLayerId[] | null> = {
  world: ['terrain'],
  relief: ['terrain', 'peaks'],
  water: ['paths'],
  climate: ['biomes'],
  realms: ['territories', 'roads', 'objects'],
  names: ['labels', 'peaks'],
  show: null,
};

function ToolButton({ id, wide }: { id: ToolId; wide?: boolean }) {
  const { t } = useTranslation();
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const def = toolDef(id);
  const Icon = def.icon;
  if (wide)
    return (
      <button className={'task-tool' + (tool === id ? ' active' : '')} onClick={() => setTool(id)} data-tool={id} title={`${t(def.name)} (${def.key})\n${t(def.help)}`}>
        <Icon width={18} height={18} size={18} />
        <span>{t(def.name)}</span>
        <kbd>{def.key}</kbd>
      </button>
    );
  return (
    <button className={'tool-btn' + (tool === id ? ' active' : '')} onClick={() => setTool(id)} aria-label={t(def.name)} data-tool={id}>
      <Icon width={20} height={20} size={20} />
      <span className="tool-tip">
        <b>{t(def.name)}</b>
        <kbd>{def.key}</kbd>
        <small>{t(def.help)}</small>
      </span>
    </button>
  );
}

export function TaskRail() {
  const { t } = useTranslation();
  const task = useEditor((s) => s.task);
  const open = useEditor((s) => s.taskPanelOpen);
  const setTask = useEditor((s) => s.setTask);
  return (
    <nav className="toolbar task-rail" aria-label={t('Tools')}>
      <div className="tool-group">
        {UNIVERSAL_TOOLS.map((id) => (
          <ToolButton key={id} id={id} />
        ))}
      </div>
      <div className="tool-group tasks">
        {TASKS.map((d) => {
          const Icon = d.icon;
          const on = task === d.id;
          return (
            <button
              key={d.id}
              className={'task-btn' + (on ? ' active' : '') + (on && !open ? ' folded' : '')}
              onClick={() => setTask(d.id)}
              aria-pressed={on}
              data-task={d.id}
              title={`${t(d.name)}\n${t(d.help)}${on && open ? '\n' + t('Click again to fold the panel away') : ''}`}
            >
              <Icon width={19} height={19} size={19} />
              <span>{t(d.name)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="task-part">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function WorldPart() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  return (
    <>
      <div className="task-actions">
        <button className="btn primary" onClick={() => set({ dialog: 'generate' })}>
          <WandSparkles size={15} /> {t('Generate world')}…
        </button>
        <div className="btn-row">
          <button className="btn small" onClick={() => set({ dialog: 'planet' })}>
            <Settings2 size={13} /> {t('Map settings')}
          </button>
          <button className="btn small" onClick={() => set({ dialog: 'projects' })}>
            <FolderOpen size={13} /> {t('All maps')}
          </button>
        </div>
      </div>
      <Part title={t('Detail areas')}>
        <AreasList />
      </Part>
      <Part title={t('Lands & seas')}>
        <LandsList />
      </Part>
    </>
  );
}

function DisplayPart() {
  const { t } = useTranslation();
  const fogPreview = useEditor((s) => s.fogPreview);
  const set = useEditor((s) => s.set);
  const look = useDrawProbes((s) => s.coverSet);
  const current = useDrawProbes((s) => s.waterFlow);
  const tilt = useDrawProbes((s) => s.tilt);
  // (the tilted view is of a detail place being worked in: one on the world's lattice)
  const inside = useEditor((s) => s.insideArea);
  const place = useDoc((s) => (inside ? s.doc.areas[inside] : undefined));
  return (
    <>
      <Toggle label={t('Player view')} checked={!fogPreview} onChange={(v) => set({ fogPreview: !v })} hint={t('Show content hidden by fog (editor only)')} />
      <ViewMenu />
      <Segmented
        label={t('Close-up look')}
        value={look}
        options={[
          { value: 'gouache', label: t('Gouache'), title: t('Trees, ground, roads and other things close up are painted in gouache: leaves in dabs of paint, no outline') },
          { value: 'ink', label: t('Pen and wash'), title: t('Trees, ground, roads and other things close up are drawn the simple way: pale washes under a pen line') },
        ]}
        onChange={(v) => useDrawProbes.setState({ coverSet: v })}
      />
      <Toggle
        label={t('River current')}
        checked={current}
        onChange={(v) => useDrawProbes.setState({ waterFlow: v })}
        hint={t('Close up, a river’s current runs downstream. The map is then drawn again and again while a river is in view.')}
      />
      <Toggle
        label={t('Tilted view (trial)')}
        checked={tilt}
        onChange={(v) => useDrawProbes.setState({ tilt: v })}
        hint={
          place?.lattice
            ? t('The place you are in is seen at a slant, from the south, its relief standing up. A trial, to look at only: the rest of the map is left out, and tools do not follow the slant.')
            : t('Enter a detail place first (its row in the list of areas, on the World tab): the tilted view is of the place you are in.')
        }
      />
      <div className="task-actions">
        <button className="btn primary" onClick={() => set({ dialog: 'export' })}>
          <Download size={15} /> {t('Export')}
        </button>
      </div>
    </>
  );
}

export function TaskPanel() {
  const { t } = useTranslation();
  const task = useEditor((s) => s.task);
  const tool = useEditor((s) => s.tool);
  const def = TASKS.find((d) => d.id === task)!;
  const tools = TASK_TOOLS[task];
  // the settings of the tool in hand: one of this task's, or one at hand everywhere
  const own = taskOf(tool) === task || UNIVERSAL_TOOLS.includes(tool);
  const layers = TASK_LAYERS[task];
  return (
    <aside className="task-panel" aria-label={t(def.name)}>
      <header className="task-head">
        <h2>{t(def.name)}</h2>
      </header>
      <div className="task-scroll">
        {tools.length > 0 && (
          <div className="task-tools">
            {tools.map((id) => (
              <ToolButton key={id} id={id} wide />
            ))}
          </div>
        )}
        {/* (Select and Pan have nothing to set) */}
        {own && tool !== 'select' && tool !== 'pan' && (
          <Part title={t(toolDef(tool).name)}>
            <ToolOptions />
          </Part>
        )}
        {task === 'world' && <WorldPart />}
        {task === 'names' && (
          <Part title={t('Names on the map')}>
            <NameGroupsPanel />
          </Part>
        )}
        {task === 'show' && <DisplayPart />}
        <Part title={layers ? t('Layers') : t('All layers')}>
          <LayersPanel only={layers ?? undefined} reference={task === 'world' || task === 'show'} />
        </Part>
      </div>
    </aside>
  );
}
