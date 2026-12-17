import { useState, type ReactNode } from 'react';
import { session } from '../../editor/drawn/session';
import { useDrawn } from '../../store/drawn';

export function Part({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="task-part">
      <h3 className={action ? 'dm-head' : undefined}>
        {title}
        {action}
      </h3>
      {children}
    </section>
  );
}

/** A grid of drawings to choose one of. */
export function ArtGrid({ items, value, onPick }: { items: { id: string; title: string }[]; value: string | null; onPick: (id: string) => void }) {
  useDrawn((s) => s.packs);
  return (
    <div className="dm-art">
      {items.map((i) => {
        const url = session.artUrl(i.id);
        return (
          <button key={i.id} className={value === i.id ? 'on' : ''} onClick={() => onPick(i.id)} title={i.title} aria-label={i.title}>
            {url && <img src={url} alt="" loading="lazy" draggable={false} />}
          </button>
        );
      })}
    </div>
  );
}

/** A button that asks for a file. */
export function FileButton({ children, accept, onFile, className = 'btn small', title }: { children: ReactNode; accept: string; onFile: (f: File) => void; className?: string; title?: string }) {
  const [key, setKey] = useState(0);
  return (
    <label className={className + ' dm-file'} title={title}>
      {children}
      <input
        key={key}
        type="file"
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          setKey(key + 1);
          if (f) onFile(f);
        }}
      />
    </label>
  );
}
