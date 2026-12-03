import { useTranslation } from 'react-i18next';
import { ANNOUNCEMENT, ANNOUNCEMENT_KEY } from '../../announcement';
import { track } from '../../analytics';
import { COMMUNITY_LINKS } from '../../community';
import { N_ } from '../../i18n';
import { setSetting } from '../../persistence/db';
import { useEditor } from '../../store/editorStore';
import { APP_VERSION } from '../../version';
import { Modal } from './Modal';

/**
 * What is new in this release, for those who used Loremapper before it: shown once after the
 * update (not on a first visit, not to viewers of a shared map), and from the top bar again.
 * Rewrite NEWS, and bump ANNOUNCEMENT, for the next one.
 */

interface News {
  /** What the card is about; "Try it" takes its user there (see `tryIt`). */
  id: 'land' | 'workspace' | 'realms' | 'areas' | 'roads';
  title: string;
  text: string;
  image: string;
  alpha?: boolean;
}

const NEWS: News[] = [
  {
    id: 'land',
    title: N_('Real land'),
    text: N_(
      'A flat map of 80 to 1000 km can be laid of pieces of the real Earth: real coasts, ranges and valleys, found to fit your map and sewn together. Choose Real land when you generate; it needs the net. The procedural generator is still the one chosen at first.',
    ),
    image: 'whats-new/land.jpg',
    alpha: true,
  },
  {
    id: 'workspace',
    title: N_('A tidier workspace'),
    text: N_(
      'Tasks on the left: world, relief, water, climate, countries, names, display, each with its own tools and layers. What you select opens on the right. The map opens with Select in hand, and a brush shows its size and always fits the screen.',
    ),
    image: 'whats-new/workspace.jpg',
  },
  {
    id: 'realms',
    title: N_('Countries of several pieces'),
    text: N_('A realm can be a mainland and its islands: one name, one colour, one border. Turn on “Add to the selected realm” and draw the next piece.'),
    image: 'whats-new/realms.jpg',
  },
  {
    id: 'areas',
    title: N_('Places in fine detail'),
    text: N_('Mark a place, from a few hundred metres to tens of kilometres across, and it gets a much finer grid of its own, down to about a metre a cell: a city, a battle site, close-up relief. World → Place an area.'),
    image: 'whats-new/areas.jpg',
    alpha: true,
  },
  {
    id: 'roads',
    title: N_('Roads as wide as they are'),
    text: N_('A road has a class, a true width in metres and a surface: a line from afar, the road itself close up. Roads and rivers are separate layers now: hide or lock one without touching the other.'),
    image: 'whats-new/roads.jpg',
  },
];

export function WhatsNewDialog() {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  const close = () => {
    void setSetting(ANNOUNCEMENT_KEY, ANNOUNCEMENT);
    track('whats_new', { action: 'close' });
    set({ dialog: null });
  };
  const tryIt = (n: News) => {
    void setSetting(ANNOUNCEMENT_KEY, ANNOUNCEMENT);
    track('whats_new', { action: n.id });
    const st = useEditor.getState();
    // (the real land is offered in the Generate dialog; the rest are a task's tools)
    set({ dialog: n.id === 'land' ? 'generate' : null });
    if (n.id === 'workspace') st.set({ task: 'world', taskPanelOpen: true });
    else if (n.id === 'realms') st.setTool('territory');
    else if (n.id === 'areas') st.setTool('area');
    else if (n.id === 'roads') st.setTool('road');
  };
  return (
    <Modal
      title={t("What's new in Loremapper {v}", { v: ANNOUNCEMENT })}
      onClose={close}
      wide
      footer={
        <div className="whats-new-foot">
          <small className="muted">
            {t('Your maps stay as they are.')}{' '}
            <a href={`${COMMUNITY_LINKS.github.href}/blob/main/CHANGELOG.md`} target="_blank" rel="noopener noreferrer">
              {t('All changes')}
            </a>{' '}
            · v{APP_VERSION}
          </small>
          <button className="btn primary" onClick={close}>
            {t('Got it')}
          </button>
        </div>
      }
    >
      <div className="whats-new">
        {NEWS.map((n) => (
          <article key={n.id} className="whats-new-card">
            <img src={n.image} alt="" loading="lazy" />
            <div className="whats-new-text">
              <h3>
                {t(n.title)} {n.alpha && <span className="alpha-badge static">{t('alpha')}</span>}
              </h3>
              <p>{t(n.text)}</p>
              <button className="btn small" onClick={() => tryIt(n)}>
                {t('Try it')}
              </button>
            </div>
          </article>
        ))}
      </div>
    </Modal>
  );
}
