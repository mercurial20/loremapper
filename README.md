<div align="center">

<img src="docs/images/logo.svg" width="96" alt="Loremapper logo" />

# Loremapper

**Draw the world your stories happen in.**

A free fantasy map editor that runs in your browser: on a computer, a tablet or a phone.<br/>
Sculpt real terrain, paint forests and deserts, draw rivers, roads and borders,<br/>
drop in castles and dragons, and hide the unexplored under fog of war.

[![Version](https://img.shields.io/badge/version-1.6.0--alpha.4-e6a94f)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-3f8f5a)](LICENSE)
[![Try it online](https://img.shields.io/badge/try%20it-online-e6a94f?logo=github)](https://mercurial20.github.io/loremapper/)
[![Self-hosted](https://img.shields.io/badge/self--hosted-docker%20compose%20up-2f5d9a)](#b-docker)
[![Local-first](https://img.shields.io/badge/your%20maps-stay%20on%20your%20computer-6b4f9a)](#-where-your-maps-live)
[![Non-commercial](https://img.shields.io/badge/non--commercial-hobby%20project-8f3a5c)](#-a-non-commercial-project)

**[▶ Open the app](https://mercurial20.github.io/loremapper/)** · [Quick start](#-quick-start) · [First map in 5 minutes](#-your-first-map-in-5-minutes) · [Features](#-features) · [Saving & export](#-saving-backups-and-export) · [Report a bug](https://github.com/mercurial20/loremapper/issues/new/choose) · [Support on Ko-fi](https://ko-fi.com/loremapper)

<br/>

<img src="docs/images/hero.jpg" alt="Loremapper: an island kingdom with mountains, forests, a river, a road, settlements, a dashed border, labels and fog of war" />

</div>

## ✨ Why Loremapper?

- **Terrain is real, not just painted.** Every point has an elevation in metres. Mountains cast shade, peaks label themselves ("7,192 m"), coastlines follow the sea level, and contour lines come for free.
- **Start from an empty ocean, a seed or a built-in world.** Sculpt by hand, or type a seed like `amber-drake-7` and get a whole planet built by plate tectonics: ranges with branching valleys where plates collide, rivers that drain real basins, and deserts, steppes, forests and farmland where winds and ocean currents put them. Or begin from a ready-made world such as *Pangaea* or *The Walled Isle*. Then keep editing everything by hand.
- **A planet or a flat map.** Make a whole round world, or a flat map of a kingdom or region (say 500 × 500 km).
- **Your art is welcome.** It ships with 57 illustrated map icons, and you can drop in your own PNG, WebP or SVG files. They stay in your library.
- **Built for game masters.** Paint fog of war over unexplored lands and export a player-safe version of the map.
- **Your maps never leave your device.** There's no account and no cloud. Maps are saved automatically in your browser. Use it [online](https://mercurial20.github.io/loremapper/) with nothing to install, or run your own copy with one command.

<p align="center">
  <img src="docs/images/sculpting.gif" width="680" alt="Animation: raising an island from the ocean, building a mountain range, painting a forest and drawing a river" /><br/>
  <sub>Raising an island, building a mountain range, painting a forest and drawing a river: about 30 seconds of real editing.</sub>
</p>

## 💛 A non-commercial project

Loremapper is a hobby project made for the worldbuilding and tabletop community.
It is **not developed for commercial purposes**: there is no paid version, no
premium features, no ads, and no tracking of you or your maps. The code is
open under the [MIT License](LICENSE).

If Loremapper is of use to you, you can [support it on Ko-fi](https://ko-fi.com/loremapper). It is
voluntary and unlocks nothing: everything is free for everyone, whether they give or not.

The fine relief drawn when you zoom in comes from small patches of real land, cut from the open
[Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) dataset (SRTM, GMTED2010, ETOPO1 and
other public elevation sources; see [public/relief/ATTRIBUTION.md](public/relief/ATTRIBUTION.md)).

The maps of the real world are made from the same heights, with seas, lakes and rivers by Natural Earth,
summits by Wikidata and the climate by NASA POWER and TerraClimate: see
[public/real-world/ATTRIBUTION.md](public/real-world/ATTRIBUTION.md).

> **Still in alpha.** Loremapper works and has been tested (see [Testing](#-testing-done-for-this-release)), but expect rough edges.
> Please [back up](#-saving-backups-and-export) maps you care about and [tell us](#-reporting-bugs-and-contributing) what breaks.

---

## 🚀 Quick start

Pick the path that matches you. All of them end the same way: a browser tab
with the editor open.

| | Path | Good for | Time | You need |
|:-:|---|---|---|---|
| ⚡ | **[A. Open it online](#a-open-it-online--easiest)** | Trying it right now, or just using it. Nothing to install. | 0 min | A browser |
| 🟢 | **[B. Docker](#b-docker)** | Running your own copy offline with one command. | ~3 min | Docker Desktop |
| 🟡 | **[C. Node.js](#c-nodejs-without-docker)** | Your own copy without Docker. | ~3 min | Node.js 22+ |
| 🔵 | **[D. Developer mode](#d-developer-mode)** | Changing the code. | ~2 min | Node.js 22+, Git |
| ⚫ | **[E. Host it yourself](#e-host-it-yourself)** | Your own GitHub Pages site, NAS, home server or website. | ~10 min | A GitHub account or a web server |

### A. Open it online — easiest

### 👉 **[mercurial20.github.io/loremapper](https://mercurial20.github.io/loremapper/)**

That's it. The editor loads and runs **entirely in your browser**, and your maps
are saved in your browser too. This online copy is published automatically from
the `main` branch, so it always has the latest version.

> GitHub only delivers the app's files, like any website host. Your maps, images
> and edits are never uploaded anywhere. The online copy counts anonymous visits
> and a few basic actions; see [Privacy and analytics](#-privacy-and-analytics).

### B. Docker

Use this if you want your own copy that works offline.

**1. Install Docker Desktop** (one time) from [docker.com](https://www.docker.com/products/docker-desktop/) for Windows or macOS. On Linux, install [Docker Engine](https://docs.docker.com/engine/install/). Start it and wait until it says it's running.

**2. Get Loremapper.** Either:
- click the green **Code → Download ZIP** button on this page and unzip it, or
- if you use Git: `git clone https://github.com/mercurial20/loremapper.git`

**3. Start it.** Open a terminal in the unzipped folder and run:

```bash
docker compose up -d
```

> 💡 **How to open a terminal in a folder.** On **Windows**, open the folder in Explorer, right-click an empty area and choose **Open in Terminal**. On **macOS**, right-click the folder in Finder and choose **New Terminal at Folder**. On **Linux**, right-click and choose **Open in Terminal**.

The first start downloads and builds everything (1–3 minutes). When you see
`Container loremapper Started`, open **<http://localhost:8080>**. 🎉

<details>
<summary><b>Everyday Docker commands</b> (stop, update, change port, uninstall)</summary>

<br/>

| I want to… | Run this in the Loremapper folder |
|---|---|
| Stop it | `docker compose down` |
| Start it again | `docker compose up -d` |
| Use another port, e.g. 3000 (macOS/Linux) | `LOREMAPPER_PORT=3000 docker compose up -d` |
| Use another port, e.g. 3000 (Windows PowerShell) | `$env:LOREMAPPER_PORT=3000; docker compose up -d` |
| Update to a new version (Git) | `git pull` then `docker compose up -d --build --force-recreate` |
| Update to a new version (ZIP) | Download the new ZIP, then run `docker compose up -d --build --force-recreate` in the new folder |
| Uninstall | `docker compose down --rmi all`, then delete the folder |

Stopping, updating or uninstalling the container **does not delete your maps**.
They live in your browser ([why?](#-where-your-maps-live)). Changing the port
does hide them, because each address keeps its own maps.

The container only listens on your own computer (`127.0.0.1`). To open it from
other devices on your home network, change the `ports` line in `compose.yaml`
to `"8080:80"`.

</details>

### C. Node.js (without Docker)

**1.** Install [Node.js](https://nodejs.org) **22.12 or newer** (the LTS version is fine).<br/>
**2.** Download the project (ZIP or `git clone`, as in path B).<br/>
**3.** In a terminal inside the folder:

```bash
npm ci            # install dependencies (one time)
npm run build     # build the app
npm run preview   # serve it
```

Open **<http://localhost:4173>**. Stop it with <kbd>Ctrl</kbd>+<kbd>C</kbd>.

### D. Developer mode

```bash
git clone https://github.com/mercurial20/loremapper.git
cd loremapper
npm ci
npm run dev       # live-reloading editor at http://localhost:5173
```

Useful scripts: `npm test` (unit tests), `npm run lint`, `npm run typecheck` and
`npm run build`. See [CONTRIBUTING.md](CONTRIBUTING.md).

### E. Host it yourself

**Your own free copy on GitHub Pages**, updated every time you push:

1. Click **Fork** at the top of this page.
2. In your fork, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab and allow workflows to run.
4. Run **Deploy to GitHub Pages** (or push any change to `main`).
   After a minute or two your copy is live at `https://<your-name>.github.io/loremapper/`.

**On your own server.** `npm run build` produces a **static website** in
`dist/`; there's no backend and no database on the server. Copy `dist/` to any
static web server (nginx, Caddy, Apache…).
[`docker/nginx.conf`](docker/nginx.conf) is a working example with caching and
the single-page-app fallback. To serve from a sub-path such as
`example.com/maps/`, build with `BASE_PATH=/maps/ npm run build`.

Self-hosted copies and forks ship **without analytics**; the product events
described in [Privacy and analytics](#-privacy-and-analytics) only ever run at the
official address. If you want
[Cloudflare Web Analytics](https://developers.cloudflare.com/web-analytics/) on
your own copy, build with `CF_BEACON_TOKEN=<your site token>`, or set it as an
Actions variable named `CF_BEACON_TOKEN` in your fork.

<details>
<summary><b>🛠 Troubleshooting</b></summary>

<br/>

| Problem | What to do |
|---|---|
| `Cannot connect to the Docker daemon` | Docker Desktop isn't running. Start it, wait a moment, and try again. |
| `port is already allocated` | Something else uses port 8080. Start with another port (see the table above). |
| The page is empty or grey, or says WebGL is unavailable | Loremapper needs **WebGL 2**. Turn on hardware acceleration in your browser settings and update your graphics drivers. You can check your browser at [get.webgl.org/webgl2](https://get.webgl.org/webgl2/). |
| "My maps are gone!" | Open the **same browser** at the **exact same address** you used before (for example `http://localhost:8080`, not `127.0.0.1:8080`). The online version and your local copies keep separate maps. See [Where your maps live](#-where-your-maps-live). |
| "Saving failed" message | The browser storage may be full or disabled (private windows). Export your map right away with **Export → Editable project**. |
| `npm ci` fails | Check `node --version`. You need 22.12 or newer. |
| My fork's Pages site shows a 404 | Check that **Settings → Pages → Source** is **GitHub Actions** and that the **Deploy to GitHub Pages** workflow ran successfully. |

</details>

---

## 🗺 Your first map in 5 minutes

<table>
<tr>
<td width="50%"><img src="docs/images/new-map.jpg" alt="The New map flow: choosing a planet map or a flat map, with name, width, height and detail" /></td>
<td><b>1. Create a world.</b><br/>The first time you open Loremapper (and later from <b>Maps → New map</b>), choose how to begin:
<ul>
<li><b>Generate a world</b>;</li>
<li>a <b>Built-in world</b>: flat maps such as <i>The Inner Sea</i> or <i>The Walled Isle</i>, or planets such as <i>Pangaea</i>, <i>Pangaea Proxima</i> and <i>The Eyeball World</i>;</li>
<li>an <b>Empty map</b>.</li>
</ul>
Generated and empty maps can be a <b>Planet map</b> or a <b>Flat map</b>:
<ul>
<li>a planet wraps east–west and has poles; you set its radius (Earth's 6,371 km by default) and its detail;</li>
<li>a flat map is a rectangle with the same scale everywhere; you set its width and height.</li>
</ul></td>
</tr>
<tr>
<td><img src="docs/images/generate.jpg" alt="The Generate world dialog: world types and templates, realism levels, a live preview and six seed variants" /></td>
<td><b>2. Generate or sculpt.</b><br/>Click <b>Generate</b> and pick a world: continents, a supercontinent, an ocean world, or a template such as <i>Old &amp; New World</i>, <i>Inner sea</i>, <i>Polar continent</i>, <i>Shattered continent</i> or <i>Mainland &amp; isles</i>. You can also add an island or an archipelago to the current view. New: waterless <i>Sand planet</i> and <i>Snow planet</i>. Type any <b>seed</b>, roll the dice or click <b>Variants</b> to compare six worlds; the live preview shows exactly what you'll get. Choose a <b>realism</b> level from <i>Easy</i> (about 3 seconds) to <i>Ultra</i> (about 10 seconds or more, cancellable). In <i>Advanced settings</i> you can set land share, mountains, hills, temperature, rainfall, rivers and named settlements. The same seed and settings always give the same world. Prefer full control? Press <kbd>R</kbd> and paint land yourself.</td>
</tr>
<tr>
<td><img src="docs/images/world.jpg" alt="A generated planet with several continents" /></td>
<td><b>3. Explore your planet.</b><br/>Scroll to zoom and drag with the right mouse button (or hold <kbd>Space</kbd>) to pan. The world wraps around east to west, like a real globe. The bottom bar shows coordinates, elevation, biome and land share as you move.</td>
</tr>
<tr>
<td><img src="docs/images/assets.jpg" alt="The asset library open, with a selected fortress being edited in the inspector" /></td>
<td><b>4. Place cities, castles and dragons.</b><br/>Press <kbd>O</kbd> to open the library. Search it, click an asset and click the map, or drag it onto the map. Select an object to move, rotate or scale it with handles, and to give it a name, a description and your own notes (population, ruler…).</td>
</tr>
<tr>
<td><img src="docs/images/territory.jpg" alt="Drawing a kingdom border with its settings in the inspector" /></td>
<td><b>5. Draw borders and names.</b><br/>Press <kbd>G</kbd> and drag a lasso to draw a kingdom, empire, khaganate, republic, tribe or free city. Choose its colours and border style. Press <kbd>T</kbd> to write labels; they can curve along coasts.</td>
</tr>
<tr>
<td><img src="docs/images/export.jpg" alt="The Export dialog with image, heightmap and project options" /></td>
<td><b>6. Share it.</b><br/><b>Export</b> a high-resolution PNG of the whole planet or of your current view, either complete or as the players' revealed-only version. Back up the editable project as a <code>.loremap</code> file.</td>
</tr>
</table>

---

## 🧭 Features

### A world that makes sense

The generator builds a planet the way geology and weather would.

| | |
|---|---|
| **Tectonic plates** | Continental plates become continents. Where plates collide, mountain ranges and volcanic island arcs rise, with deep-sea trenches offshore. Where they pull apart, there are mid-ocean ridges and rift seas. Old, worn-down ranges run through continent interiors. The world type is a guarantee: a supercontinent really is one landmass, and an ocean world has only islands. |
| **Plains and mountains** | Plates set how fast each region rises, and rivers wear it down. The relief is the balance of the two, the stream-power law of geomorphology: lowlands stay flat, young ranges rise into ridges cut by branching valleys, and old ranges are lower and rounder. Elevations, slopes and river networks follow the same statistics as Earth's. |
| **Climate** | Temperature follows latitude and altitude. Prevailing winds carry moisture from the sea, so windward coasts are wet and the land behind mountains lies in a rain shadow. Ocean currents follow the wind-driven gyres: cold currents leave western coasts in the subtropics dry (like the Atacama and Namib), warm ones keep eastern coasts humid, and western coasts in the 30–45° belt get dry, Mediterranean summers. |
| **Rivers** | Rivers drain real basins from the highlands to the sea, with tributaries joining them. Each one runs downhill in its own valley. Closed basins fill up into flat river plains. Higher realism lets the river network settle further. |
| **Biomes** | Biomes follow climate, relief and water. Moisture against heat gives desert, then steppe, grassland and forest. Cold gives tundra and ice. Swamps form where water gathers in warm lowlands. Farmland lies on flat, watered land along rivers and coasts, and a great river keeps a green strip alive through the desert. |
| **Settlements** | Optional named settlements are placed logically. Capitals and towns sit on rivers, river mouths and coasts among fields. Castles sit on hills and watchtowers in mountain passes. None are placed on ice, in swamps, or in deserts away from water. |

### Terrain you can feel

| | |
|---|---|
| **Brushes** | Raise <kbd>R</kbd>, Lower <kbd>L</kbd>, Mountain range <kbd>M</kbd>, Smooth <kbd>S</kbd> and Flatten <kbd>F</kbd>. Brush size is in kilometres. Strength, softness, a per-stroke height cap and ragged natural edges are all adjustable. Hold the mouse still to keep building. |
| **Elevation** | Heights are real metres (up to 10,000 m by default) with an adjustable sea level. Peaks are detected automatically; you can name them, mark them as significant or remove them. |
| **Biomes** | Grassland, forest, farmland, desert, swamp, snow, rock and steppe. Edges fade gradually, from crisp to very soft (*View → Biome edges*). Forests grow painted tree crowns that thin out towards their edges, and farmland becomes a patchwork of fields. |
| **Rivers & roads** | Paint rivers, streams and lakes with a brush, at any width (alpha). They shape the land like real rivers: each runs downhill to its mouth on a graded profile, cutting gorges through hills and keeping deep basins as lakes, with valley sides as steep as the hills around and floodplains in the lowlands (one undo removes the river and its valley). Or draw a river as a smooth path that tapers towards the source. Roads are drawn freehand or point by point and can be dashed, paved, dotted or double; drag the points of any path to reshape it. A road's point put near another road stands on it (<kbd>Alt</kbd> puts it freely), a road begun on another can take its kind, and close up a junction is one paved place. |

<img src="docs/images/elevation.jpg" alt="Left: contour lines; right: colour-coded height overlay" />

<table>
<tr>
<td width="50%"><img src="docs/images/measure.jpg" alt="Measuring distances across the map" /></td>
<td><b>A real planet underneath.</b> A new planet has Earth's 6,371 km radius (about 510 million km²). Distances and the scale bar are measured on the sphere, so the ruler (<kbd>U</kbd>) gives honest kilometres even near the poles and across the date line. On flat maps everything is measured on the plane.</td>
</tr>
</table>

### Your own art, kept forever

<table>
<tr>
<td width="55%"><img src="docs/images/custom-assets.jpg" alt="Imported custom assets in the library, a menu with rename, category, replace image and delete, and the assets placed on the map" /></td>
<td>

1. Press <kbd>O</kbd> to open the asset library.
2. Click **Import PNG / WebP / SVG**, or **drag files** onto the panel.
3. Click your asset, then click the map. It is placed at a size on the map (in km), the same at any zoom; drag the handles on its corners and sides to resize or stretch it.

Imports are stored in your browser and survive restarts. From the <b>⋯</b> menu you can rename an asset, move it to another category (make your own with the 📁 button), **replace the image** of any asset, built-in or yours (every copy on the map updates), or delete it. Deleting an asset never removes objects already on your maps.

Transparent PNGs or SVGs around 256–512 px look best.

</td>
</tr>
</table>

### Fog of war for game masters

<img src="docs/images/fog.jpg" alt="Left: the editor sees through the fog; right: the player view" />

Press <kbd>X</kbd> and paint fog over unexplored lands, or reveal what the party
has discovered. Edges are soft and partial fog is possible. While editing you can
see through the fog; switch to **Player view** to check what players will see,
then export the **revealed areas only** image. Fog never changes anything
underneath it.

### Eight looks, one map

<img src="docs/images/styles.jpg" alt="The same map in eight styles: parchment, fantasy atlas, clean political, shaded relief, anime, strategy game, pixel art and antique engraving" />

A **mini globe** in the corner keeps the whole planet in view, with the part on screen outlined; click it to go somewhere. **View → Projection** shows a planet as a globe you can turn, a polar map, Gott's double-sided disks, Equal Earth, Mollweide or Mercator; editing tools bring back the editable map. Switch styles any time from **View**: parchment, colourful fantasy atlas, clean
political, shaded relief, cel-shaded anime, strategy game, pixel art or antique
engraving. You can also toggle contour lines, the height
overlay, a latitude/longitude grid, peak markers and coastal ripples.

Zoom in on a settlement to see its façades, roofs and walls. On world maps,
**View → Building depth** starts at 50%. Set it to 0% for a view from above.
Your browser remembers the setting separately for each map.

### Planets and flat maps

| | |
|---|---|
| **Planet map** | A whole round world: an equirectangular map that wraps east–west, with poles, latitude and longitude. **View → Repeat map horizontally** shows it once instead of repeating it sideways; the planet itself stays continuous. |
| **Flat map** | A rectangle of fixed size with the same scale everywhere: a kingdom, a region, a continent. No poles or wrapping; distances and areas are plain plane measurements. Every tool works on it. The generator builds continents, rivers and climates on it too, with a **Climate** zone from tropical to polar. |

### Drawn maps (alpha)

A second kind of map, painted by hand: *New map → Drawn map*. It has no heights and simulates nothing; the map is what you draw.

| | |
|---|---|
| **A brush and drawings** | Lay land, water and some thirty biomes with a brush, each wood with its own trees. Set mountains, ships, ruins and monsters as drawings, and draw rivers, roads, borders and sea routes as lines that meet. |
| **Or a world generated** | Ten kinds of worlds, from one like the Earth to mushrooms and crystals, from a valley to a whole planet, with rivers, realms, roads and settlements. An open map can be generated anew. |
| **Down to the streets** | The map is drawn anew for every scale. Towns, villages and castles are laid out as on the other maps, and can be built by hand. |
| **Your own art** | Biomes of your own with their ground, colour and trees, your own pictures, and three styles. Put a picture, or a snapshot of one of your worlds, under the sheet and trace it. |
| **For game masters** | Secrets, fog of war, and a picture saved for the players. |

A drawn map and a world are not turned into each other: only a picture of one goes under the other. A drawn map is saved as a `.loredraw` file.

### Metric or imperial

The **km / mi** switch in the top bar changes every measurement, and the choice is remembered:
- kilometres, square kilometres and metres;
- or miles, square miles and feet.

It covers heights and depths, brush sizes, distances, the scale bar, planet and map sizes, object sizes, areas and coastlines. Maps are always stored in metric, so switching never changes a map.

### On phones and tablets

Loremapper works by touch. What you get follows the width of the screen, and changes as it stands when a folding phone is opened or a tablet is turned:

- **A tablet, or an open folding phone: the whole editor.** The map has the screen; the tasks are a bar under it (upright) or a rail beside it (on its side), and their panels lie over the map and fold away.
- **A phone: the light editor.** Generate a map, paint land, sea, biomes and fog, draw rivers, roads and borders, place towns, symbols and names, move, rename and delete, undo. The world's relief brushes and the inside of a place (buildings, walls, plots) are left to a larger screen; a map made anywhere still opens whole.

On the map, **one finger works the tool in hand and two fingers move and zoom the map**, whatever the tool. With *Select*, a tap picks, a finger dragged on what is picked moves it, and dragged anywhere else it moves the map. If you draw with a pen, fingers only move the map, so your hand may rest on the screen.

What a keyboard does has buttons on the map: the keys a tool asks you to hold (*Add to selection*, *Erase instead*, …) stay lit until you tap them again, and a line being drawn has *Done*, *Take back a point* and *Cancel*. A place's 3D view has a stick for walking and flying.

**Add it to the Home Screen** (in the browser's Share or ⋮ menu) and it opens as an app of its own. On an iPhone or iPad this also keeps your maps: Safari may delete the data of a site that was not opened for a week, but keeps a Home Screen app's. Either way, maps live in the browser that made them: export a map to a file to move it to another device.

A phone or a tablet has far less memory than a computer, and closes a page that takes too much without a word. Loremapper keeps less in memory there (fewer undo steps on large maps, less drawn ahead), but a very large map, many detail places or a town of thousands of buildings in 3D may still be too much for a phone.

`?viewer=1` in the address opens a map read-only on any device: drag to pan, pinch or scroll to zoom, tap land or water for its size.

### How big is it?

Pick the Info tool (<kbd>I</kbd>) and point at any land or water: the status bar shows its name and area. Click it and the whole continent, island, sea or lake is outlined, and a card opens in the panel (close it with ✕ or <kbd>Esc</kbd>) with:

- its **area**, measured on the sphere, and its share of all land;
- its coastline, its highest or deepest point and its mean height;
- how far it reaches in latitude and longitude, and which realms lie on it.

You can name it there and write the name on the map as a normal label. **Lands & seas** in the right panel lists every landmass and body of water by size; click one to fly to it. A selected territory also shows how much land lies inside its border and which landmasses it covers. Units switch between metric (km², km, m) and imperial (mi², mi, ft).

### Also included

- **English and Russian**: the app starts in your browser's language, and a menu next to the km/mi switch changes it at any time.
- **Trace another map**: *Layers → Add reference image…* lays a picture (for example a map from another tool) over yours, faded, so you can redraw its coasts. It is saved with the map and can be kept out of exports.
- **Names on the map**: objects write their names under them and rivers along them; they move with what they name and go with it. Names come in groups (Lands, Waters, Objects, Peaks, Labels, and your own) that set the font, size, colour and halo of all their names; any name can have a style of its own. Names too small to read hide as you zoom out.
- **Layers**: show, hide, lock and fade terrain, biomes, borders, rivers, objects, labels, peaks and fog. You can create your own object layers.
- **Undo / redo** for everything, plus copy, multi-select, z-order, lock and hide.
- **Many maps**: each is saved separately, with thumbnails, and can be renamed or duplicated.
- **Keyboard first**: press <kbd>?</kbd> in the app for all shortcuts.

<details>
<summary><b>⌨️ Tool shortcuts</b></summary>

<br/>

| Key | Tool | Key | Tool |
|:-:|---|:-:|---|
| <kbd>V</kbd> | Select & edit | <kbd>W</kbd> | River |
| <kbd>H</kbd> | Pan | <kbd>D</kbd> | Road |
| <kbd>R</kbd> | Raise terrain | <kbd>O</kbd> | Place objects |
| <kbd>L</kbd> | Lower terrain | <kbd>T</kbd> | Label |
| <kbd>M</kbd> | Mountain range | <kbd>G</kbd> | Territory |
| <kbd>S</kbd> | Smooth | <kbd>X</kbd> | Fog of war |
| <kbd>F</kbd> | Flatten | <kbd>P</kbd> | Peaks |
| <kbd>B</kbd> | Paint biome (<kbd>1</kbd>–<kbd>8</kbd> pick one) | <kbd>U</kbd> | Measure |
| <kbd>E</kbd> | Eraser | <kbd>[</kbd> <kbd>]</kbd> | Brush size |
| <kbd>I</kbd> | Info: name and size of land or water | <kbd>\\</kbd> | Hide / show the right panel |

<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd> undo · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> redo · <kbd>Ctrl</kbd>+<kbd>D</kbd> duplicate · <kbd>Delete</kbd> remove · hold <kbd>Shift</kbd> or <kbd>Alt</kbd> while painting to invert a brush

</details>

---

## 💾 Saving, backups and export

**Saving is automatic.** About a second after each change, the top bar shows ✓ *Saved*.

<table>
<tr>
<td width="45%"><img src="docs/images/projects.jpg" alt="The list of saved maps with thumbnails" /></td>
<td>

| Export | What you get | Editable later? |
|---|---|:-:|
| **Map image** | PNG up to 12,288 px wide: current view or whole planet, complete or revealed-only; planets also in Equal Earth, Mollweide, Mercator, globe, polar azimuthal or Gott double-sided projections | ✗ |
| **Heightmap** | 16- or 8-bit greyscale PNG of the elevation, for game engines and 3D tools | ✗ |
| **Editable project** | A `.loremap` file with everything, including your custom images | ✓ |
| **Editable drawn map** | A `.loredraw` file with the drawn map, its biomes and your pictures | ✓ |

</td>
</tr>
</table>

> 🛟 **Make backups.** Browser storage can be wiped by "Clear browsing data",
> by cleanup tools or by reinstalling the browser. Now and then, use
> **Export → Editable project** and keep the `.loremap` file somewhere safe.
> Restore it from **Maps → Import project file…**, in any browser or on any computer.

## 🔒 Where your maps live

Maps and imported images are stored in **your browser** (IndexedDB), not on the
server and not inside the Docker container.

- Each **browser** and each **address** keeps its own maps.
  The online version (`mercurial20.github.io`), `http://localhost:8080`,
  `http://127.0.0.1:8080` and `http://localhost:4173` are four separate places.
- Rebuilding, updating or deleting the container does **not** touch your maps.
- To move a map to another browser or computer, export it as an editable project
  and import it there.
- Private or incognito windows usually forget everything when they close.

## 📊 Privacy and analytics

The official online version at
[mercurial20.github.io/loremapper](https://mercurial20.github.io/loremapper/)
uses two small analytics services and a counter, only so we can see whether the project is useful:

- [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/) counts
  visits, where visitors come from (referrers, countries) and page load speed.
- [PostHog](https://posthog.com/) counts a few actions, each sent as just its name, its
  time and a few fixed labels. Every event also says which kind of map it is of: a world's or
  a drawn one.

  | Event | Labels (always from a fixed list) |
  |---|---|
  | a map was created | planet or flat; generated, built-in world, real world, empty or traced; a drawn map's size (world, continent, country, region, valley) |
  | a world was generated | the kind of world (e.g. continents, sand planet, built-in world), the realism level and which generator made it (procedural or real land); a drawn map's: the kind of world, the shape of its land and its size from the fixed lists, whether its settlements were built, and whether an open map was made anew |
  | a map was edited, a saved map reopened (once per visit each) | — |
  | a map was exported | image, heightmap or project; the image's projection; whether it was made for the master or for the players, and whether the map had anything marked secret (yes or no) |
  | a project was imported, a reference image added, *Share on r/LoreMapper* clicked | — |
  | a tool, map style or projection was used (once per visit for each) | the tool's, style's or projection's name |
  | a settlement was generated | what it is (village, town, a town with its villages, farm, fort, castle, monastery, camp, aul or khan’s court), a town's size, whether a town was built with its fields and farms or alone, its people and faith from the fixed lists, and whether the people was chosen or left to the land |
  | a step on the way to a settlement | which: sites offered, an offered site or a point of your own chosen, its ground drawn by hand (and what was drawn: the built ground, the fields, or both), a town's part marked (its centre, citadel, harbour or wall), another plan, another place, built, given up |
  | a town was drawn by hand with the Building tool | which: a wall laid, a tower or gatehouse set into it, a row along a road, buildings picked with a frame, moved, removed or copied, a building found by search or among the last chosen, a plot laid, a fence laid and of which kind, a gate set |
  | a building, a plot or a frame of buildings was picked with Select (once per visit for each) | which of the three |
  | a settlement was removed or built anew | which of the two |
  | a detail area was entered | by which way: the offer shown when it is made, a double click, or its button in the list |
  | the list of places was used | which: a search begun, a kind chosen, more shown, the list brought back |
  | a road was drawn | which of its ends were put on another road (none, the first, the last, both), whether it took the kind of the road it starts on, whether it was laid as a curve or straight, and whether on the map or in a place's 3D view |
  | a place was seen in 3D | which: the view opened (and how much is built in the place: nothing, under 50 buildings, 50 to 500, more), it could not be opened (for want of the browser's 3D graphics, of the place's ground, or of something else), a camera chosen (round the place, on foot, a flight), the time of day or the height of the land chosen, the place brought back into view, building or a road begun in it, the view left; of a view left: how long it was open (under 10 seconds, up to a minute, up to 5 minutes, up to 15, longer), how smoothly it was drawn (under 15 frames a second, 15 to 30, 30 to 50, more), which cameras were used, how far from the place a flight went (not out of it, within 5 km, within 50 km, farther), and whether anything was built or a road laid |
  | the app was used on a device worked by touch | which: it was opened there (how wide its window is: a phone's, an open folding phone's or an upright tablet's, a tablet's on its side; and whether from the Home Screen), its window became of another width, and, once per visit each, the map was moved by two fingers, an on-screen key was lit, a line was ended by its button, the 3D view's stick was used (never the device, its model or its exact size) |
  | snapping was switched | for roads, buildings, plots or fences, on or off |
  | a river was drawn | whether it followed the land, whether it cut a valley, and where it ended (the sea or a lake, another river, on land) |
  | a generated world was peopled | how many realms (0, 1, 2–4, 5 or more) |
  | a town the generator marked was built | its size (village, town, city, great city), and whether it was built |
  | a map of the real world was made | which region |
  | a land was settled | how many places (1–9, 10–29, 30 or more), how densely, its people and faith, whether the work was stopped |
  | a thing was marked secret or no longer, or covered with fog | what kind of thing (realm, line, map symbol, name, place, or several) |
  | the lists of hidden and secret things were used (once per visit for each) | which: show, show all, go to |
  | a picture or a biome of your own was added to a drawn map | a drawing or a texture; the biome made or changed (never its name or the picture) |
  | a lake, a sea, an island or a land of a drawn map was changed as one thing | water or land; named, removed, or painted with a biome |
  | *What's new* was shown, closed, or one of its buttons pressed | which card or button |
  | the small card about supporting the project was shown or closed, or the Ko-fi page opened | which of them, and from where: the top bar, the card, the window after an export, *What's new* (never whether anything was given) |
  | a symbol given away for a day | its card was shown, opened from the top bar, closed, or the symbol taken; the walls' holiday dress that came with it told of, put on a piece or a whole wall, or taken off |
  | the New Year lights over the interface | turned off, turned on again, or the new year greeted in an open page |
  | creating, generating, exporting, importing or settling failed | which of them (never the error message) |

- The **Real land** generator (alpha), when you choose it, reads the relief of real
  places from the open [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
  dataset on Amazon's servers while a map is made. Those requests name places of the
  Earth, never anything of your map; like any request, they show Amazon your IP
  address and browser. The procedural generator asks nothing of the net.
- A small counter of our own (a [Cloudflare Worker](https://workers.cloudflare.com/),
  its code is in [`workers/online`](workers/online)) knows how many people are using
  the app right now. While you are doing something, the app tells it "here" at most
  once in 20 seconds, with a random ID made anew on every page load; an open tab left
  alone says nothing. The counter remembers an ID for half a minute, in memory only,
  and stores and logs nothing. The number is not a secret: press the <kbd>`</kbd> key
  in the app to see it.

What this means for you:

- Your maps never leave your browser. Map names, terrain, drawings, labels, seeds,
  sizes, coordinates, imported images, file names and anything you type are **never
  sent** to either service. Built-in worlds are counted as "built-in", without their names.
- Neither service sets cookies or stores anything in your browser. PostHog gets a
  random ID that lives only until the page is closed or reloaded: it can't recognise
  you on your next visit, and no user profiles are created.
- Like any website request, these services see your IP address and browser
  (user agent) when the page talks to them; PostHog's IP storage is turned off for
  this project. So this is minimal, not perfect, anonymity.
- If your browser sends **Global Privacy Control** or **Do Not Track**, the product
  events are not loaded at all, and the app does not tell the counter you are here.
- If either service is blocked (for example by an ad blocker), Loremapper works
  exactly the same.
- Docker, Node.js and self-hosted copies, and forks, include **no analytics** at all.

## 🌐 Browser support

You need a browser with **WebGL 2**. Loremapper is worked with a mouse or trackpad on a computer and by touch on a tablet or a phone: maps are made on all three (see [On phones and tablets](#on-phones-and-tablets)).

| Browser | Status |
|---|---|
| Chrome / Chromium | ✅ Tested (Chrome 154, macOS) |
| Firefox | ✅ Tested (Firefox 157, macOS). The console shows harmless WebGL notices. |
| Safari | 🟡 Tested with its engine, WebKit 27.2, but not with the Safari app itself |
| Edge, Opera, Brave | 🟡 Expected to work (Chromium-based), not tested yet |
| Phones and tablets | 🟡 The whole editor on a tablet or an open folding phone, a light editor on a phone. Checked in Chrome with an emulated touch screen at phone and tablet sizes; **not yet on real devices**, reports are very welcome |

So far testing has been on macOS. Windows and Linux reports are very welcome.

## 🚧 Current limitations

- A map's resolution is chosen when it's created and can't be changed later. You can't sculpt details smaller than one terrain cell (~11 km on Standard); biome paint and fog use cells twice that size.
- Rivers you paint or draw carve their valleys, but roads sit on top of the terrain. The generator doesn't make lakes yet: closed basins fill up into flat plains instead (you can paint lakes into them).
- Neighbouring borders don't snap together.
- Undo history is cleared when you reload the page or switch maps.
- Curved labels are selected using their straight outline.
- Project files of fully generated worlds are large (about 20–25 MB).
- Each Loremapper version may build a different world from the same seed. Within one version, the same seed and settings always give the same world. In other browsers it can differ very slightly.
- Very large image exports (over ~160 megapixels) are disabled.
- Near the poles, brushes keep their real size in km, so they look very wide on the flat map.
- On a phone, the world's relief brushes and the inside of a place are not offered (see [On phones and tablets](#on-phones-and-tablets)); touch has been checked in emulation, not yet on real devices.
- Planets are edited in the equirectangular projection only; other projections (globe, polar, Equal Earth and more) are for viewing and exporting.

## ✅ Testing done for this release

- Lint, type-check, 977 automated tests and the production build all pass. The tests cover:
  - deterministic worlds: one seed and one set of settings give the same world;
  - world types that hold, rivers that always run downhill, and the uplift-and-erosion relief;
  - built-in world sketches: land where they draw it, ranges where they put them;
  - true areas on the sphere and on flat maps, units and project migration;
  - every map projection, forward and back, for several centres, and equal areas where a projection promises them;
  - every interface text has a translation in every language, with the same placeholders;
  - rivers run downhill, keep deep basins as lakes, only lower the land and are stable when shaped again.
- The generator was measured against Earth's real relief (NOAA ETOPO1) at the same resolution: land elevations, slopes and river-basin shape come out close to Earth's (see the [changelog](CHANGELOG.md)).
- Automated desktop runs in Chrome 154, Firefox 157 and WebKit 27.2 (macOS), starting from the welcome screen, covered:
  - painting terrain and biomes, placing and editing objects, importing PNG and SVG assets and replacing artwork;
  - reloading, with maps, assets and the camera all restored;
  - all three exports (and the share dialog after an image export), re-importing a project and switching maps.

  All 19 checks passed in Chrome and WebKit. Firefox passed them too and logged only its usual WebGL notices; no browser logged errors.
- In Chrome, the runs also covered the new parts: flat maps, every built-in world (flat and planet), every realism level, the eight styles and the View menu, the Info tool, hiding the panel, metric and imperial units, and painting with each kind of land.
- Map projections: the live view (turning the globe, zoom, Info, back to editing) and image exports in all six projections, in Chrome, Firefox and WebKit; exports up to 8192 px, the mini globe and touch on a phone in Chrome.
- Phones and tablets (iPhone 13 and iPad Pro 11 emulation): the viewer pans, pinch-zooms and answers taps; the panel starts hidden and opens on tap; lists and cards scroll by touch.
- The whole interface in Russian, in Chrome: every dialog, tool, panel and selection was opened with a scan for leftover English, and switching the language while drawing keeps the map and the open panels.
- Painted rivers in Chrome: a river painted across a mountain massif falls steadily from source to mouth through a V-shaped gorge, and one undo restores the ground.
- Names on the map (1.3.1-alpha.2), in Chrome: symbols placed at different zooms come out the same size; the eight resize handles; group styles, groups of one's own (create, assign, delete, undo); names hiding and showing with zoom; dragging names of objects and rivers; names on a planet across the seam; image exports of the whole map and in the globe projection. Maps from earlier versions open with their labels kept; this release moves the project format to version 6, so maps saved by it need 1.3.1-alpha.2 or later.
- 1.4.0-alpha.1, in Chrome: a map made by each generator (Real land on a 120 km map, with the net), a detail area placed, entered and painted in, a realm of two pieces, a road, the separate Roads and Rivers layers, the brush on the screen at two zooms, heights by the shore, the count of people here. 459 unit tests, lint, type-check and the production build pass. This release moves the project format to version 11, so maps saved by it need 1.4.0 or later.
- Projects and browser-saved maps from v1.0.0-beta.2 open unchanged. This release moves the project format to version 3 (painted water), so maps saved by it need 1.2.3 or later.

## 🐞 Reporting bugs and contributing

- **Found a bug?** [Open an issue](https://github.com/mercurial20/loremapper/issues/new/choose). The form asks for your app version (press <kbd>?</kbd> in the app), browser, OS and the steps to reproduce. A screenshot or an exported `.loremap` file helps a lot.
- **Have an idea?** Feature requests are welcome. Please describe what you're trying to draw, not only the button you want.
- **Want to code?** Read [CONTRIBUTING.md](CONTRIBUTING.md). Before opening a pull request, run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`.

<details>
<summary><b>🏗 How it's built</b></summary>

<br/>

The app is TypeScript with **React 19** for the interface, **PixiJS 8 (WebGL 2)**
for the map, **Zustand** for state and **IndexedDB** for storage. **Vite**
builds it, and the Docker image serves it with **nginx**. Texts are
translated with **i18next**.

```
src/
  core/         planet constants, projection & distances, noise and geometry helpers
  terrain/      sparse tiled rasters (elevation, biomes, fog), brushes, peaks, world generator
  model/        document types, undo/redo, versioned project format
  i18n/         interface languages: i18next setup and one JSON file per language
  store/        application state
  persistence/  IndexedDB storage for maps, tiles, assets and settings
  assets/       asset library and the built-in SVG asset pack
  render/       PixiJS renderer, GLSL terrain/fog shaders, vector layers
  tools/        mouse and keyboard handling for every tool
  editor/       glue code, commands, generation, import/export
  ui/           React components
```

The terrain is stored in 256×256-cell tiles, and only areas you've touched use
memory. Shaders draw each tile on the GPU, and a brush stroke re-uploads only
the tiles it changed. The saved format is versioned
(`src/model/serialization.ts`). The built-in art in `src/assets/starter/` is
plain SVG generated in code and can be swapped freely.

</details>

## 📜 License and acknowledgements

Loremapper is released under the [MIT License](LICENSE) as a free,
non-commercial hobby project.

- Fonts: Cinzel, EB Garamond, IM Fell English and Inter, under the SIL Open
  Font License 1.1, bundled via [Fontsource](https://fontsource.org).
- Libraries: React, PixiJS, Zustand, idb, fflate and Lucide icons.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for details.

Inspired by [Cartographer](https://github.com/PaulsGameDevHub/cartographer) by
PaulsGameDevHub and by [Inkarnate](https://inkarnate.com). Loremapper is not
affiliated with either. Cartographer has no open-source license, so no code,
data or artwork from it is included; similar ideas were implemented
independently.

<div align="center"><sub>Made with ☕ for worldbuilders, game masters and map nerds.</sub></div>
