import { ChevronDown, CloudFog, Download, Eye, EyeOff, Globe, Keyboard, MessageSquarePlus, Redo2, SlidersHorizontal, Sparkles, Undo2, WandSparkles } from 'lucide-react';
import { history } from '../../model/history';
import { useDoc } from '../../store/docStore';
import { useEditor } from '../../store/editorStore';
import { UnitsSwitch } from '../UnitsSwitch';
import { LanguageSwitch } from '../LanguageSwitch';
import { COMMUNITY_LINKS } from '../../community';
import { APP_VERSION } from '../../version';
import { GitHubMark, RedditMark } from '../icons';
import { GiftButton } from '../holiday/Gift';
import { BrandMark, LightsButton } from '../holiday/Lights';
import { useTranslation } from 'react-i18next';
import { SupportButton } from '../support/Support';
import { BarTail } from './BarTail';
import { Popover } from './Popover';
import { SaveIndicator } from './SaveIndicator';
import { ViewMenu } from './ViewMenu';
import { useHeaderFit } from './useHeaderFit';

/** The bar along the top: the map's name and its saving, undo and redo, the view's menus, export and sharing; it folds what does not fit. */
export function TopBar() {
  const { t } = useTranslation();
  const header = useHeaderFit();
  const meta = useDoc((s) => s.meta);
  const setMeta = useDoc((s) => s.setMeta);
  const { canUndo, canRedo, undoLabel, redoLabel, fogPreview, set } = useEditor();
  const view = useDoc((s) => s.doc.view);
  const setView = useDoc((s) => s.setView);
  const readOnly = useEditor((s) => s.readOnly);
  const newsUnseen = useEditor((s) => s.newsUnseen);
  // (what the bar's middle holds is also offered from the More button, in a window too narrow for the bar: see BarTail)
  const generate = !readOnly && (
    <button className="btn" onClick={() => set({ dialog: 'generate' })} title={t('Generate world')}>
      <WandSparkles size={16} /> <span>{t('Generate')}</span>
    </button>
  );
  const fog = (
    <button className={'chip' + (fogPreview ? ' on' : '')} onClick={() => set({ fogPreview: !fogPreview })} title={t('Show content hidden by fog (editor only)')}>
      {fogPreview ? <Eye size={14} /> : <EyeOff size={14} />} <CloudFog size={14} /> {fogPreview ? t('See through fog') : t('Player view')}
    </button>
  );
  const exportMap = (
    <button className="btn primary" onClick={() => set({ dialog: 'export' })}>
      <Download size={16} /> <span>{t('Export')}</span>
    </button>
  );
  return (
    <header ref={header} className={'topbar' + (readOnly ? ' viewer' : '')}>
      <div className="brand">
        <BrandMark />
        <span>Loremapper</span>
        <em className="stage" title={t('Version {v}', { v: APP_VERSION })}>alpha</em>
      </div>
      <div className="project-name">
        <input
          key={`${meta?.id}:${meta?.name}`}
          defaultValue={meta?.name ?? ''}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== meta?.name) setMeta({ name: v });
            else e.target.value = meta?.name ?? '';
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label={t('Map name')}
          spellCheck={false}
          readOnly={readOnly}
        />
        <button className="btn ghost" onClick={() => set({ dialog: 'projects' })} title={t('All maps')}>
          <span>{t('Maps')}</span> <ChevronDown size={14} />
        </button>
      </div>
      {!readOnly && (
        <div className="tb-group">
          <button className="icon-btn" disabled={!canUndo} onClick={() => history.undo()} title={canUndo ? t('Undo {action} (Ctrl+Z)', { action: t(undoLabel ?? '') }) : t('Nothing to undo')}>
            <Undo2 size={18} />
          </button>
          <button className="icon-btn" disabled={!canRedo} onClick={() => history.redo()} title={canRedo ? t('Redo {action} (Ctrl+Shift+Z)', { action: t(redoLabel ?? '') }) : t('Nothing to redo')}>
            <Redo2 size={18} />
          </button>
        </div>
      )}
      <div className="tb-group">
        <div className="tb-mid">{generate}</div>
        <Popover
          button={(open, toggle) => (
            <button className={'btn' + (open ? ' on' : '')} onClick={toggle} title={t('View')}>
              <SlidersHorizontal size={16} /> <span>{t('View')}</span> <ChevronDown size={14} />
            </button>
          )}
        >
          <ViewMenu />
        </Popover>
        <div className="tb-mid">
          <button className={'chip' + (view.contours ? ' on' : '')} onClick={() => setView({ contours: !view.contours })} title={t('Contour lines')}>
            {t('Contours')}
          </button>
          <button className={'chip' + (view.heightOverlay ? ' on' : '')} onClick={() => setView({ heightOverlay: !view.heightOverlay })} title={t('Height overlay')}>
            {t('Height')}
          </button>
          {fog}
        </div>
      </div>
      <div className="spacer" />
      {!readOnly && <SaveIndicator />}
      <BarTail
        extra={
          readOnly ? undefined : (
            <>
              {generate}
              {fog}
              {exportMap}
            </>
          )
        }
      >
        <UnitsSwitch />
        <LanguageSwitch />
        <nav className="community-links" aria-label={t('Community')}>
          <a href={COMMUNITY_LINKS.github.href} target="_blank" rel="noopener noreferrer" title={t(COMMUNITY_LINKS.github.title)}>
            <GitHubMark /> <span>{COMMUNITY_LINKS.github.label}</span>
          </a>
          <a className="reddit" href={COMMUNITY_LINKS.reddit.href} target="_blank" rel="noopener noreferrer" title={t(COMMUNITY_LINKS.reddit.title)}>
            <RedditMark /> <span>{COMMUNITY_LINKS.reddit.label}</span>
          </a>
          <a href={COMMUNITY_LINKS.feedback.href} target="_blank" rel="noopener noreferrer" title={t(COMMUNITY_LINKS.feedback.title)} aria-label={t(COMMUNITY_LINKS.feedback.title)}>
            <MessageSquarePlus size={16} />
          </a>
        </nav>
        <SupportButton />
        {!readOnly && <GiftButton />}
        <LightsButton />
        {!readOnly && (
          <div className="tb-tools">
            <button className="icon-btn" onClick={() => set({ dialog: 'planet' })} title={t('Map settings')}>
              <Globe size={18} />
            </button>
            <button className="icon-btn" onClick={() => set({ dialog: 'shortcuts' })} title={t('Keyboard shortcuts (?)')}>
              <Keyboard size={18} />
            </button>
            <button className={'icon-btn' + (newsUnseen ? ' has-news' : '')} onClick={() => set({ dialog: 'whatsNew' })} title={newsUnseen ? t("What's new: there is news you have not seen") : t("What's new")}>
              <Sparkles size={18} />
            </button>
          </div>
        )}
      </BarTail>
      {!readOnly && <div className="tb-mid">{exportMap}</div>}
    </header>
  );
}
