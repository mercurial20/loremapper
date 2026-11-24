import { type ReactNode } from 'react';

/** A choice among a few, as a card to press. */
export function Card({ icon, title, children, onClick, on }: { icon: ReactNode; title: string; children: ReactNode; onClick: () => void; on?: boolean }) {
  return (
    <button className={'start-card' + (on ? ' on' : '')} onClick={onClick}>
      <span className="start-icon">{icon}</span>
      <b>{title}</b>
      <small>{children}</small>
    </button>
  );
}
