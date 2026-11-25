import { Ellipsis, ImagePlus, Pencil, RotateCcw, Trash2, Eye } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ACCEPTED_TYPES, assetLibrary, type AssetInfo } from '../../../assets/library';
import { useEditor } from '../../../store/editorStore';
import { useTranslation } from 'react-i18next';
import { ASSET_DRAG_TYPE } from './assetDrag';

/** One symbol in the library: picked by a click, dragged onto the map; its menu renames it, sets its category, replaces or restores its image, and removes it. */
export function AssetTile({ a, selected, categories }: { a: AssetInfo; selected: boolean; categories: string[] }) {
  const { t } = useTranslation();
  // menu anchor in viewport coordinates; the menu is fixed-positioned so the
  // scrolling panel can't clip it
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const menu = menuAt !== null;
  const setMenu = (open: boolean) => setMenuAt(open ? menuAt : null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuAt) return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuAt(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenuAt(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [menuAt]);
  const [renaming, setRenaming] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const notify = useEditor((s) => s.notify);
  const choose = () => {
    useEditor.getState().set({ assetId: a.id });
    useEditor.getState().setTool('object');
  };
  return (
    <div
      className={'asset-tile' + (selected ? ' on' : '') + (a.hidden ? ' hidden' : '')}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(ASSET_DRAG_TYPE, a.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={choose}
      title={t('{name} — click to place, or drag onto the map', { name: t(a.name) })}
    >
      <div className="thumb">
        <img src={a.url} alt="" loading="lazy" draggable={false} />
        {a.source === 'user' && <span className="badge">{t('mine')}</span>}
        {a.replaced && <span className="badge">{t('custom art')}</span>}
      </div>
      {renaming ? (
        <input
          className="tile-rename"
          autoFocus
          defaultValue={a.name}
          onClick={(e) => e.stopPropagation()}
          onBlur={(e) => {
            void assetLibrary.rename(a.id, e.target.value);
            setRenaming(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setRenaming(false);
          }}
        />
      ) : (
        <span className="tile-name">{t(a.name)}</span>
      )}
      <button
        className="tile-menu-btn"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (menu) return setMenuAt(null);
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMenuAt({ x: Math.max(8, Math.min(r.left - 4, window.innerWidth - 188)), y: r.bottom + 4 });
        }}
        aria-label={t('Asset options')}
      >
        <Ellipsis size={14} />
      </button>
      {menu && (
        <div className="tile-menu" ref={menuRef} style={{ left: menuAt!.x, top: menuAt!.y }} onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => {
              setRenaming(true);
              setMenu(false);
            }}
          >
            <Pencil size={13} /> {t('Rename')}
          </button>
          <label className="menu-select">
            {t('Category')}
            <select
              value={a.category}
              onChange={(e) => {
                void assetLibrary.setCategory(a.id, e.target.value);
                setMenu(false);
              }}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {t(c)}
                </option>
              ))}
            </select>
          </label>
          <button onClick={() => fileRef.current?.click()}>
            <ImagePlus size={13} /> {t('Replace image…')}
          </button>
          {a.source === 'builtin' && (
            <button
              onClick={() => {
                void assetLibrary.resetBuiltin(a.id);
                setMenu(false);
              }}
            >
              <RotateCcw size={13} /> {t('Restore original')}
            </button>
          )}
          {a.hidden ? (
            <button
              onClick={() => {
                void assetLibrary.unhide(a.id);
                setMenu(false);
              }}
            >
              <Eye size={13} /> {t('Show in library')}
            </button>
          ) : (
            <button
              className="danger"
              onClick={() => {
                const msg =
                  a.source === 'builtin'
                    ? t('Hide “{name}” from the library? Objects already on maps stay.', { name: t(a.name) })
                    : t('Delete “{name}” from your library? Objects already placed keep a placeholder until you swap their artwork.', { name: t(a.name) });
                if (confirm(msg)) void assetLibrary.remove(a.id);
                setMenu(false);
              }}
            >
              <Trash2 size={13} /> {a.source === 'builtin' ? t('Hide') : t('Delete')}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            hidden
            accept={ACCEPTED_TYPES.join(',') + ',.svg,.png,.webp'}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f)
                assetLibrary
                  .replaceImage(a.id, f)
                  .then(() => notify(t('Replaced artwork for “{name}”', { name: t(a.name) })))
                  .catch((err) => notify(String(err.message ?? err), 'error'));
              setMenu(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
