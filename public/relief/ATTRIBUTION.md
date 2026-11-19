# Relief libraries

Two files here hold relief of the real Earth that Loremapper's generator draws on. Both are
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
