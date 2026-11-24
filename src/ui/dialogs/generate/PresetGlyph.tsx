import type { Surface } from '../../../terrain/generators/contract';
import type { Blob } from './presets';

/** A kind of world as a small sign: its lands (and inner seas) as blobs; a frame for land added in view. */
export function PresetGlyph({ blobs, view, surface }: { blobs: Blob[]; view?: boolean; surface?: Surface }) {
  return (
    <svg className={'preset-glyph' + (surface ? ' ' + surface : '')} viewBox="0 0 100 50" aria-hidden>
      <rect width="100" height="50" rx="4" className={surface ? 'ground' : 'sea'} />
      {blobs.map(([cx, cy, rx, ry, sea], i) => (
        <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={ry} className={sea ? 'sea' : 'land'} />
      ))}
      {view && <rect x="12" y="6" width="76" height="38" rx="3" className="frame" />}
    </svg>
  );
}
