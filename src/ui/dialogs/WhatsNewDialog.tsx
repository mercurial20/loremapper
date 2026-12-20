import { Fragment, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ANNOUNCEMENT, ANNOUNCEMENT_KEY, NEWS_KEY, NEWS_SINCE } from '../../announcement';
import { track } from '../../analytics';
import { COMMUNITY_LINKS } from '../../community';
import { N_ } from '../../i18n';
import { kindOf } from '../../model/buildings';
import { setSetting } from '../../persistence/db';
import { useEditor } from '../../store/editorStore';
import { APP_VERSION } from '../../version';
import { holdToday } from '../support/reminder';
import { SupportLink } from '../support/Support';
import { Modal } from './Modal';

/**
 * What is new in this release, for those who used Loremapper before it: shown once after the
 * update (not on a first visit, not to viewers of a shared map), and from the top bar again.
 * For the next one: bump ANNOUNCEMENT and NEWS_SINCE, write its news at the head of the dialog, and move this one's down to BEFORE.
 * A smaller release bumps NEWS_SINCE alone: the dialog is not opened for it, a dot on the top bar's button
 * says it is there (see announcement.ts).
 */

interface News {
  /** What the card is about; "Try it" takes its user there (see `tryIt`). */
  id: 'touch' | 'drawn' | 'drawnWorlds' | 'drawnStreets' | 'drawnOwn' | 'real' | 'cities' | 'peopled' | 'shores' | 'marks' | 'straight' | 'places' | 'fields' | 'walls' | 'group' | 'ground' | 'snap' | 'secrets' | 'settle' | 'towns' | 'peoples' | 'steads' | 'land' | 'workspace' | 'realms' | 'areas' | 'roads';
  title: string;
  text: string;
  image: string;
  alpha?: boolean;
  /** The release's chief news: a card as wide as the dialog, under a picture as wide. */
  chief?: boolean;
}

/** The latest release's news, at the head of the dialog. */
const LATEST: News[] = [
  {
    id: 'touch',
    title: N_('On tablets and phones'),
    text: N_(
      'Loremapper is now worked by touch, so maps can be made on a tablet or a phone as on a computer. A tablet, or an open folding phone, has the whole editor; a phone has a lighter one, without the relief brushes and the inside of a place. One finger works the tool in hand, two move and zoom the map, and buttons on the map stand for the keys of a keyboard. Open Loremapper in the browser of your device and try it.',
    ),
    image: 'whats-new/touch.jpg',
    alpha: true,
    chief: true,
  },
];

/** The release before it, whose news is no card: the way to support the project (`support` below). */
const SUPPORT_IN = '1.5.8';
/** The releases before that, the latest first: their cards stay, each release's under its own heading. */
const BEFORE: { in: string; news: News[] }[] = [
  {
    in: '1.5.6',
    news: [
      {
        id: 'drawn',
        title: N_('Drawn maps'),
        text: N_(
          'A second kind of map, painted by hand. Lay land, seas and forests with a brush, set mountains, ships and monsters as drawings, draw rivers, roads and realms, or have the whole map generated and change what you like. There are no heights, and nothing is simulated: the map is what you draw. New map → Drawn map.',
        ),
        image: 'whats-new/drawn.jpg',
        alpha: true,
        chief: true,
      },
      {
        id: 'drawnWorlds',
        title: N_('Ten kinds of drawn worlds'),
        text: N_(
          'Like the Earth, islands, volcanoes, ice, deserts, jungles, giant mushrooms, crystals, ashes or a patchwork of all. From a valley to a whole planet that turns as a ball, with rivers, realms, roads and settlements. Do not like it? Generate it anew.',
        ),
        image: 'whats-new/drawn-worlds.jpg',
        alpha: true,
      },
      {
        id: 'drawnStreets',
        title: N_('From the planet down to the streets'),
        text: N_(
          'Zoom in on a drawn map and it is drawn anew for every scale, down to the houses on a market square. Towns, villages and castles are generated as on the other maps, with walls, harbours and fields, and may be built house by house.',
        ),
        image: 'whats-new/drawn-streets.jpg',
        alpha: true,
      },
      {
        id: 'drawnOwn',
        title: N_('Your own biomes and drawings'),
        text: N_(
          'Make a biome with its own ground, colour and trees, and bring in your own pictures. Or trace: put a snapshot of one of your worlds, or any picture, under the sheet and draw over it. Secrets, fog of war and a map for the players work here too.',
        ),
        image: 'whats-new/drawn-own.jpg',
        alpha: true,
      },
    ],
  },
  {
    in: '1.5.5',
    news: [
      {
        id: 'real',
        title: N_('Maps of the real world'),
        text: N_(
          'Begin with a region of the real Earth: Europe, the Mediterranean, the Caucasus, the Levant, Central, East and Southeast Asia, India, Oceania, Africa or the Americas. Heights, seas, rivers and named summits are in their true places; there are no towns or borders, so the history is yours. New map → Real world.',
        ),
        image: 'whats-new/real.jpg',
        alpha: true,
        chief: true,
      },
    ],
  },
  {
    in: '1.5.4',
    news: [
      {
        id: 'cities',
        title: N_('Towns that grew where they stand'),
        text: N_(
          'A town is built by its history: grown out of a village or founded at once, it keeps the walls of the stages it outgrew, standing within it or pulled down for a broad street. Its wall follows its hill or its ridge, a city by a broad river bridges it and has a quarter across, a hill town climbs in terraces, and about it lie churchyards, gardens, hamlets, farmsteads and barns. Its story is told on the place’s card.',
        ),
        image: 'whats-new/cities.jpg',
      },
      {
        id: 'peopled',
        title: N_('A world with its peoples'),
        text: N_(
          'Generate a world with its settlements, and its people live where they would: realms parted by ranges, rivers and straits, a capital at the heart of each, towns by food, water and trade, castles on the heights by the borders. Each town has its history, and “Build it” on its mark builds it.',
        ),
        image: 'whats-new/peopled.jpg',
      },
      {
        id: 'shores',
        title: N_('Shores and rivers like the Earth’s'),
        text: N_(
          'Beaches along gentle shores, shingle and cliffs where the land falls steeply, and no islets coming and going with the zoom. A river you draw finds the valley between your clicks and joins the river it meets; a generated river is as wide as it truly is and winds over its floodplain to its mouth.',
        ),
        image: 'whats-new/shores.jpg',
      },
      {
        id: 'marks',
        title: N_('Mark where a town’s parts go'),
        text: N_(
          'Drawing a town’s ground, click where its centre, its citadel and its harbour should be, and draw the line of its wall: the town is laid out round them, and what you leave unmarked it places itself. A mark a little off the ground drawn is joined to it.',
        ),
        image: 'whats-new/marks.jpg',
      },
      {
        id: 'straight',
        title: N_('Straight streets, and a click to pick'),
        text: N_(
          'Lay a road straight: click corner after corner, and dashed guides lead it parallel or square to the roads near, or a block away from them, its length written by the pointer. Snapping to roads can be switched off. Select picks buildings and plots with the same click as roads.',
        ),
        image: 'whats-new/straight.jpg',
      },
    ],
  },
  {
    in: '1.5.3',
    news: [
      {
        id: 'places',
        title: N_('Places have a tab of their own'),
        text: N_(
          'What is made in fine detail has moved out of World into a new tab, Places: the place tool, Building and Road, and the list of places, with a search by name and by kind, however many there are. World is about the world alone and fits one screen. In the Building tool the 74 kinds are in groups, with a search and the kinds you chose last.',
        ),
        image: 'whats-new/places.jpg',
      },
      {
        id: 'fields',
        title: N_('Fields of every size, and roads between them'),
        text: N_(
          'A village’s fields are no longer a chequerboard: a long furlong lies beside two short, with strips broad in one and narrow in the next. A road is led round a neighbour’s fields, and where it must cross them, or where you draw a road over a field yourself, the field parts for it.',
        ),
        image: 'whats-new/fields.jpg',
      },
    ],
  },
  {
    in: '1.5.2',
    news: [
      {
        id: 'walls',
        title: N_('Lay a wall from corner to corner'),
        text: N_(
          'Take the town wall in the Building tool and click from corner to corner: the wall is laid between, with a tower at each corner, and is done when it comes round to where it began. A tower or a gatehouse put on a wall is set into it, and a gatehouse stands astride a road.',
        ),
        image: 'whats-new/walls.jpg',
      },
      {
        id: 'group',
        title: N_('A block of houses as one'),
        text: N_(
          'Shift + click, or Ctrl or Cmd + drag a frame, picks several buildings: drag them together, turn them, copy them beside, change them all at once. A house takes its garden with it, houses set by hand stand wall to wall, and a building just placed is no longer changed by what you choose next.',
        ),
        image: 'whats-new/group.jpg',
      },
    ],
  },
  {
    in: '1.5.1',
    news: [
      {
        id: 'ground',
        title: N_('Draw where a settlement stands'),
        text: N_(
          'When a settlement is to be placed, press “Draw its ground” and outline where it is built, in one part or several, of any shape: bent round a hill, long by a river, on both banks. Outline its fields too, as many as you like. Leave either undrawn and it is laid out by itself, as before.',
        ),
        image: 'whats-new/ground.jpg',
        alpha: true,
      },
      {
        id: 'snap',
        title: N_('Roads that meet'),
        text: N_(
          'A road’s point put near another road stands on it, at any zoom, so junctions have no gaps and no stubs; Alt puts a point freely. A road begun on another can take its kind. And where roads meet close up, the junction is one paved place.',
        ),
        image: 'whats-new/junctions.jpg',
      },
    ],
  },
];

/** The last great release, and its news, the chief of it first. */
const NEWS_IN = '1.5.0';
const NEWS: News[] = [
  {
    id: 'towns',
    title: N_('Villages, towns and cities, generated'),
    text: N_(
      'In a detail place, generate a village, a market town, a city or a great city of two thousand buildings: streets laid by the lie of the ground, a market square, walls and gates, a harbour, a plot behind every house and fields about. You choose the site among the best and see the plan before it is built; then all of it is yours to change. Take New place in Places, click the map, enter the place, and press Generate on the bar over the map.',
    ),
    image: 'whats-new/towns.jpg',
    alpha: true,
    chief: true,
  },
  {
    id: 'settle',
    title: N_('A land settled in one drag'),
    text: N_(
      'Drag a frame over a country: towns, villages, castles, monasteries and lone farms are set where people would have settled, each on ground of its own, joined by roads. You are told how many before anything is built, and one Undo takes it all away. Places → New place → A settled land.',
    ),
    image: 'whats-new/settle.jpg',
    alpha: true,
  },
  {
    id: 'peoples',
    title: N_('Each people builds its own way'),
    text: N_(
      'Five peoples and four faiths, chosen apart: the timber and tile of a temperate country, a desert people’s town of clay, highlanders’ stone terraces and towers, the white houses and the lighthouse of a warm coast, nomads’ camps of felt tents; a church, a mosque, a temple of the old gods, or the open sky. Left open, the land decides.',
    ),
    image: 'whats-new/peoples.jpg',
    alpha: true,
  },
  {
    id: 'steads',
    title: N_('Castles, monasteries, buildings by hand'),
    text: N_(
      'What stands alone is generated too: a farm, a fort, a castle with its hamlet, a monastery, the camps of two armies. And every building can be placed, moved and changed by hand: the Building tool sets it beside the road, in a row with its neighbours, and Shift + click builds along the whole road.',
    ),
    image: 'whats-new/steads.jpg',
    alpha: true,
  },
  {
    id: 'secrets',
    title: N_('Secrets, and a map for the players'),
    text: N_(
      'Keep a realm, a border, a road, a river, a town or a name secret: it stays on your map and is left out of the picture exported for the players (Export → The map is for: the players); a secret realm takes its own borders with it. One click lays fog of war over a secret. And every hidden thing now stands in a list under the layers, to be shown again.',
    ),
    image: 'whats-new/secrets.jpg',
  },
];

/** The release the earlier news came with, and that news as it was told then: kept below that one's. */
const EARLIER_IN = '1.4';
const EARLIER: News[] = [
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
    text: N_('Mark a place, from a few hundred metres to tens of kilometres across, and it gets a much finer grid of its own, down to about a metre a cell: a city, a battle site, close-up relief. Places → New place.'),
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

/**
 * The news. A drawn map's page shows it too (`drawn`): it closes the drawn map's way, and offers to
 * try only what is about drawn maps, the rest being a world's map's.
 */
export function WhatsNewDialog({ drawn }: { drawn?: { close: () => void } } = {}) {
  const { t } = useTranslation();
  const set = useEditor((s) => s.set);
  // (opened, the quiet news is seen: the dot on the top bar's button goes)
  useEffect(() => {
    holdToday();
    void setSetting(NEWS_KEY, NEWS_SINCE);
    useEditor.getState().set({ newsUnseen: false });
  }, []);
  const close = () => {
    void setSetting(ANNOUNCEMENT_KEY, ANNOUNCEMENT);
    track('whats_new', { action: 'close' });
    if (drawn) drawn.close();
    else set({ dialog: null });
  };
  const tryIt = (n: News) => {
    // (touch has no "Try it": see `card`)
    if (n.id === 'touch') return;
    void setSetting(ANNOUNCEMENT_KEY, ANNOUNCEMENT);
    track('whats_new', { action: n.id });
    // (on a drawn map, what is about drawn maps is tried on the map that is open)
    if (drawn) return drawn.close();
    const st = useEditor.getState();
    // (a drawn map and a map of the real world begin in the New map dialog, the real land is offered in the Generate dialog; the rest are a task's tools)
    set({ dialog: n.id === 'real' || n.id.startsWith('drawn') ? 'newProject' : n.id === 'land' || n.id === 'peopled' ? 'generate' : null });
    if (n.id === 'workspace') st.set({ task: 'world', taskPanelOpen: true });
    else if (n.id === 'realms') st.setTool('territory');
    else if (n.id === 'areas') {
      st.setTool('area');
      st.set({ areaMode: 'place' });
    }
    else if (n.id === 'roads' || n.id === 'snap') st.setTool('road');
    else if (n.id === 'places') st.set({ task: 'places', taskPanelOpen: true });
    else if (n.id === 'cities') {
      st.setTool('area');
      st.set({ areaMode: 'place' });
      st.notify(t('Place a frame, enter the place from the list of places, and press Generate on the bar over the map'));
    } else if (n.id === 'peopled') st.notify(t('Turn on “Scatter named settlements” under the advanced settings, and generate'));
    else if (n.id === 'shores') st.setTool('river');
    else if (n.id === 'marks') {
      st.setTool('area');
      st.set({ areaMode: 'place' });
      st.notify(t('Place a frame, enter the place, press Generate on the bar over the map, then “Draw its ground”: Centre, Citadel, Harbour and Wall are on its bar'));
    } else if (n.id === 'straight') {
      st.setTool('road');
      st.set({ pathDefaults: { ...st.pathDefaults, road: { ...st.pathDefaults.road, straight: true } } });
    }
    else if (n.id === 'fields') {
      st.setTool('area');
      st.set({ areaMode: 'place' });
      st.notify(t('Place a frame, enter the place, and press Generate on the bar over the map: a village or a farm comes with its fields'));
    }
    else if (n.id === 'walls') {
      const wall = kindOf('wall');
      st.setTool('building');
      if (wall) st.set({ buildingMode: 'buildings', buildingPick: [], buildingShape: { ...st.buildingShape, ...wall.shape, kind: 'wall' } });
      st.notify(t('Bring a detail place close and click from corner to corner: Enter ends the wall'));
    } else if (n.id === 'group') {
      st.setTool('building');
      st.notify(t('Hold Ctrl or Cmd and drag a frame over buildings; then drag them, turn them with R, or copy them with Ctrl or Cmd + D'));
    }
    else if (n.id === 'ground') {
      st.setTool('area');
      st.set({ areaMode: 'place' });
      st.notify(t('Place a frame, enter the place, press Generate on the bar over the map, and then “Draw its ground”'));
    }
    else if (n.id === 'secrets') {
      // (the mark is a button of whatever is selected; the lists of hidden and secret things are under the layers)
      st.setTool('select');
      st.set({ task: 'show', taskPanelOpen: true });
      st.notify(t('Select a realm, a road, a town or a name, and press the secret button in its panel on the right'));
    } else if (n.id === 'settle' || n.id === 'peoples') {
      st.setTool('area');
      st.set({ areaMode: 'land' });
      if (n.id === 'peoples') st.notify(t('Drag a frame over a land: its people and its faith are chosen before it is settled'));
    } else if (n.id === 'towns') {
      st.setTool('area');
      st.set({ areaMode: 'place' });
      st.notify(t('Place a frame, enter the place from the list of places, and press Generate on the bar over the map'));
    } else if (n.id === 'steads') st.setTool('building');
  };
  const card = (n: News) => (
    <article key={n.id} className={'whats-new-card' + (n.chief ? ' chief' : '')}>
      <img src={n.image} alt="" loading="lazy" />
      <div className="whats-new-text">
        <h3>
          {t(n.title)} {n.alpha && <span className="alpha-badge static">{t('alpha')}</span>}
        </h3>
        <p>{t(n.text)}</p>
        {/* (touch is tried on a device of one's own, not from here) */}
        {n.id !== 'touch' && (!drawn || n.id.startsWith('drawn')) && (
          <button className={'btn small' + (n.chief ? ' primary' : '')} onClick={() => tryIt(n)}>
            {t('Try it')}
          </button>
        )}
      </div>
    </article>
  );
  // (settlements are young: those who have a view of what a city on a map should be are asked for it, right under the news of them)
  const ideas = (href: string, label: string) => (
    <a className="btn small" href={href} target="_blank" rel="noopener noreferrer" onClick={() => track('whats_new', { action: 'ideas' })}>
      {label}
    </a>
  );
  const invite = (
    <aside className="whats-new-invite">
      <p>
        <b>{t('Cities are just beginning.')}</b> {t('How should a city work on your map? What is missing? Tell us: your idea may shape what comes next.')}
      </p>
      <div>
        {ideas(COMMUNITY_LINKS.reddit.href, t('Write on r/LoreMapper'))}
        {ideas(COMMUNITY_LINKS.feedback.href, t('Suggest on GitHub'))}
      </div>
    </aside>
  );
  // (touch is new and tried on few devices: those who use it are asked how it goes; and where their maps are, since a second device has none of the first one's)
  const touchInvite = (
    <aside className="whats-new-invite">
      <p>
        <b>{t('Touch is brand new.')}</b>{' '}
        {t('Tell us how it works on your tablet or phone, and what gets in the way. Maps stay in the browser of each device: to carry one over, export a project file and import it on the other device.')}
      </p>
      <div>
        {ideas(COMMUNITY_LINKS.reddit.href, t('Write on r/LoreMapper'))}
        {ideas(COMMUNITY_LINKS.feedback.href, t('Suggest on GitHub'))}
      </div>
    </aside>
  );
  // (the news of 1.5.8)
  const support = (
    <aside className="whats-new-invite">
      <p>
        <b>{t('Loremapper can now be supported.')}</b> {t('It stays free, with no ads and no paid features. If it is of use to you, you can help it grow.')}
      </p>
      <SupportLink from="news" />
    </aside>
  );
  return (
    <Modal
      title={t("What's new in Loremapper {v}", { v: NEWS_SINCE })}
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
        <h4 className="whats-new-earlier first">{t('New in {v}', { v: NEWS_SINCE })}</h4>
        {LATEST.map(card)}
        {touchInvite}
        <h4 className="whats-new-earlier">{t('In {v}', { v: SUPPORT_IN })}</h4>
        {support}
        {BEFORE.map((b) => (
          <Fragment key={b.in}>
            <h4 className="whats-new-earlier">{t('In {v}', { v: b.in })}</h4>
            {b.news.map(card)}
          </Fragment>
        ))}
        <h4 className="whats-new-earlier">{t('In {v}', { v: NEWS_IN })}</h4>
        {NEWS.map((n) => (
          <Fragment key={n.id}>
            {card(n)}
            {n.chief && invite}
          </Fragment>
        ))}
        <h4 className="whats-new-earlier">{t('Earlier, in {v}', { v: EARLIER_IN })}</h4>
        {EARLIER.map(card)}
      </div>
    </Modal>
  );
}
