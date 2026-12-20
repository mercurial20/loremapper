import { ChevronDown, ChevronRight, Download, Settings2, WandSparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { SystemLayerId } from '../model/types';
import { LIGHT_WORLD, offered } from '../store/light';
import { TASK_TOOLS, UNIVERSAL_TOOLS, type TaskId, type ToolId } from '../store/tools';
import { useDevice } from './useDevice';
import { useEditor } from '../store/editorStore';
import { CACHE_SIZES } from '../terrain/detailCache';
import { useDrawProbes } from '../store/viewInfo';
import { Segmented, Toggle } from './controls/controls';
import { PlacesBack, PlacesBrowser } from './panels/AreasPanel';
import { LandsList } from './panels/geography/LandsList';
import { LayersPanel } from './panels/layers/LayersPanel';
import { NameGroupsPanel } from './panels/NameStyles';
import { ToolOptions } from './panels/toolOptions/ToolOptions';
import { TASKS, toolDef } from './toolDefs';
import { PanelFold } from './PanelFold';
import { ViewMenu } from './topbar/ViewMenu';

/**
 * The left side of the editor: a rail with the tools at hand everywhere and the tasks (world,
 * relief, water, climate, countries, places, names, display), and beside it the open task's
 * panel: its tools, the settings of the tool in hand, what else the task needs, and its layers.
 * A task holds one kind of work: the world is generated and measured in World, and what is made
 * in fine detail (places, their buildings and streets) is in Places.
 */

/** Each task's own layers (Display lists all of them). */
const TASK_LAYERS: Record<TaskId, SystemLayerId[] | null> = {
  world: ['terrain'],
  relief: ['terrain', 'peaks'],
  water: ['paths'],
  climate: ['biomes'],
  realms: ['territories', 'roads', 'objects'],
  places: ['roads', 'objects'],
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
  const light = useDevice().size === 'narrow';
  return (
    <nav className="toolbar task-rail" aria-label={t('Tools')}>
      <div className="tool-group">
        {UNIVERSAL_TOOLS.map((id) => (
          <ToolButton key={id} id={id} />
        ))}
      </div>
      <div className="tool-group tasks">
        {offered(TASKS, TASKS.filter((d) => LIGHT_WORLD.tasks.includes(d.id)), light).map((d) => {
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

/** A part of the panel that is folded until asked for: what a task needs now and then, not at every step. */
function FoldedPart({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="task-part">
      <button className="task-fold" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <h3>{title}</h3>
      </button>
      {open && children}
    </section>
  );
}

/** What is done to the world as a whole: the head of the World task, above all else in it. */
function WorldActions() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  return (
    <div className="task-actions">
      <button className="btn primary" onClick={() => set({ dialog: 'generate' })}>
        <WandSparkles size={15} /> {t('Generate world')}…
      </button>
      <button className="btn small" onClick={() => set({ dialog: 'planet' })}>
        <Settings2 size={13} /> {t('Map settings')}
      </button>
    </div>
  );
}

function DisplayPart() {
  const { t } = useTranslation();
  const fogPreview = useEditor((s) => s.fogPreview);
  const set = useEditor((s) => s.set);
  const look = useDrawProbes((s) => s.coverSet);
  const cacheMiB = useDrawProbes((s) => s.cacheMiB);
  const current = useDrawProbes((s) => s.waterFlow);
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
      <Segmented
        label={t('Detail cache (MiB)')}
        value={String(cacheMiB)}
        options={CACHE_SIZES.map((size) => ({ value: String(size), label: String(size), title: t('Limits cached detail tiles. The open map, current view and undo history use additional memory.') }))}
        onChange={(v) => useDrawProbes.setState({ cacheMiB: Number(v) })}
      />
      <Toggle
        label={t('River current')}
        checked={current}
        onChange={(v) => useDrawProbes.setState({ waterFlow: v })}
        hint={t('Close up, a river’s current runs downstream. The map is then drawn again and again while a river is in view.')}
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
  const light = useDevice().size === 'narrow';
  const tools = offered(TASK_TOOLS[task], LIGHT_WORLD.tools, light);
  // the settings of the tool in hand: one of this task's, or one at hand everywhere
  const own = tools.includes(tool) || UNIVERSAL_TOOLS.includes(tool);
  const layers = TASK_LAYERS[task];
  // Places shows one thing under its tools: with one of them in hand, that tool's settings (the
  // list folded into a line that brings it back); else the list of places
  const placeTool = task === 'places' && tools.includes(tool);
  const layersPanel = <LayersPanel only={layers ?? undefined} reference={task === 'world' || task === 'show'} />;
  return (
    <aside className="task-panel" aria-label={t(def.name)}>
      <header className="task-head">
        <h2>{t(def.name)}</h2>
        <PanelFold onFold={() => useEditor.getState().set({ taskPanelOpen: false })} />
      </header>
      <div className="task-scroll">
        {task === 'world' && <WorldActions />}
        {tools.length > 0 && (
          <div className="task-tools">
            {tools.map((id) => (
              <ToolButton key={id} id={id} wide />
            ))}
          </div>
        )}
        {light && tools.length < TASK_TOOLS[task].length && <p className="hint light-note">{t('Buildings, walls and new places are made on a tablet or a computer: this screen is too small for them.')}</p>}
        {placeTool && <PlacesBack />}
        {/* (Select and Pan have nothing to set) */}
        {own && tool !== 'select' && tool !== 'pan' && (
          <Part title={t(toolDef(tool).name)}>
            <ToolOptions />
          </Part>
        )}
        {task === 'world' && (
          <Part title={t('Lands & seas')}>
            <LandsList />
          </Part>
        )}
        {task === 'places' && !placeTool && (
          <Part title={t('Places')}>
            <PlacesBrowser />
          </Part>
        )}
        {task === 'names' && (
          <Part title={t('Names on the map')}>
            <NameGroupsPanel />
          </Part>
        )}
        {task === 'show' && <DisplayPart />}
        {task === 'places' ? <FoldedPart title={t('Layers')}>{layersPanel}</FoldedPart> : <Part title={layers ? t('Layers') : t('All layers')}>{layersPanel}</Part>}
      </div>
    </aside>
  );
}
