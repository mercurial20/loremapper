import { useEffect } from 'react';
import { useEditor } from '../store/editorStore';

/** What the editor has just said: it goes out by itself. */
export function Toast() {
  const toast = useEditor((s) => s.toast);
  const set = useEditor((s) => s.set);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => set({ toast: null }), toast.kind === 'error' ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [toast, set]);
  if (!toast) return null;
  return (
    <div className={'toast ' + toast.kind} role="status" key={toast.id}>
      {toast.text}
    </div>
  );
}
