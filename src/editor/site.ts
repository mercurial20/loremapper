import { pathLine } from '../model/curves';
import type { RoadLine } from '../model/buildingRules';
import { survey, type SiteEnv, type Survey, type Water } from '../model/site';
import { useDoc } from '../store/docStore';
import type { AreaLand } from '../terrain/areaLand';
import { isOpenWater } from '../terrain/lakes';
import { riverDistance } from '../terrain/riverField';
import { areaLands } from './areaLands';
import { allBuildings, roadLines, scaleAt } from './buildings';
import { editor } from './Editor';

/*
 * A place of the map surveyed (see model/site.ts): its ground, its waters and what grows on it
 * read from the place's own land, its rivers and roads from the map's lines.
 */

/** The map's rivers as lines with their half breadths, metres. */
export function riverLines(): RoadLine[] {
  const model = editor.model!;
  const cellM = model.geo.kmPerCellY * 1000;
  const lines: RoadLine[] = [];
  for (const p of Object.values(useDoc.getState().doc.paths)) {
    if (p.kind !== 'river' || p.hidden || p.points.length < 2) continue;
    lines.push({ id: p.id, pts: pathLine(p, 8, 6) as [number, number][], halfM: (p.width / 2) * cellM });
  }
  return lines;
}

/** What water a point of the world is, as the map draws it: the sea or a lake (the world's, or the place's own), or a river. */
export function waterAt(land: AreaLand | null, x: number, y: number): Water {
  const world = editor.model!;
  // (in the place: its own shore, as it is drawn there)
  if (land?.holds(x, y) ? isOpenWater(land.model, ...land.toArea(x, y)) : isOpenWater(world, x, y)) return 'still';
  const wet = areaLands.waterAt(land, x, y);
  if (wet !== undefined) return wet ? 'river' : 'dry';
  const rivers = editor.rivers;
  return rivers && riverDistance(rivers.grid, world.geo.wrapX(x), y) < 0 ? 'river' : 'dry';
}

/**
 * Survey a place of the map. Its ground and its biomes are read from the place's middle level
 * where it has one (cells of some 15 m: fine enough for a lattice of tens of metres, and the
 * whole of a place 10 km across is a few tiles of it, where its metre cells would be thousands).
 */
export async function surveyPlace(areaId: string): Promise<{ sv: Survey; land: AreaLand } | null> {
  const area = useDoc.getState().doc.areas[areaId];
  const world = editor.model;
  if (!area || !world) return null;
  const land = await areaLands.open(areaId);
  if (!land) return null;
  const read = land.middle ?? land;
  const g = read.model.biome;
  const env: SiteEnv = {
    frame: { x: area.x, y: area.y, w: area.w, h: area.h },
    scale: scaleAt(area.y + area.h / 2),
    groundAt: (x, y) => (read.holds(x, y) ? read.model.heightAt(...read.toArea(x, y)) : world.heightAt(x, y)),
    waterAt: (x, y) => waterAt(read, x, y),
    biomeAt: (x, y) => {
      if (!read.holds(x, y)) return -1;
      const [ax, ay] = read.toArea(x, y);
      let best = -1;
      let most = 40;
      for (let c = 0; c < g.channels; c++) {
        const share = g.sample(ax / g.scale, ay / g.scale, c);
        if (share > most) {
          most = share;
          best = c;
        }
      }
      return best;
    },
    rivers: riverLines(),
    roads: roadLines(),
    buildings: allBuildings(),
  };
  return { sv: survey(env), land };
}
