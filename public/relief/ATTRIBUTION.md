# Relief libraries

Three files here hold relief of the real Earth that Loremapper's generator draws on. All are
built from the Terrarium elevation tiles of the
[Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) open dataset on AWS, made by
Mapzen (Tilezen Joerd) from these public sources:

- SRTM — NASA / USGS, public domain
- GMTED2010 — USGS, public domain
- ETOPO1 — NOAA, public domain
- 3DEP (formerly NED) — USGS, public domain
- and the national elevation models listed in the
  [Joerd attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md),
  some of which ask to be named: see that list

## `earth.bin`

The whole Earth between 72° N and 61.5° S in cells of 4 km, built by
`scripts/build-earth-library.mjs`: each cell of land its mean height, each cell of sea its mean
depth. With it the generator finds, for a map's own geography (where land and sea lie, how high
the land stands), whole pieces of the real Earth that fit it.

A flat map of a region (up to a thousand km across) is then laid of those pieces: the land
itself, at the map's own cells, is read when the map is made from the same Terrain Tiles
dataset, over the net, at those very places. The pieces are turned, mirrored, mildly bent and
sewn; places people know at sight are not taken (`src/terrain/gen/knownPlaces.ts`). So the land
of such a map is real land of the Earth, though of places set together as they lie nowhere.
Without the net the generator makes the land itself, by its own rules and `land.bin`.

## `land.bin`

The library the generator lays a map's relief from, built by
`scripts/build-land-library.mjs`: pieces of real land of many kinds (young and old mountains,
tablelands, hills, plains; wet and dry; shaped by ice or not), in cells of 500 m and of 125 m.
Of each piece its relief is kept (the land less a version of itself smoothed over some km) and
a coarse record of its broad shape, by which a place on a map finds the piece shaped like it.

Where a generated land stands high and low, its coasts, its climate and its rivers are the
map's own. Its ridges, valleys and slopes are laid from these pieces, turned, mirrored and cut
to fit: the forms are those of real places, though not at their places nor on their own broad
land.

## `library.bin`

Small patches of real relief detail, built by `scripts/build-relief-library.mjs`, kept for the
renderer's close-up detail (not in use at present).
