import { LITTLE_MEMORY } from '../device';

export interface HistoryEntry {
  label: string;
  undo(): void;
  redo(): void;
  /** Rough memory cost in bytes, used to bound the stack. */
  cost?: number;
  /** Entries with the same merge key, committed close together, coalesce. */
  mergeKey?: string;
  time?: number;
  /** Take the state as it is now for what redo brings back (after a change that follows from this one). */
  refresh?(): void;
  /** Fold a newer entry into this one (when merge keys match). */
  merge?(next: HistoryEntry): void;
}

type Listener = (action: 'push' | 'undo' | 'redo' | 'clear') => void;

const MAX_ENTRIES = 120;
/** What the undo steps may take together, bytes; on a phone or a tablet less (see device.ts). */
const MAX_COST = (LITTLE_MEMORY ? 120 : 400) * 1024 * 1024;
const MERGE_WINDOW_MS = 1200;

/** Linear undo/redo stack shared by raster and vector edits. */
export class History {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private listeners = new Set<Listener>();

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(action: Parameters<Listener>[0]) {
    for (const fn of this.listeners) fn(action);
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }
  get undoLabel() {
    return this.undoStack.at(-1)?.label ?? '';
  }
  get redoLabel() {
    return this.redoStack.at(-1)?.label ?? '';
  }

  push(entry: HistoryEntry) {
    entry.time = performance.now();
    const top = this.undoStack.at(-1);
    if (
      top &&
      entry.mergeKey &&
      top.mergeKey === entry.mergeKey &&
      top.merge &&
      entry.time - (top.time ?? 0) < MERGE_WINDOW_MS
    ) {
      top.merge(entry);
      top.time = entry.time;
    } else {
      this.undoStack.push(entry);
    }
    this.redoStack = [];
    this.trim();
    this.emit('push');
  }

  /** How many steps can be undone now. */
  get depth(): number {
    return this.undoStack.length;
  }

  /**
   * The last `n` steps made one, under a name of its own: undone together (the last first), done
   * again together (the first first). For one act that is made of steps of different kinds (a
   * village generated: its streets and houses a step of the document, its fields a step of the
   * place's land).
   */
  joinTop(n: number, label: string) {
    if (n < 2 || this.undoStack.length < n) return;
    const parts = this.undoStack.splice(this.undoStack.length - n, n);
    this.undoStack.push({
      label,
      cost: parts.reduce((s, e) => s + (e.cost ?? 0), 0),
      undo: () => {
        for (const e of parts.slice().reverse()) e.undo();
      },
      redo: () => {
        for (const e of parts) e.redo();
      },
    });
    this.emit('push');
  }

  /** The last step takes in what has changed since it was made. */
  refreshTop() {
    this.undoStack.at(-1)?.refresh?.();
  }

  private trim() {
    let cost = this.undoStack.reduce((s, e) => s + (e.cost ?? 0), 0);
    while (this.undoStack.length > MAX_ENTRIES || (cost > MAX_COST && this.undoStack.length > 1)) {
      const e = this.undoStack.shift()!;
      cost -= e.cost ?? 0;
    }
  }

  undo() {
    const e = this.undoStack.pop();
    if (!e) return;
    e.undo();
    this.redoStack.push(e);
    this.emit('undo');
  }

  redo() {
    const e = this.redoStack.pop();
    if (!e) return;
    e.redo();
    this.undoStack.push(e);
    this.emit('redo');
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
    this.emit('clear');
  }
}

export const history = new History();
