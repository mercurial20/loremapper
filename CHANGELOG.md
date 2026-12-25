# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.6.0-alpha.6] — 2026-12-25

### Added

- **Town walls are dressed for the holidays by themselves.** While the New Year lights are on, every wall, tower and gate has its strings of lamps, its snow and its gnomes, for everybody: on a world's map from above and standing, in a place's 3D view, and on a drawn map. Nothing has to be turned on, and nothing of it is written to the map. The snowflake button takes it off together with the lights, it is gone after 10 January, and a saved picture has none of it.

### Changed

- **The switch for those who took the Fallen star now says whether the dress stays.** While the lights are on it reads *Keep the dress after the holidays*: turned on, the dress is part of the map, stays when the lights are gone, and is on saved pictures. What was dressed before stays dressed.

## [1.6.0-alpha.5] — 2026-12-25

### Added

- **A holiday dress for a town's walls, for those who took the Fallen star.** Pick a wall, a tower or a gate inside a place and turn on *Holiday dress*, or dress the whole wall with one button. It has strings of coloured lamps, thin snow, a wreath over a gate, and gnomes: guards at the gates, others with a lantern or asleep at the towers. It is drawn on the map and in the place's 3D view, where the lamps shine by evening. Everybody who opens such a map sees it, and can take it off.

### Fixed

- **A gate's passage is dark by evening in a place's 3D view.** It shone like a lit window.

## [1.6.0-alpha.4] — 2026-12-25

### Added

- **The Fallen star, a rare symbol for a map, on 25 December only.** A card in the map's corner offers it once; whoever closes the card finds a golden star in the top bar until the day ends. A star that was taken stays in this browser's symbol library for good, and one put on a map is seen by everybody who opens that map. World maps only: drawn maps have a library of their own.
- **New Year's lights until 10 January:** a garland along the map's upper edge, snow on the logo and on the start screen, a snowflake while something is being made, and fireworks at midnight on 1 January, by the clock of your own device, if Loremapper is open. The snowflake button in the top bar puts them all away and is remembered. They are no part of the map: a saved picture has none of them.

## [1.6.0-alpha.3] — 2026-12-22

### Fixed

- **What is painted in a detail place on a small map is seen whole at any zoom.** On maps up to some 90 km across (185 km at 4096 cells), a place with much painted in it was cut off in steps when seen from afar, and the part shown moved along with the view. The maps themselves were whole: nothing has to be painted again.
- **A saved picture of the map** has everything painted in its places, wherever the screen's own view stands.
- **Drawn maps: the woods no longer lag at the edge of the screen** when the map is moved or stepped back from.
- **Drawn maps on a very large window** (4K at 100 %) come to rest: the ground was being made again and again without end.

## [1.6.0-alpha.2] — 2026-12-20

### Added

- **What's new tells of tablets and phones.** The dialog opens once for those who used Loremapper before, with the news of 1.6.0 at its head: maps are made on a tablet or a phone as on a computer. It asks how touch works on your device, and says where maps are kept: in the browser of each device, to be carried over as a project file.

### Changed

- **Nothing says any more that maps are made on a computer alone:** the README, the page's description for search engines and the notes of the read-only viewer tell of tablets and phones too, and the viewer's note has a link to the editor.

### Fixed

- **What's new fits a phone's screen:** its text ran out of sight to the right in a narrow window.

## [1.6.0-alpha.1] — 2026-12-20

### Added

- **Tablets and phones.** Loremapper is worked by touch. A tablet, or an open folding phone, has the whole editor: the map takes the screen, the tasks are a bar under it or a rail beside it, and the panels lie over the map and fold away. A phone has a light editor: everything but the world's relief brushes and the inside of a place. The layout follows the window's width and changes as it stands when a folding phone is opened. Till now any touch device was given a read-only viewer, however large its screen.
- **Fingers on the map:** one finger works the tool in hand, two move and zoom the map whatever the tool; with *Select* a finger dragged off what is picked moves the map; with a pen in use, fingers only move the map.
- **Buttons for what a keyboard does:** the keys a tool asks to be held stay lit on the map until tapped again, each named by what it does with that tool, and a line being drawn has *Done*, *Take back a point* and *Cancel*.
- **A place's 3D view by touch:** a stick for walking and flying, up and down in a flight, buttons to end a road or a wall or to cancel; and when a device takes the view's graphics away for want of memory, the view says so and offers the way back.
- **Add to Home Screen:** Loremapper has a web manifest and icons, and opens from the Home Screen as an app of its own. On an iPhone or iPad the list of maps advises it, because Safari may delete the maps of a site not opened for a week.

### Changed

- **The read-only viewer** opens only when the address asks for it (`?viewer=1`), no longer on every phone and tablet.
- **Less is kept in memory on a phone or a tablet** (undo steps, tiles drawn close up, far land in a 3D flight), and a drawn map is drawn no finer than two pixels to one.
- **When the browser has no room left to save a map**, the notice says so and what to do.
- **The top bar** puts what is used least behind a *More* button where it does not fit.
- **Analytics:** the use by touch is counted (opened on a touch device and how wide its window is, whether from the Home Screen, and which of the touch controls were used), from fixed lists as ever: never the device.

## [1.5.9-alpha.1] — 2026-12-20

### Added

- **A place in 3D (an early look).** Inside a detail place of a world's map, the *3D* button shows it standing: its ground and water, buildings, walls, fences, plots, roads and trees, with the land around it out to the horizon. Look round it (*Orbit*), walk in it (*Walk*) or fly over the world from it (*Fly*; <kbd>V</kbd> changes the camera), by morning, day, golden hour or dusk. The Building tool and the Road tool work in the view as on the map, and all of it is undone and redone with the rest. The other places of the map stand beyond the place, grass grows about the camera, clouds cast their shade and birds fly. It needs WebGL2, and it is not for drawn maps, which have no heights.
- **A drawn map has a world's tasks and tools**, so a map of either kind is learnt once: the world's tasks in the world's order (World, Relief, Water, Climate, Countries, Places, Names), the *View* menu in the top bar, *Map settings*, *What's new*, the links to GitHub, Reddit and feedback, and the world's keys.
- **On a drawn map, as on a world's:** the bar under the map says where the pointer is and what lies there; rivers have the world's sizes, and rivers, roads, routes and borders have their names written along them; a name has the world's fonts, capitals and italic; the Eraser takes the points of rivers, roads and borders and names too; a road may be coloured and turned about; Export has a tab for the picture and one for the project.
- **A settlement on a drawn map is joined by road to its neighbours**, whether it was generated or built by hand, and a settlement beside a road gets a road of its own to it.
- **A drawn planet's sheet may be shown once**, with its sides (*View → Repeat sideways*), and a drawn map opens where it was left.

### Changed

- **Analytics:** a visit to the 3D view is counted (opened, could not be opened, left, and of a view left: how long, how smoothly it was drawn, which cameras, how far a flight went, whether anything was built), from fixed lists as ever. The table in the README has it.

## [1.5.8-alpha.1] — 2026-12-19

### Added

- **Support Loremapper on Ko-fi.** A *Support* button in the top bar opens [the project's page](https://ko-fi.com/loremapper). A small card reminds of it now and then, at most once in 30 days. It is voluntary: everything stays free, with no ads and no paid features.
- **The invitation to share a saved picture** on r/LoreMapper now follows an export of a drawn map too, as on a world's map.

### Fixed

- **The window after an export** holds all its buttons in Russian too.

## [1.5.7-alpha.2] — 2026-12-17

### Fixed

- **The outline of a picked sea, lake, island or land on a drawn map** follows the shore at any zoom. Close up it used to run in straight lines across bays and over land.

## [1.5.7-alpha.1] — 2026-12-17

### Added

- **Buildings in 2.5D on world maps.** Zoom in to see façades, roofs, towers and walls. Click a roof to select its building. *View → Building depth* starts at 50% on new and existing maps. Set it to 0% for the overhead view. The browser remembers your choice for each map.
- **More ways to build a settlement on either kind of map.** Northern, Slavic and East Asian buildings join the catalogue. Steppe towns have permanent buildings and walls. Choose an *Aul* for a seasonal camp or a *Khan’s court* for a mobile court. Lay fences and gates, and snap yards and gardens to nearby houses.
- **120 new drawings** for drawn maps, including fishing villages, forts, trees, street furniture, ships and creatures.
- **Water in a detailed place.** Use *Run water* to see where water flows as you change the ground. Keep the result on the map or return to the original rivers and lakes. A river with *Follow the land* enabled can find a new course around an obstacle.

### Changed

- **Drawn map generation.** Valleys, water and trade routes help determine where villages and towns grow. Realms spread along travel routes. Rivers vary in width, roads weigh detours against crossings, and place names reflect nearby features. Adjust the era, village density, bridges, ferries and name roots.
- **Settlement detail on drawn maps.** Choose markers, build as you zoom in, or build every settlement at once. The editor prepares nearby street plans in the background and caches them in your browser.
- **Project compatibility.** World maps now use format 13 and drawn maps use format 6. Earlier maps open in this version. Keep a backup before saving if you need to use an older version.

### Fixed

- **Loading drawn maps.** The browser can fetch the drawings together. If an individual drawing fails to load, the editor retries and can still open the map.

## [1.5.6-alpha.1] — 2026-12-17

### Added

- **Drawn maps, a second kind of map (alpha).** *New map → Drawn map* begins a map painted by hand. Land and water are laid with a brush, and so are some thirty biomes, each wood with its own trees; mountains, ships, ruins and monsters are drawings; rivers, roads, borders and sea routes are lines. There are no heights and nothing is simulated: the map is what is drawn. Worlds and drawn maps stand in one list, each with a mark of its kind, and neither is turned into the other.
- **Drawn worlds, generated.** Ten kinds of them: like the Earth, islands, volcanoes, frozen, desert, jungle, giant mushrooms, crystals, ashes, and a patchwork of all. What comes out goes by the size chosen, from a valley to a world, with coasts of beaches and cliffs, rivers, realms, roads and settlements. An open map can be generated anew.
- **A drawn planet.** Its sheet meets itself in the west and the east, one draws over the seam, and from afar it is a ball.
- **A drawn map down to the streets.** Near or far, the map is drawn anew for the scale, with nothing blurred: from afar a town is a mark, then a shape of its own, then streets, houses, gardens and fields seen from aside. Settlements are laid out with the same choices as on the other maps, their plan shown before it is built, their ground drawn by hand if one likes, and then changed house by house.
- **Rivers and roads that meet, on drawn maps.** A river is led to the lake, the sea or the river it comes near; a road finds its way round water and over bridges and enters a town by its gates. <kbd>Alt</kbd> draws freely.
- **Your own biomes and drawings.** A biome of one's own has its ground, colour and trees; pictures and textures may be brought in; three styles of map are offered. A picture, or a snapshot of a world, is put under the sheet to be traced.
- **Secrets, fog of war and a map for the players, on drawn maps.** The fog is painted or wiped away with a brush, as dense and as soft as one likes, or covers the whole map at once. *See through fog* and *Player view* are in the top bar. *Export → The map is for* saves a picture for the master or for the players.

### Changed

- **The counts of what is done in the app say which kind of map it was**, a world or a drawn one. As before, they hold no names, no texts and no maps; the README lists them all.

## [1.5.5-alpha.3] — 2026-12-11

### Added

- **A map of Russia and the CIS** among the maps of the real world, after Central Asia: from the Carpathians to Chukotka and from the Arctic to the Pamirs, 9,400 by 5,875 km. The Volga, the Ob, the Yenisei, the Lena and the Amur run as they do, and forty summits stand in their places, Elbrus, Belukha and Klyuchevskaya Sopka among them. The file is 6.7 MB, downloaded only when the map is chosen.

### Fixed

- **No ice where there is none.** On the maps of the real world the cold, dry ranges of Siberia and their like were white with snow the year round; they are tundra and bare rock. The glaciers of the Himalaya, Alaska and Greenland stay.

## [1.5.5-alpha.2] — 2026-12-11

### Fixed

- **Straits are open, and islands stand apart, on the maps of the real world.** The Bosphorus, the Dardanelles, the Little Belt, the Kanmon Strait, the straits by Bali and Madura, the Golden Gate and the Strait of Canso were closed, so Istanbul joined Europe to Asia; Marajó, Kyushu, Vancouver Island, Chiloé, Bali and Funen had grown together with the land beside them.
- **Great rivers that were lost run again.** The Saint Lawrence and its mouth, the Niagara, the Tigris past Baghdad, the Brahmaputra through Tibet, and the Nile’s two arms over its delta. Rivers named wrongly have their own names: the Missouri was the Mississippi.
- **What grows where is nearer the truth.** Iceland, Lapland, the north of Alaska and of Labrador are open tundra, not forest; the Altiplano and the north of Kazakhstan grass and steppe. The Nile’s delta, Mesopotamia, the Ferghana valley, the oases of Central Asia, the Punjab and Sindh, led over by canals, are green, where they came out desert. Rain is taken from a finer source, so the valley of the Irrawaddy is no desert either.

## [1.5.5-alpha.1] — 2026-12-11

### Added

- **Maps of the real world.** *New map → Real world* begins a map with a region of the real Earth: Europe, the Mediterranean, the Caucasus, the Levant, Central Asia, India and the Himalaya, East Asia, Southeast Asia, Australia and Oceania, Africa, North America, Central America and the Caribbean, South America. Heights, seas, lakes and rivers are as they are, and the great summits stand in their places at their true heights, named; forests, steppes and deserts are laid by the climate there. There are no towns, roads or borders. A region is 5 to 8 MB and is downloaded only when it is chosen; the map is then yours, as any other.

### Fixed

- **Summits are found some thirty times faster on a finely celled map.** A map with many cells to the kilometre could hold the page for over ten seconds as it was opened, or after its land was changed. The same summits are found.

## [1.5.4-alpha.2] — 2026-12-10

### Fixed

- **A large map takes some 40 % less of the tab's memory.** On a map of 4,096 cells a side the browser tab held 1.2 to 1.6 GB, and more the longer one worked. Five things held more than they needed. Every texture of the land was kept twice: once on the graphics card, and once more in the page, as the data it was filled from. A tile next to a river was given the river's two large textures, though no river reached into it. A place built by Settle the land kept its ground for as long as the map was open. The meshes of every place's buildings and plots were made when the map was opened, though from afar none is drawn and close up only a few are on the screen. And a road that had been on the screen kept its drawing after it left. Now the land's textures live on the graphics card alone; river textures are made only where a river reaches; a place out of sight for 20 seconds lets go of its ground, and makes it again, the same, when it is looked at; buildings and plots are made into meshes as the view comes near them, in a tenth of a second for a city, and let go of 15 seconds after it leaves; and a road off the screen lets go of its drawing. Measured on a map of 701 places and 5,484 roads: 1,227 MB with the map open before, 740 MB now; 1,453 MB after entering twelve of its places, 911 MB now; on a map of many rivers, about 1,600 MB before and 819 MB now. The picture is the same.

## [1.5.4-alpha.1] — 2026-12-09

### Added

- **A town grows through its stages.** A town has a history of its own, drawn from what it lives by: a road through it, a harbour, its fields, ore in its hills. It grew out of a village or was founded as a town at once, slowly or by leaps, and what each stage left stays: the wall of its market-town days stands within the city it became, or was pulled down for a broad street with a gate of it left here and there. The history is told in a few sentences on the place’s card.
- **A town’s wall follows its ground.** On a hill it goes round the brow, on a ridge along it; elsewhere it is an oval or an egg with the market off its middle. A town that grew fast has outgrown its wall and runs out along its roads.
- **A city spans its river.** A city by a river up to 260 m broad (a great city’s up to 360 m) bridges it two times in three, with a quarter of its own across and landings along both banks; before, a river broader than 110 m was bridged by no town.
- **Hill towns in terraces.** On ground falling 12 % or more a town lays its streets along the slope, one above the next, its houses built into the rise and stairs straight up between. A town above a steep shore has a stepped street down to the water and its harbour at its foot.
- **A town’s open ground, and houses of many kinds.** A churchyard about each church, a cloister garden in a monastery, a garden by the castle and the great houses, a fairground before a gate, gardens and vineyards in the gaps among the houses within the wall. Cottages in the poor quarter, a family’s tower over a merchant’s house now and then, a guild’s hall, paved courts behind great houses and inns, workshop yards, and sheds, byres and barns at the town’s edge.
- **A town’s country.** Hamlets of its own at the edge of its fields, each with its road to the town; farmsteads among fields of their own, their tracks going to the town; a grange of barns and granaries by a road out; fields as far as a town of its size needs, tilled from its middle outward, with common pasture, not wood, between the town and its farthest strips. «Fields and farms», in the place’s bar, off builds the town alone.
- **A harbour as large as its town.** A town whose ground was drawn has its harbour on the shore of its ground, with a street down to it; its quay runs along the waterfront to the wall, and a city’s and a great city’s harbour has more piers, moles and shipwrights’ yards.
- **Mark where a town’s parts go.** «Draw its ground» has four marks for a town: Centre (its market square, with the church and the town hall by it), Citadel (its castle, outside the wall if marked there, with a lane to the town), Harbour (the shore it turns to, with its quays) and Wall (a line drawn round, which its wall is laid along, open on broad water, with gates where its streets go through). What is not marked the town lays out itself. A centre or a harbour marked up to 450 m off the ground drawn is joined to it.
- **A generated world is peopled.** With «Scatter named settlements» a world’s realms are parted by its ranges, rivers and straits, each with a capital at its heart and its border along the crests; cities, market towns and villages stand by their food, water, trade and defence, castles on heights by the borders, towers on the passes. Each town keeps the history it grew by, and «Build it» on its mark settles its land and builds it as planned.
- **Shores by how steep they are.** A gentle shore is a beach, with pale shallows and a broken line of surf; a steep one is a cliff of bare rock; shingle between. A sandy shore is drawn in long smooth curves, a rocky one broken into capes and coves.
- **Rivers drawn by hand keep to the land.** A river finds the valley between the points it is drawn by («Follow the land», on by default), joins a river it meets and cuts its bed, not a canyon. A lake painted on a hillside is held by a bank, not dug into the hill.
- **Generated rivers as they are.** A generated river is as wide as the water it carries (a river 80 km long is some 20 m broad at its mouth, where it was 146 m), winds over its floodplain as a river of its width does, and ends in the sea or on the line of the river it joins.
- **Roads laid straight, led by guides.** «Lay it: Straight» in the Road tool puts a corner at each click, the road straight between; a drag lays one straight piece. The next corner is drawn to dashed guides: parallel or square to the roads near, straight on from the last piece or square to it, one, two or three blocks from a road («Block», 60 m at first), and onto a road where a guide crosses it. The length of the piece and the guide it follows are written by the pointer. A road’s panel has «Straight from point to point».
- **Snapping may be switched off.** «Snap to roads», in the Road tool, and «Snap to roads and neighbours», in the Building tool, are remembered in this browser; <kbd>Alt</kbd> does the other way for the moment. A tower or a gatehouse is still set into a wall.
- **Select picks buildings and plots.** The click that picks a road or a river picks a building, or one within a few pixels, or a plot. <kbd>Shift</kbd> adds a building, a drag moves what is picked, <kbd>Delete</kbd>, the arrows and the turning keys work on it, and <kbd>Ctrl</kbd> or <kbd>Cmd</kbd> + drag frames buildings anywhere. Their panel on the right tells what can be done with them, and what is picked stays picked when the Building tool is taken up.

### Changed

- **The Building tool in three plain states.** A building in hand: each click places one, until <kbd>Esc</kbd>. Buildings picked: what is chosen in the options changes them. Nothing in hand: a click only picks. Before, a building just placed or just removed stayed in the options, and the next click placed it again. Plots work the same way, a plot in hand shown as its outline under the pointer.
- **How large built ground may be drawn.** A great city up to 30 km² and 10 km across; a village 0.8 km across, a market town 1.2 km, a city 3 km. Ground drawn larger is refused, and the drawing bar tells how large it may be.
- **A large town is planned in seconds, not minutes.** A great city drawn 4.2 by 3 km is planned in under 3 s and built in about as long, where a place of 10 by 10 km took 3 to 4 minutes.
- **A new place stands on the land the map shows close up**, its shore running on across its edge. Places built in before keep the ground they were built on.
- **A save writes only the places that changed.** On a large settled map the page was held up a third of a second after every click; now some 40 ms. The undo history weighs a step by what it holds, so a long session keeps less memory.
- **The New place frame’s largest size is 10 km**, the most a place may be, not 20.

### Fixed

- **A town’s streets are one net.** No lane stops a few metres short of a street or ends blind against the wall: every wall has a street along its inner side, and a great city’s old wall one on each side.
- **Houses stand 1.5 m above the sea at the least**, not 10 to 20 cm; only the quay’s buildings stand lower.
- **A new world clears what was drawn on the old land**: roads, places, towns, realms, names and objects stood on land that was no longer there. Undo brings it all back.
- **A drawn town’s wall is no longer filled with gardens.** Thousands of small gardens covered the empty ground within a wall drawn large; now a garden is a gap among houses.
- **A town’s history says it lived by a harbour only where it has one.**
- **A low islet has a beach round it**, not a beach all over (and inside a place, not grey shingle); a generated realm’s border keeps to the coast.

## [1.5.3-alpha.1] — 2026-12-07

### Added

- **Places, a tab of their own.** What is made in fine detail has a tab on the rail after Countries: the place tool («New place»), Building and Road, and the list of places. The frames of places show on the map while it is open. The road is a tool of Countries and of Places: taken up in Places it leaves Places open, so a town’s streets and houses are drawn in turn with no change of panel.
- **A list of places that holds hundreds.** The place picked is told once, in a card: its name, kind, size, cell and weight, with Enter or Leave, Size, rename and delete. Under it the places are names to pick from, a line each: a click picks a place and shows it on the map, a double click enters it. Above the list, a search by name and the kinds there are, each with its count. The list is in the order of its names and is shown fifty at a time.
- **The Building tool’s kinds in groups, with a search.** Of the 74 kinds one group is shown at a time, chosen by a row of the groups’ names; above it a search by name and the four kinds chosen last. The shape’s settings are folded into three lines that tell what they are set to: «Size and turn», «Roof», «It stands». The tool’s help is folded at the foot under «How to use».
- **Fields of differing sizes.** A village’s fields were a chequerboard: every furlong 200 m by 200 m, of ten strips of 20 m. Now its ploughland lies in two to five great fields, each going out from the houses its own way, and a great field is parted unevenly into furlongs: a long one beside two short, sides of some 60 to 320 m, strips 15 to 30 m broad, of one breadth within a furlong. A farm’s holding is parted the same way. As much is ploughed as before.

### Changed

- **World is about the world alone.** «Generate world» and «Map settings» at its head, the lands and seas, the height layer and the picture to trace from: it fits one screen. It has no tools of its own: places, buildings and the list of places are in Places. Gone from it, as said twice: «All maps» (in the top bar), the second switch of units (in the top bar), «Place an area» under the list (the tool is at the head of Places).
- **With a tool in hand, the Places panel is that tool’s settings alone.** The list is folded into one line, «All places», that puts the tool down and brings the list back as it was left: its search, its kind, how far it was shown. Nothing in the panel scrolls but the panel itself.
- **One word for one thing: a place.** What was a detail area in one text, a place in another and an area in a third is a place in all of them. Maps made before keep the names their places have.
- **A road is led round a neighbour’s fields.** A road from a new settlement to its neighbours goes round the fields that are there where the way round is not more than thrice as long, and takes a road that is there through them before it makes a way of its own.

### Fixed

- **A road no longer runs over a field.** A settlement’s own fields gave way to its roads, but a road made later did not part a field that was there: built after a farm, a village led its road over the farm’s strips. Now the strips under a new road are parted, cut back from its verge on either side, for the roads and streets of a settlement just built and for a road drawn by hand with the Road tool; undone, the field is whole again.
- **Two settlements’ fields no longer lie on each other.** A new settlement’s fields are not laid where a neighbour ploughs already.
- **<kbd>J</kbd> takes up the Building tool.** Its button showed the letter, and the key did nothing.
- **The lands’ hint named a tool that is no more.** It names Select.

## [1.5.2-alpha.1] — 2026-12-07

### Added

- **A wall laid from corner to corner.** With a wall in hand in the Building tool, the first click sets where the wall begins and each click after lays it on to there, in lengths of wall with a tower at each corner, a square one and a round one in turn (a new setting, «A tower at each corner», on by default). A click on a tower or a gatehouse, or by the end of a wall, joins the wall to it; a drag lays one run. The wall is done with a click where it last came to, with <kbd>Enter</kbd> or <kbd>Esc</kbd>, and of itself when it comes round to where it began. What the next click would lay is shown as it will stand, red where it may not. Before, a wall was one length drawn at a time and could not be brought up to a tower.
- **A tower or a gatehouse set into a wall.** A tower or a gatehouse in hand is drawn onto the wall under the pointer and turned along it; placed there, it is set into the wall, which is parted about it. A gatehouse is drawn astride a road and may stand on it. A wall across a road is refused, with the advice to set a gatehouse there first.
- **Houses wall to wall.** Set down by hand, two buildings need no gap between them. A building brought within 2.5 m of a neighbour is turned as the neighbour is, set against it and into line with its front, so a row of town houses is set without measuring. <kbd>Alt</kbd> puts it where the pointer is, as it is turned. A planned settlement keeps its metre between houses.
- **A row along part of a road.** <kbd>Shift</kbd> + drag along a road builds a row on the pointer’s side of the stretch dragged over, shown as it is drawn out. <kbd>Shift</kbd> + click builds along the whole road, as before.
- **Several buildings as one.** <kbd>Shift</kbd> + click adds a building to those picked or takes it out; <kbd>Ctrl</kbd> or <kbd>Cmd</kbd> + drag draws a frame and picks what lies in it. Several picked are dragged together, each keeping its place among the rest; moved by the arrow keys a metre at a time (<kbd>Shift</kbd>: ten); turned as one about their middle; given the same kind, roof or state in the tool’s options; made again beside themselves (<kbd>Ctrl</kbd> or <kbd>Cmd</kbd> + <kbd>D</kbd>, or «Copy beside»); and removed with <kbd>Delete</kbd>. All of it is undone a step at a time.
- **Turning from the keyboard and the wheel.** What is in hand, the building picked or the one about to be placed, is turned with <kbd>,</kbd> and <kbd>.</kbd> by 15° (<kbd>Shift</kbd>: 5°), with <kbd>R</kbd> by a quarter (<kbd>Shift</kbd>: back), and with <kbd>Shift</kbd> + the wheel by 5°. The keys are told by their place on the keyboard, so they are the same on a Russian one.

### Changed

- **A building placed is not picked.** A building just placed was left picked, and what is chosen in the tool’s options changes the picked one: choosing the kind of the next building rewrote the one that stood, a house into a church. Now nothing is picked after a building is placed, and what is chosen is the next one’s alone.
- **A picked building gives the next one its whole look.** A click on a building, then on open ground, places another like it: its kind, figure, tone and state, not only its size and roof.
- **A house takes its plots with it.** A house moved or turned takes its garden and yard with it; a house removed, its plots are removed too. Before, they stayed where they lay.
- **The Turn slider goes the full round.** It went to 180°; now to 359°, so a church can be turned end for end.
- **<kbd>R</kbd> turns in the Building tool.** There it no longer takes up Raise terrain; the other tools’ letters are as they were.

### Fixed

- **A wall leaves a round tower at any angle.** The length of wall on from a round tower was shown red and refused unless it left the tower nearly along or square to the length before it. A round tower was asked for room as the square about it.

## [1.5.1-alpha.2] — 2026-12-07

### Added

- **A harbour town stands on its harbour.** A town by the sea or a lake was a round town some way inland with one street down to the water. Now its square stands a block from the shore and the town lies in a half round along the water. Its quay runs the length of the waterfront, and on it: a paved wharf, piers out over the water, a crane, the customs house, a row of warehouses, the fish stalls, a shipwright’s shed with its slip and timber yard, and merchants’ houses by the quay. Three buildings are new in the Building tool’s lists: the customs house, the shipwright’s shed, the harbour crane.
- **A landing by the bridge.** A town about a bridge has a short quay from the bridge’s foot: a wharf, a pier, warehouses.
- **Fishing villages.** A village with a lake or the sea at its door is a fishing village: its street close along the shore, a boathouse with its jetty and net racks to every five houses, a pier of its own with a smokehouse at its foot. No garden comes down to the water, and it ploughs less than a village inland.
- **Farmsteads among a town’s fields.** A town’s fields had not a roof on them. Now a few farms stand among them, four to a town and up to ten to a great city, each with its house, barn, byre and yard, and a track to the town. Where the fields were drawn by hand, a farm stands in each of the larger outlines.
- **Suburbs before the gates.** A walled town has outgrown its wall: before six gates in ten the street goes on a hundred metres and more past the wall, with lanes and houses along it, an inn by the gate for those who come after it is shut, and a chapel in a large suburb.
- **A new town with a wall of its own.** A large suburb may be walled in its turn: its wall springs from the old wall’s towers and goes round it, so the town’s walls are two rounds grown together. The old gate is now within the town, the new town has a gate of its own, and the fields keep out of it. It comes by chance, more often the larger the town: ask for another plan to see one.
- **Buildings in building, ruins, empty lots.** No settlement is finished. Of a generated settlement’s plain houses a few are being built (walls up, the roof’s timbers bare, a scaffold beside), more of them at its edge; a few are ruins; and in a town a lot here and there lies empty in its row. The Building tool has a new setting, «It stands»: whole, being built, a ruin, for the building picked or the next one placed.

### Changed

- **The wall of a drawn town goes by the ground drawn.** The wall’s line was found by looking out from the town’s middle, so of a town drawn round a hill, or long and bent, only what the middle sees was walled. Now the wall follows the drawn ground round every bend. The part of a town on the far bank of its river, if it is large enough, has a wall of its own, from the water round to the water.
- **A gate where an old road goes through the wall.** A road that was on the map before the town went through the town’s wall with no gate. The wall now has a gate wherever such a road crosses it.

### Fixed

- **A street along a shore keeps to the shore.** A street laid along water drifted into it or inland, and a harbour’s quay came out short: the nearest water was told too coarsely. It is told to the metre now.
- **No water mill on the sea’s shore.** A water mill was set by any water. It now stands only by running water, a river no broader than 120 m.
- **Boathouses stand end on to the shore.** They stood by the way from the village’s middle, askew to the water.

## [1.5.1-alpha.1] — 2026-12-07

### Added

- **Draw where a settlement stands.** When a settlement is to be placed in a detail place, the bar that offers its sites has a new button, «Draw its ground». Outline where it is built, in one part or several and of any shape: bent round a hill, long by a winding river, on both banks of it. Outline its fields too, as many as you like: a farm of one house may have a dozen. Each outline is one stroke with the button held; the last can be taken away; then the plan is shown as for any site, and from the plan you can go back to the drawing. Either kind left undrawn is laid out by itself as before, and choosing among the offered sites is still the first thing offered. A village, a town and a lone stead all keep to what was drawn: the main street runs along the middle of the outline's length, streets go into its lobes, parts are joined by a street, over water by a bridge; a town is as large as its outline, and its wall follows it.
- **A road's point put near another road stands on it.** With the Road tool, a point put within a dozen pixels of another road stands on that road's line, and near its end on the end, at any zoom: junctions have no gaps and no stubs, without bringing the map close. This is so for a road clicked point by point, for both ends of one drawn in a stroke, and for a road's point dragged with Select. <kbd>Alt</kbd> puts a point where the pointer is. A new setting of the tool, on by default, «Same kind as the road it starts on»: a road begun on another takes its class, width, surface and line.
- **News of a smaller release, told quietly.** The What's new dialog has this release's two cards at its head. It is not opened for anyone: a dot on the top bar's button says there is something new, until the dialog is opened.

### Changed

- **Where roads meet close up, the junction is one paved place.** Roads were paved in the order they were made, so one lay across the other with its side courses and rim, as on a bridge over it. Now the greater road lies over the lesser, whenever they were made, and where two meet, the paving of each lies over the other's edge.
- **A town's wall ends at broad water, and its towers stand evenly.** The wall ran all along a river, towers a dozen metres apart, and shut the bank with its boats and jetties out of the town. Now, where a town comes down to water 40 m broad or more, the wall ends at the shore in a tower at the water's edge and the waterfront is open: streets come down to it, the boathouses stand within the town. Towers stand every 54 m of the wall's length, wherever it runs. A stream narrower than that the wall still stands behind.

### Fixed

- **A parish church no longer stands alone past the river.** What a town builds for itself (a parish church, a monastery, a hospital, barracks, stables, an inn) was put by a distance from the middle wherever the ground was free, and could land in the wood on the far bank with no way to it. It now stands by a street of the town, with dry ground between.

## [1.5.0-alpha.5] — 2026-12-07

### Fixed

- **A large settled map takes a third of the memory.** Open, a map of hundreds of built places held 3 GB of the browser tab's memory, near where a browser closes a tab. Two thirds of it was one list: the one by which trees are kept off roofs, garden beds and ploughed fields. It was sorted into squares sized for houses, and every plot was put into each square it reaches; a strip of the fields reaches a hundred. A plot is now sorted into squares of its own size, four at the most. Measured on a map of 701 places with 164 thousand plots: 3.0 GB before, 1.06 GB now. Trees stand where they stood.

## [1.5.0-alpha.4] — 2026-12-07

### Fixed

- **A large settled map moves and zooms smoothly.** On a map of hundreds of places and thousands of roads, turning the wheel stood still for a second and more at a time, and dragging the map close to the ground ran at a dozen frames a second. Three things took the time: the buildings of every place were drawn at every frame, on the screen or not; every road of the map was made again at each step of the zoom; and at every move of the pointer every road was gone through to tell which lies under it. Now what is off the screen is neither made nor drawn, and roads are made again a few to a frame. Measured on a map of 701 places and 5,484 roads: the wheel from the whole map down to the streets took 100 ms a frame in the mean and 1.3 s at the worst, and takes 18 ms and 67 ms; on a processor four times slower, 426 ms and 3.5 s before, 37 ms and 0.2 s now. The picture is the same.
- **Houses by the water no longer stand in it when their place is left.** Inside a place its shore was smooth and its houses stood dry; with the place left, the map drew another, fretted shore there, and the houses by it stood in the water. This showed in places that hold buildings but whose ground was never changed (buildings put by hand, or a map assembled outside the app). A place that holds a building or a plot now shows its own land whether it is entered or not, as a place with relief of its own does.

### Changed

- While the zoom is turned fast, a road may be drawn a little broader or thinner than it is to be for a fraction of a second, until its turn comes to be made again.
- What lies under the pointer (the status bar's height and coordinates) is told a dozen times a second, and once more where the pointer comes to rest.

## [1.5.0-alpha.3] — 2026-12-07

### Fixed

- **Water in a detail place no longer ends in a straight line at the place's edge.** A place laid its ground through the map's cells' own heights, while the map itself draws a smoother surface, on which a channel one cell wide is often not there at all: so a place could show a broad band of water where the map had shown dry land, cut off at its edge. A new place now stands on the ground the map draws, and a shore carries on from the map into the place. A place you have already worked in stays as it is (what you made in it stands on its old ground); to get the new ground there, make the place again.

### Changed

- **After a place is put down, Select is in hand** and the pointer no longer carries the frame of another place.
- **The way into a place is shown when it is made.** For twelve seconds a bar over the map names the new place and offers *Enter*.
- **A double click with Select enters a place.** On the selected road's or realm's own line a double click still adds a point, as before.
- The official site counts a place entered and by which way (the bar, a double click, the list of places). As before, nothing of a map is sent.

## [1.5.0-alpha.2] — 2026-12-07

### Changed

- **The official site counts a few more actions**, so we can see whether the new things are used: a settlement generated (what it is, a town's size, its people and faith, all from fixed lists), the steps on the way to one (sites offered, a site chosen, another plan, built, given up), a settlement removed or built anew, a land settled (how many places, in three ranges), a thing marked secret or covered with fog (what kind of thing), the lists of hidden and secret things used, and whether an exported image was made for the master or for the players. As before: no names, no places, nothing of a map's contents; self-hosted copies and forks count nothing. The table in the README's *Privacy and analytics* lists every one.

## [1.5.0-alpha.1] — 2026-12-07

**Cities are just beginning, and your ideas are wanted.** How should a city work on your map? What is missing? Tell us on [r/LoreMapper](https://www.reddit.com/r/LoreMapper/) or in a [GitHub issue](https://github.com/mercurial20/loremapper/issues/new/choose): your idea may shape what comes next.

### Added

- **Settlements** (alpha). A detail place can be given a settlement, laid out as such places were, which is then yours to change:
  - **A village**: its site chosen from the lie of the land (level dry ground, water at hand), one of the forms most of the world's villages have, houses of several plans, a plot behind each house and common fields about it.
  - **A town of three sizes**: a market town of some 400 buildings, a city of about a thousand, a great city of two thousand and more. A market square, streets in blocks, quarters, a wall with towers and gates (two walls about a great city), a harbour by the water, a castle on the height.
  - **You choose the site and see the plan first.** The best sites are offered, four at most, or click one of your own; the plan is shown before anything is built: *Build*, *Another plan*, *Another place*.
  - **A town with its country**: the town and villages about it, as many as the place has room for.
  - **What stands alone**: a farm, a fort, a castle with its hamlet, a monastery, the camps of two armies.
  - **A land settled whole.** *World → Place an area → A settled land*: drag a frame over a country, and towns, villages, castles, monasteries and lone farms are set where people would have settled, each in a place of its own, joined by roads. You are told how many before anything is built.
  - **Peoples and faiths**, chosen apart: a temperate country, a desert people, highlanders, a warm coast, nomads; a church, a mosque, a temple of the old gods, the open sky. Nomads pitch camps of felt tents; highlanders build in terraces up a hillside; a coast marks its harbour with a lighthouse. Left open, the land decides.
  - **Roads between settlements** are led by themselves, round broad water, as one net: a new road takes the roads that are there for as far as their ways agree.
  - **A settlement is taken away or built anew whole**, with its plots, fields, streets and roads; one step of undo brings it back.
- **Buildings by hand.** The Building tool (J) places a building of a chosen kind, shown in pictures by group (houses, farm, forest and water, trades, town, church, defence). By a road it stands beside the road, in a row with its neighbours; Shift + click builds along the whole road. Roofs of tile, thatch, slate, shingle and turf; round plans; plots laid and changed by hand.
- **Settlements on the map.** Where houses are too small to see, every group of buildings has a mark with its place's name; nearer, its chief buildings bear small signs.
- **Places a metre a cell** (alpha). A detail place now lies on a lattice of the world, about a metre a cell, held tile by tile, up to 10 by 10 km:
  - A place is **made by itself** under a brush finer than the world's grid, and **grows** to take a stroke begun by its edge.
  - The Detail area tool tells a place's **weight** before it is made; *Expand* makes a larger place around a place; a place's **frame can be changed** whatever was made in it.
  - A place has a **middle level** of ground (some 15 m a cell): it is shown from afar by it, and broad strokes are sculpted on it.
  - **A bar over the map** while a place is worked in: its name, what it is (a city, a village, a fort, a farm, a battle site, a castle, a monastery), what to generate, and the way out.
  - The Lake tool works in a place without its being entered.
- **Secrets, and a map for the players.** Asked for on r/LoreMapper.
  - **A secret mark.** A realm, a border, a road, a river, a map symbol and a name each have a button, *Keep secret*, beside the eye and the lock. A secret thing stays on your map as ever; it is left out of the picture made for the players. A realm is secret whole, all its pieces.
  - **The players' map.** *Export → Map image → The map is for: the master / the players*. The players' map covers fogged areas, as before, and now leaves the secret things out; the dialog tells how many there are. A secret realm takes its own stretches of border with it, and the borders it shares with realms the players know stay, so its neighbours stay closed. In every projection.
  - **Cover with fog.** A secret thing can be covered with fog of war in one click: over a realm's whole outline, along a line, about a symbol or a name. One step of undo.
  - **Hidden and Secret, under the layers.** Every hidden thing of a layer stands in a list under it, with a button to show it again and *Show all*; secret things have a list of their own. A click on a name selects the thing and takes the view to it.

### Changed

- **Farmland is fertile land.** The farmland biome no longer draws fields by itself: fields are a village's, laid about it. Farmland painted on older maps is drawn as fertile ground.
- The export's choice *Complete map / Revealed areas only* is now *The map is for: the master / the players*.
- A detail place is deleted only after a question.
- A great city is planned in a seventh of the time it took, and a building moved in a city of 1600 buildings is drawn again in about 4 ms.

### Fixed

- **A hidden realm, border or road could only be brought back with Undo**: hidden, it could not be clicked, so nothing could show it again. It stands in the *Hidden* list under its layer now.
- A river was drawn in two ways on the two sides of a place's frame.
- Trees stood in the water off a place's shore, and on a house's plot.
- Memory held for a minute and more after a place's buildings were drawn again: dragging a house about a city could hold hundreds of megabytes.

## [1.4.1-alpha.2] — 2026-12-04

### Added

- **The map close up.** On a flat map, zoomed in to a few metres a pixel and nearer, the land is no longer a colour with symbols on it:
  - **A forest** shows its glades from the middle distance; close up its tree symbols give way to trees of their true size, each at its own place, with bushes, fallen trunks, boulders and mushrooms among them.
  - **The ground of every biome** is drawn: grass with its tussocks, a forest's floor, sand, snow, rock, swamp and steppe. Where two biomes meet, the place is one ground or the other along an uneven line, not a band of blended colour hundreds of metres wide.
  - **The other biomes have things of their own**: tufts of grass on a meadow, dry tufts and bare bushes on a steppe, bushes and stones in a desert, reeds, hummocks and dead trees in a swamp, drifts and a fir under snow, stones on rock.
  - **Farmland is fields.** A field keeps a true size, some 150 m a side, and is of a kind fixed by its place: ploughland, grain, beds of vegetables, a vineyard, a meadow, fallow, an orchard. Fields lie straight, in districts of a couple of kilometres each turned its own way, with a road between districts and a cart track along every third bound; an orchard's trees stand in rows, a mown meadow's hay in stacks. Farmland ends along its fields' bounds.
  - **Roads are things of the ground**: trodden earth with two ruts and grass between them, gravel, setts, a trail the grass closes over; an uneven edge and a verge of worn ground beside it. Asphalt stays as it was.
  - **Bridges.** Where a road crosses a river it goes over a bridge, found by itself: wood for a trail and an earth road, stone with parapets for a made road, on piers where it is long.
  - **A river's bank** wanders a metre or two, its water pales over the last metres, a strand of wet ground lies along it; reeds stand in beds at the water's edge, stones on the bank. **Its water** is darker towards the middle, and the strokes of its current run downstream.
  - Two looks to choose from, *Display → Close-up look*: **Gouache**, or **Pen and wash**. *Display → River current* stops the running water (the map is drawn again and again while it runs).
- **Relief first under forest and snow.** The slope's light and shade are given more weight there, so the land's form is not lost under its cover.
- **Dry land under sea level.** *Lower terrain → Land lowered under sea level*: *Fills with water* (as before), or *Stays dry*: ground lowered under sea level where no sea or lake reaches it stays dry land, like the shores of the Caspian; lowered down to the water, it floods. The status bar tells such ground as "below sea level"; borders, realms, settlements, sources and rivers take it for land.
- **Lakes inside a detail area.** The Lake tool fills a hollow as the area's own ground has it, on its fine grid, and paints a lake's shape there; a lake of the world keeps a natural shore inside an area. The world knows the lakes made in areas: they are drawn from afar, stand in the list of waters and can be named.
- **Biomes painted inside a detail area** lie on the area's own fine grid: a field or a clearing a few metres across can be painted and rubbed out there, where the world's grid holds nothing finer than two of its cells.
- **The land's fine tiles** (an experiment, *Fine land* in the status bar): close up the shore is drawn from tiles of data worked out for the view, so its islets are in the data and can be picked.

### Changed

- A biome brush is never smaller than its grid can hold: a dab used to fall between the grid's cells and change nothing, or change a whole cell by chance.
- A river is picked on its water as it is drawn: a click on the land beside a narrow reach is a click on the land.
- No pause after a brush stroke in a detail area (it was up to a tenth of a second).
- Things of the land stand off a road by its true breadth, not by the breadth of its line from afar.

### Fixed

- **An island in a lake could not be selected**: the click chose the mainland beyond the water, and no shore was lit. A land's shore is lit along a lake as along the sea.
- **Selecting inside a detail area** goes by what the area draws: a selected lake glows across an area's edge, and a lake made in an area glows at all; a click on a lake asks the area's own water; an islet or a pond the area alone draws is found; a picked land lights its own shore, not scraps of the islets beside it.
- A broad river stood still inside a detail area while it ran on the world's map.
- A lake that ran off into the sea left its bed marked dry and the water standing as a wall beside it; water joined to a dry lowland now floods it.


## [1.4.1-alpha.1] — 2026-12-04

### Fixed

- **A detail area went blank close up.** Once a pixel was about half a metre of ground, the whole area was drawn as one dark surface until the view was drawn back. Its edge was faded by a mask as large as the area on the screen, which a graphics card stops holding past a certain size; the fade is now worked out with the map itself.
- **The height under the pointer inside a detail area** was the world's, as it stood before the area was sculpted. It is now the area's own.
- **A pit dug under sea level in the middle of the land could not be made a lake**: a click of the Lake tool answered that the water would run off. A click on the pit's water now fills the hollow it lies in.
- **A lake whose bed lies under sea level lost all its water** when its level was changed.
- The sea's shore line was drawn across a lake standing over ground under sea level.
- **A lake's shore is drawn where its ground meets its level**, and nowhere else. On a steep bed the map could draw an island over water metres deep, which the lake's depth under the pointer and a click knew nothing of.
- The glow of a selected lake ended in a straight edge inside the lake, close up.
- A river drawn as one line through a lake left the lake "still, no river in or out": such a lake is now an open one, with the river flowing in and out.

### Changed

- A brush's ring may be as small as two pixels on the screen (it was five): from the whole of a detail area a brush can be made small enough for its fine grid.

## [1.4.0-alpha.1] — 2026-12-03

### Added

- **Real land** (alpha), a second world generator: a flat map of 80 to 1000 km is laid of whole pieces of the real Earth, found to fit the map's own geography, turned, mirrored and sewn together; places people know at sight are not taken. The relief is read over the net while the map is made (the open Terrain Tiles dataset); without the net, and for other maps, it makes the land by rules of its own. Choose it in *Generate*; where a map is of its size, it is offered there with a click. The procedural generator of the last release is unchanged and is the one chosen at first. *Mountains' age* (Advanced settings) tells on Real land's worlds: young ranges high and sharp, ancient ones worn low.
- **A workspace by tasks.** Tasks on the left (World, Relief, Water, Climate, Countries, Names, Display), each with its own tools and layers; what is selected opens in a panel on the right, over the map.
- **Realms of several pieces.** A realm can be a mainland and its islands: one name, one colour, one border. *Add to the selected realm* makes what you draw one more piece of it. Neighbours share their borders, and a territory can be filled between borders already drawn.
- **Detail areas** (alpha, World → *Place an area*): a place from a few hundred metres to tens of kilometres across with a much finer grid of its own, down to about a metre a cell, and a deeper zoom. Its relief is made on the first edit inside it.
- **Roads**: a class, a true width in metres and a surface. From afar a road is a line; close up it is drawn as itself, as wide as it truly is.
- **Roads and rivers are separate layers**, each shown, hidden and locked by itself; a line on a hidden or locked layer is not picked, swept up by a selection frame or erased. The eraser takes river points and road points by separate switches. ([#2](https://github.com/mercurial20/loremapper/issues/2))
- **Any land or water can be picked** with Select, down to an islet or a pond a few metres across, and is lit along the shore the map draws; an island the map draws as one is one.
- Great maps: settlements by the land's area, names for the greatest rivers, as many rivers as the land holds (the least are left out from afar).
- Image export: *Shrink names* (off by default) writes names at the picture's own scale, as before.
- A count of the people using the app right now, kept by a small counter of our own; see *Privacy and analytics* in the README.

### Changed

- The editor opens with *Select & edit* in hand, not with the Raise brush.
- A brush's ring always fits the screen (the size you set comes back when the view has room for it), and its size is written over it.
- The height under the pointer is that of the land as drawn: land where the map shows land, water where it shows water; within a metre of sea level it is told to a tenth.
- Exported pictures write names as the screen shows them.
- Rivers have their true widths on maps made at their true size.
- A realm's edge, and a picked landmass's, run along the shore the map draws.
- The anonymous count of generated worlds says which generator made them.

### Fixed

- Two islands that touch only at a corner of the map's cells, with the sea drawn between them, are two.
- Wide river arcs and other river drawing faults close up.

### For older maps

- Maps and projects of earlier versions open as they were. Roads get a layer of their own, left as the layer they shared with the rivers was.
- The project format is now version 11: maps saved by this release need 1.4.0 or later.

## [1.3.1-alpha.4] — 2026-11-05

### Added

- **Adaptive size for names** (*Adaptive size* in a name group's style, or a name's own): an adaptive name keeps its group's size on screen. Zoomed in, it does not grow past it, so the land shows (peaks are small markers again); zoomed out, it stays readable, and hides when what it names, an island, a lake or a river, is smaller on screen than the name. Where adaptive names crowd, larger lands and waters come first, then rivers, then peaks. On by default for lands, waters (with rivers) and peaks; off for objects and free labels. Each group sets its smallest and largest size on screen.

## [1.3.1-alpha.3] — 2026-11-04

### Changed

- **Rivers are drawn at a width on the map** (in metres or km, from the tool's *Width on the map*), the same whatever the zoom they are drawn at. A river drawn to join another starts narrower than the river it joins, so tributaries no longer come out as threads or as wide as their river.
- **Rivers keep their width whatever joins them**, by default. *Widen below tributaries* in a river's panel makes it widen below each one; its width is then its width at the mouth (*Width at the mouth*), so a river with many tributaries can still be made thinner or wider, and they only decide where it widens on the way. Rivers with tributaries on older maps are set to widen, so they look as they did.

### Fixed

- Rivers seen close up: no more spikes, barbs or notches where rivers join or bend, no gaps where a tributary meets its river, and thin rivers follow their bends and loops. Each cell of the map now keeps a short, checked piece of the two nearest rivers, so no water is drawn beside a river however thin it is.
- Below a confluence a river widens over at least a cell, not in a step.
- Rivers no longer loop back on themselves where their points are unevenly spaced (for example where a tributary joins).

## [1.3.1-alpha.2] — 2026-10-31

### Added

- **Names on the map in groups** (right panel → *Names on the map*): Lands, Waters, Objects, Peaks and Labels, and groups of your own. A group sets the font, size on the map, colour, capitals, italic and halo of all its names; any name can change any of them for itself and go back to its group's. A group can be hidden, or pinned to show even when its names are too small to read.
- **Objects write their names under them**, and rivers and roads along them, in the style of their group. A name goes where its object or river goes and is gone with it. Drag a selected object's name to move it, a river's to slide it along.
- **Names tied to what they name**: *Write name on map* for a land or a sea makes a label that follows the region's name and is hidden when the region is gone.
- **Resize handles on all sides** of a selected symbol, as in a picture editor: a corner keeps its proportions (Shift: free), a side stretches it, Alt works from the centre. Width and height in the panel in km, and *Restore proportions*.

### Changed

- **Symbols are placed at a size on the map** (in km, from the tool's *Size on the map*), the same at any zoom, and keep it.
- **Names too small to read are hidden** as you zoom out and come back as you zoom in; where they crowd, the more important ones win, and peak markers keep clear of names. Exports show what is readable at their size.
- Older maps: a label written by hand beside an object with the same name becomes the object's name, where it was and as it looked.

### Fixed

- Peak markers on flat maps could vanish near the edge of the view when it was off the map's centre.

## [1.3.1-alpha.1] — 2026-10-31

### Added

- **A new world generator.** Flat maps up to 10,000 km are made at their true size: a mountain range is 100–200 km wide on a map of any size, and a bigger map shows more of the land's forms, each of its own size, not one blown up.
  - Plains and hill country are a smooth land with a branching network of valleys cut into it, deeper and wider the more water they carry, flat-floored along big rivers.
  - Ranges have valleys along them (cut in bands of softer rock), side valleys down their ridges, foothills, and a width that varies along them.
  - Rivers start in the uplands of their basins, carry water off the map over its edges, and are as wide as the water they carry.
  - Islands rise steeply from their shores, with a massif or volcanoes cut by gullies; rifts are grabens with narrow lakes.
  - Big maps have continents of real size with seas between them, shelves as wide as the land behind them, and few seas shut in by the land.
- **Presets for small maps** (under 3000 km): part of a continent, coast, peninsula, inland, island, island and islets, archipelago, inner sea, meteorite crater.
- **Wind and climate on flat maps** (*Advanced settings*): where the wind blows from, its strength, humidity and temperature. Slopes facing it are wet, the land behind a range lies in its rain shadow; a region's climate and biomes follow its true size.
- **Generated mountains are ranges** you can select and edit like drawn ones. New setting *Mountain ranges*: how much of the land they cover. *Width varies* for drawn ranges.
- **Water from a source** (alpha, River tool → *From a source*): place a source and its water finds its way: rivers follow the slope, meander and leave oxbow lakes, fill hollows into lakes and run on through them, losing water on the way in dry land; marshes can be painted; all sources can be run again after terrain edits.
- **What's new**: a short tour of a release's news, shown once after an update (and from the top bar).

### Changed

- Generator defaults are in the middle, as on Earth; small maps have lower peaks by default (big maps and planets as before).
- *Hills* sets the relief between the ranges: from flat plains to rugged hill country.
- The height view's shading is exaggerated less on flat maps' finer cells, so plains no longer look mountainous.
- Planets: fewer seas shut in by the land and blotches of shallow sea; shelves as wide as Earth's; a smooth sea floor; *Inner sea* reliably makes one.
- Generating a small map is about twice as fast.

### Fixed

- Parallel 45° streaks and stepped valley sides in generated relief.
- Biomes on flat maps measured slopes with a planet's cell size: marshes and fields everywhere.
- Moist strips of forest across the map along the wind.
- Coasts on high-detail maps in steps two cells across; ledges and rays on the sea floor round islands.

## [1.2.3-alpha.3] — 2026-10-16

### Added

- **Mountain ranges drawn as lines** (alpha, now the default in the Mountain ranges tool). Draw a range's crest; start or end a line on another crest to branch off it. Rivers then carve the range into ridges and valleys (stream-power erosion), and ranges that touch are carved together, with valleys between parallel chains. Each range has its height, width, irregularity and asymmetry, *Another variant*, and *Bake into terrain* to sculpt it further with the brushes. The previous brush stays available.
- **Raise: Erosion method** (alpha): paint where land rises and rivers carve it into ridges and valleys. *Classic* stays the default.
- **Lakes with their own water level** (Lake tool, <kbd>K</kbd>):
  - *Fill a hollow*: a click fills a hollow up to the lowest point of its rim, so the shore follows the land;
  - *Paint*: the shore follows the brush, the bed is cut below the water; painting on from a lake extends it, and water painted into the sea becomes a bay;
  - shores look like the sea's: fractal detail, coast line and ripples; deeper water is darker;
  - a selected lake shows its area and depth, and its level can be lowered or raised up to where it would spill (*Fill to the brim*).
- **Rivers as one network with the sea and lakes.** Rivers are now drawn as the map's water: a river's mouth opens into the sea or a lake without a line across it, and a tributary flows into its river without a seam. Below each tributary the river widens. While drawing, a river's end snaps to the shore of the sea or a lake, or onto another river; a river drawn from its mouth upstream is turned around.
- **One way to select anything.** *Select* <kbd>V</kbd> now picks objects, rivers, roads, realms and labels, and also lakes, islands, continents and seas. Click it again or press Esc to let go; switching to a tool that does not work on it lets go too. Islands inside lakes are islands of their own.

### Changed

- *Info* is part of *Select* (<kbd>I</kbd> still switches to it); hovering shows what is under the cursor below the map.
- Rivers take the colour of the map's water; a river no longer has a colour of its own.
- The River tool draws paths only; the water-painting brush is replaced by the Lake tool's *Paint*. Water painted earlier stays on the map.
- Classic brush presets no longer have ragged edges.

## [1.2.3-alpha.2] — 2026-10-15

### Fixed

- **No more noisy bumps when zoomed in.** The terrain's shading drew a fine relief texture of its own that was not in the heights: worm-like bumps that grew stronger on high ground, however flat, and looked like noise at close zoom. It is off; what you see when zoomed in is the land as it is. Real fine detail will come from the heights themselves in a later version.
- Generated regional maps get gentler fine relief, scaled to the size of a cell, so their plains no longer look like badlands. This only affects newly generated worlds.

## [1.2.3-alpha.1] — 2026-10-15

### Added

- **Russian interface.** Every text in the app is now translatable, and Russian is the first language besides English:
  - new visitors whose browser prefers Russian (or Belarusian or Kazakh) over English get it right away, and the welcome screen has a language menu next to the km/mi switch;
  - while drawing, the same menu sits next to km/mi in the top bar; switching is instant and remembered in this browser;
  - numbers follow the language (`1 234,5` in Russian), and so do peak heights and measurements on the map.

  Translations use i18next with one JSON file per language in `src/i18n/locales/`, keyed by the English text. `npm run i18n` brings the files in line with the code; a test fails when a text has no translation or a translation drops a `{placeholder}`. Built-in worlds, map styles, projections, tools, biomes and the built-in icons are translated too; names you type are never changed.
- **Paint rivers with a brush** (alpha). The River tool <kbd>W</kbd> now paints water like a brush, by default: any width, so the same brush makes streams, wide rivers and lakes, and Shift or Alt erases. Painted water is stored at four times the terrain's resolution, so a river can be much narrower than a terrain cell: down to about 60 m on a 500 km map. Water follows the map style and the *Rivers & roads* layer (visibility and opacity). The previous smooth tapering river stays available as *Path*. An *alpha* mark beside *Brush* says the tool is still being tested.
- **Rivers shape the land like real rivers.** *Carve a valley* (on by default, in the River tool) follows river geomorphology:
  - the river runs downhill all the way: from its outlet (the sea, the map's edge, or its lowest point) it settles on a graded, concave profile, steep near the sources and gentle near the mouth (Flint's and Hack's laws). A hill across its course is cut into a gorge, a deep basin on the way stays as a lake, and low sills between hollows are cut through;
  - valley sides then settle to the steepness of the hillslopes around, so a deep cut opens a wide V-shaped valley and a shallow one a gentle dip;
  - lowland rivers get a flat floodplain a little above their bed, wider for bigger rivers.

  It only ever lowers the land, never into the sea, and running it again on the same river changes nothing. It works for painted rivers and for rivers drawn as a path, and one undo removes the river and its valley together.
- **Softer forest edges.** Forests and other painted biomes now thin out gradually towards their edges instead of ending in a hard line, and the trees fade into the open land around them. *View → Biome edges* sets how soft the edges are, from *Crisp* to *Very soft* (saved with the map).

### Changed

- **Smoother on modest laptops.** Profiling a generated planet (4096 × 2048) showed the main thread busy in small bursts that add up to stutters on slower machines; the app's own code now spends about four times less processor time while panning, zooming and painting (6.9 s → 1.75 s in the profiled session), and the page's main thread is busy less than half as long:
  - the mini globe kept its turned picture and redraws only the outline of the view, turning at most about eight times a second while the view moves (it used to project its 118 000 pixels on every frame of a pan);
  - the mini globe's picture of the planet is refreshed once editing pauses for 1.5 s instead of between brush strokes (reading the picture back from the graphics card stalls it);
  - numbers are formatted with one cached formatter per language, instead of a new one for each peak height on each frame;
  - the header measures its layout only when its texts or the window's width change, not on every re-render.
- Smaller brushes: the smallest brush now reaches a single cell of the layer it paints (half a cell for terrain, an eighth of a terrain cell for rivers). On a 500 km map that is about 120 m for terrain and 30 m for rivers.
- Generating a whole new world clears painted rivers, which would otherwise run across the new land.
- The header fits its contents to the window width in any language, hiding link labels, then the wordmark, then the view chips (also in *View*), then button labels as space runs out.
- Painting a biome with a soft brush no longer saturates to full strength at the brush edge over repeated dabs.
- The project format is now version 3 (a layer of painted water). Maps and `.loremap` files from earlier versions open unchanged; maps saved by this version need 1.2.3 or later.

## [1.2.2-alpha.1] — 2026-10-12

### Added

- **Reference image for tracing.** *Layers → Add reference image…* lays a PNG, JPEG or WebP picture over the map, for example a map made in another tool, so you can trace its coasts with the brushes:
  - adjustable opacity, *Move & resize* (drag it, drag a corner; Shift frees the proportions), *Fit* and *Stretch to map*, lock, show/hide, replace and remove, all undoable;
  - it sits on the terrain, under borders, rivers and symbols, and never changes the terrain;
  - it is saved with the map and inside `.loremap` files, and stays out of the icon library;
  - *Include in image exports* (on by default) decides whether exported pictures show it; the same switch is in *Export → Map image*;
  - *Export → Editable project* can leave the picture out of that one file (its size is shown), while the map in the browser keeps it.
- **A few more anonymous counts on the official site.** Besides the five existing events: a project was imported, a reference image added, *Share on r/LoreMapper* clicked, a tool / map style / projection used (once per visit for each), and generating, exporting or importing failed. Existing events gain fixed labels: the map type and how it was started, the kind of world and realism level, the export format and projection. Every property and value is checked against a fixed list before sending (anything else becomes "other"); nothing a user types, no map content, sizes, seeds or error messages, and built-in worlds are counted without their names. The README lists every event.
- **Sand planet** and **Snow planet** presets in *Generate*: worlds without water. The old ocean basins become lowlands (sand seas or snowfields), mountain ranges and plateaus keep their relief, bare rock shows on slopes (and, on the snow planet, in windswept patches), and there are no rivers. Each pick starts from a new seed. Other presets build exactly the same worlds as before.

## [1.2.1-alpha.1] — 2026-10-11

### Added

- **Minimal product analytics on the official site.** Five anonymous event counts (a map was created, a world generated, a map edited, a saved map reopened, a map exported), sent with PostHog only from mercurial20.github.io/loremapper. Events carry no properties beyond what PostHog needs to accept them; nothing is stored in the browser, the anonymous ID lasts one page load, and no person profiles are created. Browsers sending Global Privacy Control or Do Not Track are skipped. The SDK loads lazily in its smallest build, without autocapture, replay, surveys or remote scripts. Self-hosted copies and forks are unaffected. See *Privacy and analytics* in the README.

## [1.2.0-alpha.1] — 2026-10-11

An early look at map projections: view a planet as a globe, a polar map or
a world map, keep a mini globe in the corner, and export in any of them.

### Added

- **Mini globe.** A small globe in the corner of planet maps shows the whole world with the part on screen outlined. It turns to follow the view (or shows the north or south pole from above), refreshes a moment after edits, and a click moves the view there. It can be hidden.
- **Look at a planet in other projections, live.** *View → Projection* shows the map as a globe, a polar (azimuthal) map, Gott's double-sided disks, Equal Earth, Mollweide or Mercator. Drag to turn the globe or move around, scroll or pinch to zoom; Info and the status bar keep working, and phones and tablets can use it too. It's for looking: picking an editing tool brings back the editable equirectangular map, and the map's data never changes. Export starts from the projection and centre on screen.
- **Export planets in other map projections.** *Export → Map image* now offers, besides the editor's own equirectangular grid:
  - **Equal Earth** and **Mollweide**, world maps with true areas;
  - **Mercator**, with true shapes (cut at 85°);
  - **Globe** (orthographic), the planet as seen from space;
  - **Azimuthal** (equidistant), centred on a pole or anywhere, showing one hemisphere or the whole planet;
  - **Gott double-sided** (Gott, Goldberg & Vanderbei, 2021), the northern and southern hemispheres as two disks that meet along the equator.

  A live preview shows the result; drag it to turn the globe or move the centre. Terrain, biomes and the players' fog are reprojected; rivers, roads, borders, symbols, labels and peaks are drawn in the projection itself, so text stays upright and sharp. Images go up to 8192 px wide.

### Fixed

- Map label font lists were changed in place by the renderer, which could leave later text in a fallback font.

## [1.1.0] — 2026-10-11

Flat maps and built-in worlds, a generator that shapes relief like real
geology, eight map styles, global units and a viewer for phones and tablets.

### Added

- **Welcome screen on first launch.** It offers **Generate a world**, a **Built-in world** or an **Empty map**; the same choices back **Maps → New map**. A browser that already has maps opens the last one as before.
- **Flat maps:**
  - rectangles of fixed physical size (default 500 × 500 km, or 400 × 400 mi in imperial), any aspect ratio;
  - uniform scale, no poles and no wrapping, with planar distances and areas;
  - all tools work on them, as do Lands & seas and export;
  - the generator builds them as a patch of a virtual planet, so tectonics, rivers and biomes carry over, and adds a climate zone setting.
- **Built-in worlds:** *The Inner Sea*, *The Walled Isle*, *The Thousand Isles* and *The Spine of the World* as flat maps, and three planets drawn from science: *Pangaea* (Earth 250 million years ago), *Pangaea Proxima* (Christopher Scotese's forecast for 250 million years from now) and *The Eyeball World* (a tidally locked planet with an ocean under its unmoving sun and a frozen night side). Each is a sketch of land, seas, ranges and climate regions that the generator turns into full relief, rivers, biomes and towns. **Suggest a world** opens a GitHub form for new ones (original settings only).
- **Built-in worlds can bring realms, places and names:** realm borders are traced along the generated coast, every land cell belongs to one realm, and places come with their name labels.
- **Cyrillic and Greek map labels** use Garamond where the display or old-hand fonts have no such letters, instead of a system font.
- **Share on r/LoreMapper:** after a map image is saved, a small dialog offers to post it on the subreddit (Reddit opens in a new tab; nothing is uploaded from Loremapper). It can be turned off with *Don’t ask again*.
- **Four new map styles:** *Anime* (cel-shaded bands, flat colour levels, bold outlines), *Strategy game*, *Pixel art* and *Antique engraving* (shadows drawn as hatching).
- **A simpler View menu:** styles as small previews in one grid, one relief slider, and map overlays as on/off chips whose settings appear only when they're on.
- **Global metric / imperial switch** in the top bar (km, km², m / mi, mi², ft). It applies everywhere and is remembered; stored maps never change.
- **"Repeat map horizontally"** view option for planets.
- **Read-only viewer on phones and tablets:**
  - pan, pinch zoom, tap for region or feature info, and layer visibility;
  - edits are refused in the logic, not just hidden;
  - a one-line note points to the desktop for editing.
  - the map gets the whole screen: the panel starts hidden and opens from its button or when you tap the map; closing a card tucks it away again.
- **Community links** always visible in the top bar: GitHub and Reddit (with labels on wide screens) and a feedback button for bug reports and suggestions.
- **Info tool** (<kbd>I</kbd>): point at land or water to see its name and area in the status bar; click it for its card, which closes with ✕ or <kbd>Esc</kbd>. Dragging with it pans.
- **Hide the right panel** with the button at the top right of the map or <kbd>\\</kbd>, for more room; the choice is remembered.
- **Kinds of land for the Raise brush:** Plains (the default), Hills, Plateau and Mountains. Plains, hills and plateaus level off at a natural height instead of rising forever, so a beginner's first strokes make believable lowlands. Moving a slider turns the choice into Custom.

### Changed

- **World generator version 3: relief from uplift and erosion.** Plate tectonics now sets how fast each region rises, and the heights are the steady state of that uplift against river incision (the stream-power law, after Cordonnier et al. 2016 and Tzathas et al. 2024). Ranges get branching valleys and sharp ridges, plains stay low, and wetter land wears lower. Compared with Earth's relief (ETOPO1) at the same resolution, generated worlds now match:
  - its distribution of land elevations (mean ≈ 600–650 m, Earth ≈ 690 m, with a similar share of lowland below 200 m);
  - its slopes (median ≈ 2.0–2.3 m/km, Earth 2.55, against 1.0–1.4 before);
  - its river-basin shape: Hack's exponent ≈ 0.45–0.47, against 0.39–0.45 before and Earth's 0.56.

  The same seed builds a different world than in version 2.
- **More natural plates and coasts.** Plate sizes follow a power law, as on Earth (a few giant plates among many small ones). Coastal noise has more octaves, so coasts are more irregular.
- **Calibrated temperatures and snow line.** Sea-level temperatures by latitude follow Earth's zonal means (≈ 10 °C at 45°), and permanent snow starts around a −6 °C annual mean (≈ 2,800 m in mid-latitudes, like the Alps).
- **Gravity suggests a mountain height.** Map settings show how tall mountains could stand at the planet's gravity (Everest scaled by 1 / g) and can apply it as the maximum elevation.
- **Ocean currents and dry summers in generated climates.** Wind-driven gyres put cold currents off western coasts in the subtropics (coastal deserts) and warm ones off eastern coasts (humid subtropics), and flip at high latitudes. Western coasts at 30–45° get Mediterranean dry summers, with scrub and grassland rather than forest.
- New planets default to Earth's radius, 6,371 km. Existing maps keep their own.
- Hill shading defaults to 30% for new maps (it was 85%): ranges stay readable without the relief overwhelming the map. Existing maps keep their setting.
- A click on empty map with the Select tool now only clears the selection; measuring land and water moved to the Info tool.
- Generated rivers follow the lowest ground under them, meet nearby river beds, and end where they first reach the sea.

### Fixed

- **Painting on flat maps is fast again.** The search for summits used a radius in kilometres that, on a fine flat grid, spanned over a thousand cells; it now scales with the map, and an edit's main-thread work dropped from about 10 s to 0.1 s.
- **No more lag when selecting a large landmass.** The outline is now traced once in the analysis worker and simplified per zoom step. On a 8192 × 4096 map, zoom frames with an outline went from a 117 ms p95 to 17 ms, with no main-thread long tasks.

### Compatibility

- **Project format 2.** Older projects open as planets with the radius they were made with; their terrain, biomes, objects, paths, borders, labels and view are unchanged. Both `.loremap` files and browser-saved maps are migrated.

## [1.0.0-beta.2] — 2026-10-10

A new world generator that builds planets from plate tectonics, climate and
rivers, and a tool that measures continents, islands, seas and lakes.

### Added

- Steppe biome (key <kbd>8</kbd> in the biome brush).
- **Sizes of continents, islands, seas and lakes:**
  - with the Select tool, click land or water to outline it and see its true area, coastline, highest or deepest point, extent and realms;
  - give it a name and write the name on the map;
  - **Lands & seas** lists every landmass and water body by size;
  - territories show the land area inside their border;
  - metric / imperial switch (km², km, m or mi², mi, ft).
- Automatic deployment to GitHub Pages on every push to `main`
  (<https://mercurial20.github.io/loremapper/>), via `.github/workflows/pages.yml`.
- `BASE_PATH` build variable for serving the app from a sub-path
  (e.g. `BASE_PATH=/maps/ npm run build`).
- Search and link-preview metadata: page title and description, canonical URL,
  Open Graph and Twitter/X cards with a 1200×630 preview image, Schema.org
  `WebApplication` data, Apple touch icon, `robots.txt` and `sitemap.xml`.
- Cloudflare Web Analytics on the official GitHub Pages site only, enabled by the
  `CF_BEACON_TOKEN` build variable. Docker, npm and fork builds include no
  analytics. Map data is never sent.
- `CODEOWNERS` file.

### Changed

- **New world generator.** The world is built by plate tectonics on the sphere:
  - Continents ride on plates. Mountain ranges, volcanic island arcs and trenches form where plates collide; ridges and rift seas form where they part.
  - The world type is now guaranteed: a supercontinent is one landmass, continents are separate, and an ocean world has only islands.
  - Flat plains, steppes and plateaus, with hills and peaks gathered in mountain belts.
  - Wind-driven climate with rain shadows.
  - Rivers drain real basins, have tributaries and always run downhill in their own valleys.
  - Biomes follow climate, relief and water.
  - Settlements are placed logically: towns on rivers and coasts, castles on hills, towers in passes.
- **New Generate dialog:**
  - world types plus templates: Old & New World, Inner sea, Polar continent, Shattered continent, Mainland & isles;
  - a live preview and six seed variants;
  - realism levels Easy, Medium, High and Ultra, with erosion at the higher levels;
  - advanced settings for temperature, rainfall, hills and river count;
  - a Cancel button with progress while generating.
- **Different worlds from old seeds.** Seeds from 1.0.0-beta.1 now produce different worlds. Within a version, one seed and one set of settings always give one world.
- **Old rivers removed on regeneration.** Generating a whole planet now replaces previously generated rivers; drawn roads, borders and labels stay.

### Fixed

- **No more grid pattern when zoomed in.** Close-up shading was faceted along terrain cells; it now uses a smooth gradient.
- **Flat land stays flat.** Flat land no longer gets artificial bumps.
- **No phantom coastlines.** Steep underwater slopes no longer show coastline ink.

## [1.0.0-beta.1] — 2026-10-09

First public beta.

### Added

- Browser-based fantasy world map editor: React 19, PixiJS 8 (WebGL 2), Zustand, IndexedDB.
- Equirectangular planet (default radius 7,410 km, ≈690 million km²) with seamless longitude wrap, latitude-correct brush sizes, scale bar and great-circle distance measuring.
- Elevation in metres with configurable sea level; Raise, Lower, Mountain-range, Smooth and Flatten brushes with radius, strength, falloff, per-stroke cap and edge roughness.
- Automatic peak detection with elevations; naming, designating and removing peaks.
- Contours, hypsometric height overlay, lat/long grid; four map styles (parchment, fantasy atlas, clean political, shaded relief).
- Biome painting (grassland, forest, farmland, desert, swamp, snow, rock).
- Seeded generation of continents, a supercontinent, islands and archipelagos, with optional biomes, rivers and named settlements.
- Editable rivers and roads, territories (kingdoms, khaganates, republics, empires, tribes, independent cities) and map labels.
- 57 built-in vector map assets; import of PNG, WebP and SVG assets into a persistent library with categories.
- Object placement and stamp brush; per-object size, rotation, opacity, layer, z-order, lock, hide, name, description and metadata.
- Fog of war with hide/reveal brushes and an editor “see through fog” toggle.
- Layers panel, undo/redo, keyboard shortcuts, automatic saving, multiple maps.
- Export to PNG (current view or whole planet, complete map or revealed areas only), 16/8-bit heightmap PNG, and `.loremap` project archives with re-import.
- Docker image (nginx) and `compose.yaml` for one-command self-hosting.

[Unreleased]: https://github.com/mercurial20/loremapper/compare/v1.6.0-alpha.3...HEAD
[1.6.0-alpha.3]: https://github.com/mercurial20/loremapper/compare/v1.6.0-alpha.2...v1.6.0-alpha.3
[1.6.0-alpha.2]: https://github.com/mercurial20/loremapper/compare/v1.6.0-alpha.1...v1.6.0-alpha.2
[1.6.0-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.9-alpha.1...v1.6.0-alpha.1
[1.5.9-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.8-alpha.1...v1.5.9-alpha.1
[1.5.8-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.7-alpha.2...v1.5.8-alpha.1
[1.5.7-alpha.2]: https://github.com/mercurial20/loremapper/compare/v1.5.7-alpha.1...v1.5.7-alpha.2
[1.5.7-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.6-alpha.1...v1.5.7-alpha.1
[1.5.6-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.5-alpha.3...v1.5.6-alpha.1
[1.5.5-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.4-alpha.2...v1.5.5-alpha.1
[1.5.4-alpha.2]: https://github.com/mercurial20/loremapper/compare/v1.5.4-alpha.1...v1.5.4-alpha.2
[1.5.4-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.3-alpha.1...v1.5.4-alpha.1
[1.5.3-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.2-alpha.1...v1.5.3-alpha.1
[1.5.2-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.1-alpha.2...v1.5.2-alpha.1
[1.5.1-alpha.2]: https://github.com/mercurial20/loremapper/compare/v1.5.1-alpha.1...v1.5.1-alpha.2
[1.5.1-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.5.0-alpha.5...v1.5.1-alpha.1
[1.5.0-alpha.5]: https://github.com/mercurial20/loremapper/compare/v1.5.0-alpha.4...v1.5.0-alpha.5
[1.5.0-alpha.4]: https://github.com/mercurial20/loremapper/compare/v1.5.0-alpha.3...v1.5.0-alpha.4
[1.5.0-alpha.3]: https://github.com/mercurial20/loremapper/compare/v1.5.0-alpha.2...v1.5.0-alpha.3
[1.5.0-alpha.2]: https://github.com/mercurial20/loremapper/compare/v1.5.0-alpha.1...v1.5.0-alpha.2
[1.5.0-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.4.1-alpha.2...v1.5.0-alpha.1
[1.3.1-alpha.4]: https://github.com/mercurial20/loremapper/compare/v1.3.1-alpha.3...v1.3.1-alpha.4
[1.3.1-alpha.3]: https://github.com/mercurial20/loremapper/compare/v1.3.1-alpha.2...v1.3.1-alpha.3
[1.3.1-alpha.2]: https://github.com/mercurial20/loremapper/compare/v1.3.1-alpha.1...v1.3.1-alpha.2
[1.3.1-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.2.3-alpha.3...v1.3.1-alpha.1
[1.2.3-alpha.3]: https://github.com/mercurial20/loremapper/compare/v1.2.3-alpha.2...v1.2.3-alpha.3
[1.2.3-alpha.2]: https://github.com/mercurial20/loremapper/compare/v1.2.3-alpha.1...v1.2.3-alpha.2
[1.2.3-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.2.2-alpha.1...v1.2.3-alpha.1
[1.2.2-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.2.1-alpha.1...v1.2.2-alpha.1
[1.2.1-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.2.0-alpha.1...v1.2.1-alpha.1
[1.2.0-alpha.1]: https://github.com/mercurial20/loremapper/compare/v1.1.0...v1.2.0-alpha.1
[1.1.0]: https://github.com/mercurial20/loremapper/compare/v1.0.0-beta.2...v1.1.0
[1.0.0-beta.2]: https://github.com/mercurial20/loremapper/compare/v1.0.0-beta.1...v1.0.0-beta.2
[1.0.0-beta.1]: https://github.com/mercurial20/loremapper/releases/tag/v1.0.0-beta.1
