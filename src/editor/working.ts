import { useEditor } from '../store/editorStore';

/*
 * Long work that holds the page (a town planned, a land settled): shown as busy from its first
 * step to its end, one piece at a time, and called off where it can be.
 */

/** A step of a long piece of work shown to the user (see the store's `busy`), and the screen given a moment to show it: the work that follows holds the page. */
export async function shown(step: string): Promise<void> {
  useEditor.getState().set({ busy: step });
  await new Promise((done) => setTimeout(done, 24));
}

/** How many pieces of work are holding the page: the user's clicks on what would begin another are not taken while one is (see `working`). */
let held = 0;

/** Work that holds the page, shown as busy from its first step to its end: none other is begun meanwhile (a second click on Generate, half a minute on, made a second town). Returns `idle` where work is going on already. */
export async function working<T>(idle: T, work: () => Promise<T>): Promise<T> {
  if (held) return idle;
  held++;
  try {
    return await work();
  } finally {
    held--;
    useEditor.getState().set({ busy: null, busyCancel: null });
  }
}

/** Whether a piece of work is holding the page now. */
export const atWork = (): boolean => held > 0;

/**
 * A way to call work off between its steps: the busy sign is given its Cancel, and `stopped`
 * tells whether it was pressed. What was made before it is kept.
 */
export function stoppable(): { stopped(): boolean } {
  let stop = false;
  useEditor.getState().set({ busyCancel: () => (stop = true) });
  return { stopped: () => stop };
}
