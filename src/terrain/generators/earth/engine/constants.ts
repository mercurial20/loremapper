import type { Template } from '../../contract';

/** The presets that are a piece of a continent: land running off the map, at its true size whatever the map's. */
export const PIECES: readonly Template[] = ['part', 'coast', 'peninsula', 'inland', 'crater'];

export const gauss = (x: number, w: number) => Math.exp(-(x / w) * (x / w));
/** Erodibility for the stream-power law (per √km² of rain-weighted upstream area, per km). */
export const ERODE_K = 0.02;
/**
 * Channel steepness by setting, m/km at 1 km² of upstream area: S = U · A^(−θ). Twice the
 * geomorphologists' steepness index ksn (m^0.9, θ = 0.45), which on Earth is a few units on the
 * plains of a craton, 20–80 in hills and old worn ranges (the Appalachians, the Urals), 100–250 in
 * the Alps and the Andes, more in the Himalaya. A range's is scaled by the mountains asked for.
 * (The values hold at any detail: a cell's height is its channel's and the relief hidden inside
 * the cell, see `hiddenRelief`.) Hills: measured on the Earth's relief at 240 m cells, where the
 * land has 100–400 m of relief within 2 km, slopes are 34–44 m/km where 1 km² drains and three
 * to four times that where 0.06 km² does, in the Alps' foothills, Bohemia and Pannonia alike.
 */
export const UPLIFT = { level: 1.5, plain: 9, hills: 50, range: 500, old: 125, arc: 210 };
/** A belt's front: where its young uplift, or its old, is this strong the belt begins; and how far in from the front it stands at its full height, km. */
export const FRONT_YOUNG = 0.25;
export const FRONT_OLD = 0.4;
export const FRONT_KM = 8;
/** Foothills reach about this far out before a belt's front, km. */
export const FOOT_KM = 28;
/** A belt's ranges are this far apart at the most, km; and how much a trough between two of them rises, as a share of a range. */
export const RANGES_KM = 42;
export const TROUGH = 0.04;
/** The mean of a belt's rows (ranges, troughs and passes together), as a share of a range. */
export const ROWS_MEAN = 0.6;
/** A plain's swells are about this far across, km. */
export const SWELL_KM = 9;
/** Hill country's uplands are about this far across, km. */
export const UPLAND_KM = 32;
/** The cell the land's fine valleys are carved on, km; and the most cells carved. */
export const CARVE_KM = 0.24;
export const CARVE_CELLS = 4_400_000;
/** How far soil creeps in a step of the carving, km (decides how closely valleys lie). */
export const CREEP_KM = 0.14;
/** Carved land is this much steeper than the sketch of it (its rivers run lower: see `carvedLand`). */
export const CARVED_STEEPER = 1.14;
/**
 * Rock, how easily it is cut: its spread (in the logarithm), the breadth of its greatest patches,
 * km; and its beds: their spread, the breadth of the field whose level lines they follow, km, and
 * how many of them cross that field's range.
 */
export const ROCK = 1.2;
/** Land this steep (m/km at 1 km²) and steeper shows its rock in full. */
export const ROCK_BARE = 45;
export const ROCK_KM = 12;
export const BEDS = 0.5;
export const BEDS_KM = 60;
export const BEDS_COUNT = 14;
/** Inside a belt: a bed's breadth across the belt, km, and the beds' spread. */
export const STRIKE_KM = 3.2;
export const BEDS_BELT = 0.75;
/** The working grid's land is smoothed over this far before its fine valleys are carved, km. */
export const START_KM = 2.5;
/** Soil creep rounds the land between valleys over about this far, km: on plains, and on a hill's top. */
export const CREEP_PLAIN_KM = 1.2;
export const CREEP_HILL_KM = 0.25;
/** Concavity of river profiles (Flint's law); 0.45 is the usual reference value. */
/**
 * How strong the relief laid from real land is to be (see realLand.ts): its spread about the
 * broad land, as a share of the mean height at which land of that steepness stands over the
 * channel that drains the ground the broad land smooths away. (Measured: with it mountains asked
 * for at full strength are as rough as the Earth's young ranges, 350 to 550 m over 8 km.)
 */
export const LAID_ROUGH = 0.68;
/** The least relief any land has, m (the levellest plains of the Earth have 4 to 10 m over 8 km). */
export const LAID_LEAST = 4;
/**
 * A plain that stands above its rivers is cut by their streams: as much more relief, m, as the
 * Earth's plains have (measured: the Ukraine, the Great Plains, the Kazakh steppe 10 to 27 m over
 * 8 km; the West Siberian lowland 4 to 11); on land that is to have less relief than
 * LAID_PLAIN_UNDER m of its own.
 */
export const LAID_PLAIN = 12;
export const LAID_PLAIN_UNDER = 60;
/**
 * The library's second level is laid on maps whose cells are under this share of its first
 * level's; and its relief (finer than 2 km) is this share of the first's (finer than 8 km:
 * measured, 0.62 in the Appalachians to 0.78 in the Tian Shan).
 */
export const LAID_FINER_UNDER = 0.6;
export const LAID_FINER_ROUGH = 0.7;
/** Land is laid from the library on maps whose cells are no more than this many of its first level's. */
export const LAID_CELLS_UNDER = 2.2;
/** The laid relief fades out toward the shore, over land this high, m. */
export const LAID_SHORE = 40;
/**
 * A great river on gentle land runs over a floor of its own sediment, level from bluff to bluff:
 * there the land is the river's, not the laid relief's. From this much land drained (km², by its
 * rain); the bluffs at least this broad, km; and only where the land is to be no rougher than a
 * few times this (m of relief): in mountains a river takes the valleys the land has.
 */
export const LAID_FLOOR_FROM = 500;
export const LAID_BLUFF_KM = 1.2;
export const LAID_FLOOR_GENTLE = 40;
/**
 * Where two pieces of laid land meet, a valley of one may end against a ridge of the other. The
 * water cuts such a ridge through (see `openHollows`): no deeper than this, m, and no farther
 * than this, km; a hollow deeper than that keeps a level floor.
 */
export const LAID_GAP_M = 120;
export const LAID_GAP_KM = 40;
/**
 * A spur that stands across a valley is cut through however high, where the way through it is
 * short: a gorge, as deep as this, m, through no more than this, km, its sides no steeper than
 * this (a rise for a run).
 */
export const LAID_GORGE_M = 450;
export const LAID_GORGE_KM = 1.6;
export const LAID_GORGE_SIDE = 0.8;
/** …and on the first level's own cells, where a gap is a valley's breadth: as deep and as far as this. */
export const LAID_GAP_FIRST_M = 500;
export const LAID_GAP_FIRST_KM = 60;
/**
 * A hollow the water could not open holds a lake where the land is wet enough (rain, as the
 * climate has it) and the ice has been, the hollow at least this broad, km², and filled this
 * deep on average, m. Any other keeps a level floor: what its streams laid down.
 */
export const LAID_LAKE_KM2 = 1.5;
export const LAID_LAKE_DEEP = 10;
export const LAID_LAKE_RAIN = 0.35;
/** …and where the ice has been (the land cold enough: see `iceM`): lake country is the ice's work. */
export const LAID_LAKE_ICE = 0.4;
/** A river's floor rises a little from the river to the foot of the slopes, m a km: what the side streams lay down. */
export const LAID_FLOOR_RISE = 4;
/** …and no part of a river's floor where the land stands this high, m, over the river: that is a spur, not the valley's bottom. */
export const LAID_FLOOR_OVER = 90;
/** …and no river's floor broader than twice this, km (the greatest rivers' floors are tens of km wide: on a map of a few hundred km that would be the whole plain). */
export const LAID_FLOOR_MOST = 5;
export const THETA = 0.45;
/** A region's relief is carved on its full grid up to this many cells (beyond, on one half as fine). */
export const REGION_FULL_CELLS = 4_300_000;
/** Flat maps under this size (km) are a region of a land, made at its true size by the regional generator. */
export const REGION_KM = 3000;
/** A map laid from the Earth is planned on itself as it would be at this many cells of its longer side: the same plan, and so the same land, whatever the map's detail. */
export const PLAN_CELLS = 256;
/** Land laid from the Earth is raised by no more than this, where the highest mountains are asked for (see where it is used). */
export const EARTH_RAISE = 1.8;
/** More rivers than this are asked for only of a great map (the most a region is given). */
export const MANY_RIVERS = 70;
/** About 35°: steeper hillslopes fail. */
export const MAX_SLOPE_M_PER_KM = 700;

/**
 * How much of a range an old, worn belt is beside a young one. On a piece of a continent the old
 * belts are ranges too (the Urals, the Appalachians): looked for, and made into range objects.
 */
export const OLD_BELT = 0.55;
/**
 * An old belt is as much gentler than a young one of the same making: its relief over some km is
 * about a third of a young range's (measured over 8 km: the Appalachians 130 m, the Urals 90,
 * the Carpathians 175, against 350 to 575 in the Alps, the Caucasus, the Himalaya).
 */
export const OLD_STEEP = 0.3;
/**
 * Where an old belt is raised anew, by a noise that wanders over the world (see where it is
 * used): from none of it to all of it. Two fifths of the noise lie above the upper bound, three
 * tenths below the lower.
 */
export const ANEW_FROM = -0.14;
export const ANEW_TO = 0.06;
/** How old land counts as, for the forms it is given (see realLand.ts): a young belt's, an old belt's, hill country's. */
export const AGE_YOUNG = 0.08;
export const AGE_OLD = 0.9;
export const AGE_HILLS = 0.85;
