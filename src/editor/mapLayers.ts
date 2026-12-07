import { assetLibrary } from '../assets/library';
import { mapLong } from '../model/names';
import type { MapRenderer } from '../render/MapRenderer';
import { NameLayer } from '../render/NameLayer';
import { BuildingLayer } from '../render/BuildingLayer';
import { ObjectLayer } from '../render/ObjectLayer';
import { OverlayLayer } from '../render/OverlayLayer';
import { PathLayer } from '../render/PathLayer';
import { PeakLayer } from '../render/PeakLayer';
import { BuildingMarkLayer } from '../render/BuildingMarkLayer';
import { SettlementLayer } from '../render/SettlementLayer';
import { PlanPreviewLayer } from '../render/PlanPreviewLayer';
import { SitePickLayer } from '../render/SitePickLayer';
import { ReferenceLayer } from '../render/ReferenceLayer';
import { LabelLayer, TerritoryLayer } from '../render/TerritoryLayer';
import { useEditor } from '../store/editorStore';
import { isOpenWater } from '../terrain/lakes';
import type { TerrainModel } from '../terrain/TerrainModel';
import { freshGeography, regionAt } from './geography/current';

/** What is drawn over the terrain of the open map, a layer a kind. */
export interface Layers {
  objects: ObjectLayer;
  paths: PathLayer;
  /** The buildings of the map's places, seen from above (see BuildingLayer). */
  buildings: BuildingLayer;
  /** Political borders: drawn and shown with the territories they divide. */
  borders: PathLayer;
  territories: TerritoryLayer;
  labels: LabelLayer;
  names: NameLayer;
  peaks: PeakLayer;
  settlements: SettlementLayer;
  buildingMarks: BuildingMarkLayer;
  sitePick: SitePickLayer;
  planPreview: PlanPreviewLayer;
  overlay: OverlayLayer;
  reference: ReferenceLayer;
}

/** The map the editor has open: its rasters, its picture, the layers over it (none while no map is open). */
export interface OpenMap {
  model: TerrainModel | null;
  renderer: MapRenderer | null;
  layers: Layers | null;
}

/** The layers of a map just opened, made and handed to its renderer in the order they lie. */
export function buildLayers(renderer: MapRenderer, model: TerrainModel): Layers {
  const objects = new ObjectLayer(() => renderer.requestRender());
  const paths = new PathLayer('road', () => renderer.requestRender());
  // (roads' true widths are in metres)
  paths.setScale(model.geo.kmPerCellY);
  const borders = new PathLayer('border', () => renderer.requestRender());
  const territories = new TerritoryLayer();
  const longSide = () => mapLong(model.W, model.H);
  // a label naming a landmass or body of water shows while that is still there
  // (and an adaptive one hides when it is smaller on screen than the name: its size as measured,
  // or as it was when the label was made)
  const labels = new LabelLayer(
    renderer.camera,
    longSide,
    (a) => isOpenWater(model, a.x, a.y) !== a.land,
    (a) => {
      const g = freshGeography();
      const r = g ? regionAt(g, a.x, a.y) : null;
      if (r && r.land === a.land) return [r.x1 - r.x0, r.y1 - r.y0];
      return a.w ? [a.w, a.h ?? a.w] : null;
    },
  );
  const names = new NameLayer(renderer.camera, longSide, model.W);
  // names keep clear of labels, peak markers of both
  names.labels = labels;
  const peaks = new PeakLayer(renderer.camera, model.W, longSide);
  peaks.avoid = names;
  const overlay = new OverlayLayer(model.geo, (id) => labels.bounds(id));
  {
    const st = useEditor.getState();
    overlay.set({ areas: { show: st.task === 'places' || st.tool === 'area', active: null, hover: null, handles: st.tool === 'area' } });
  }
  // the tracing picture sits on the terrain, under borders, rivers and symbols
  const reference = new ReferenceLayer((id) => assetLibrary.referenceBlob(id), () => renderer.requestRender());
  // buildings stand on the ground and its roads, under the map's symbols and names
  const buildings = new BuildingLayer(
    (y) => ({ mx: Math.abs(model.geo.kmPerCellX(y)) * 1000, my: model.geo.kmPerCellY * 1000 }),
    () => renderer.requestRender(),
  );
  // the marks of settlements: over the buildings they stand for, under the map's names
  const scale = (y: number) => ({ mx: Math.abs(model.geo.kmPerCellX(y)) * 1000, my: model.geo.kmPerCellY * 1000 });
  const settlements = new SettlementLayer(renderer.camera, model.W, scale);
  // (signs over the buildings that matter, at the middle distance: over the roofs, under the settlements' marks)
  const buildingMarks = new BuildingMarkLayer(renderer.camera, scale);
  // (the sites offered for a settlement about to be generated: over everything, for they are to be clicked)
  const sitePick = new SitePickLayer(renderer.camera, () => renderer.requestRender());
  // (a settlement's plan shown before it is built: over the land and what stands on it, under the map's names)
  const planPreview = new PlanPreviewLayer(() => renderer.requestRender());
  renderer.addLayers([reference, territories, borders, paths, buildings, objects, planPreview, buildingMarks, settlements, names, labels, peaks, sitePick], overlay);
  return { objects, paths, buildings, borders, territories, labels, names, peaks, settlements, buildingMarks, sitePick, planPreview, overlay, reference };
}
