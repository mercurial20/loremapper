import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A button in the bar and what drops from it. */
/** With `closeOnPick` it closes when a button or a link in it is pressed (a field or a list in it leaves it open). */
export function Popover({
  button,
  children,
  align = 'left',
  closeOnPick = false,
}: {
  button: (open: boolean, toggle: () => void) => ReactNode;
  children: ReactNode;
  align?: 'left' | 'right';
  closeOnPick?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [open]);
  return (
    <div className="popover-anchor" ref={ref}>
      {button(open, () => setOpen(!open))}
      {open && (
        <div className={'popover ' + align} onClick={closeOnPick ? (e) => (e.target as HTMLElement).closest('button, a') && setOpen(false) : undefined}>
          {children}
        </div>
      )}
    </div>
  );
}
