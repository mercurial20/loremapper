# Maps of the real world

The maps offered under *New map → Real world*, a file a region, built by
`scripts/build-real-world.mjs` from open data:

- **Heights**: the Terrarium elevation tiles of the
  [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) open dataset on AWS, made by Mapzen
  (Tilezen Joerd) from SRTM, GMTED2010, ETOPO1, 3DEP and the national elevation models listed in the
  [Joerd attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- **Seas, lakes and rivers** (which there are, and their names):
  [Natural Earth](https://www.naturalearthdata.com/), public domain. The rivers' courses are worked
  out from the heights.
- **Summits** (places, heights and names): [Wikidata](https://www.wikidata.org/), CC0.
- **Rain**: [TerraClimate](https://www.climatologylab.org/terraclimate.html) (Abatzoglou, Dobrowski,
  Parks & Hegewisch, 2018, *Scientific Data* 5:170191), CC BY 4.0; held to NASA POWER's in mountains.
- **Temperature** (with the rain, what forests, steppes and deserts are laid by):
  [NASA POWER](https://power.larc.nasa.gov/), the NASA Langley Research Center POWER Project.

No towns, roads or borders are taken from any of them.
