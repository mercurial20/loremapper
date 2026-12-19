import { clamp, smoothstep } from '../../core/math';
import { BIOME_CHANNELS } from '../../core/planet';
import { DRY_LAND, isLake, type TerrainModel } from '../../terrain/TerrainModel';
import { riverDistance } from '../../terrain/riverField';
import type { TileGrid } from '../../terrain/TileGrid';
import { hexToRgb, type StylePreset } from '../styles';

/*
 * Builds a watertight logarithmic concentric-ring mesh of the real surrounding world
 * radiating seamlessly from the detail place's exact perimeter out to the maximum
 * planetary / human-vision horizon (~200+ km).
 *
 * Every outer vertex is sampled directly from the exact map data:
 *   - world.drawnHeightAt (cubic B-spline matching Loremapper's 2D map & detail kernel v2)
 *   - world.lake (lakes, sea, DRY_LAND depressions)
 *   - world.water (painted streams/canals)
 *   - worldRivers (river distance field)
 *   - world.biome + active StylePreset color ramp
 *
 * Vertex layout (SURROUND_STRIDE = 11 floats):
 *   x, groundY, z, nx, ny, nz, r, g, b, snow, forest
 * Water vertex layout (6 floats, identical to buildWaterGeometry):
 *   x, waterY, z, bedY, flowX, flowZ
 */

export const SURROUND_STRIDE = 11;

export interface SurroundGeometry3D {
  /** Interleaved: x, groundY, z, nx, ny, nz, r, g, b, snow, forest (11 floats/vertex). */
  vertices: Float32Array;
  indices: Uint32Array;
  /** Interleaved: x, waterY, z, bedY, flowX, flowZ (6 floats/vertex). */
  waterVertices: Float32Array;
  waterIndices: Uint32Array;
  /** Outer radius in metres covered by the surrounding world mesh. */
  maxRadiusM: number;
  /** Number of concentric rings (including Ring 0 at the place edge). */
  ringCount: number;
  /**
   * The rings one by one, from the place's edge outwards: how far out each lies (`off`, metres),
   * how far it has gone from the place's rectangle to a circle (`round`, 0 to 1), and where the
   * ground and the water within it end in their index lists. With these the ground may be drawn
   * out to a ring and no farther (see `collar`).
   */
  rings: { off: number; round: number; indexEnd: number; waterIndexEnd: number }[];
}

/**
 * The ground about the place kept when the land beyond is drawn by other means (a flight's ground):
 * the rings out to half as far again as `reachM`, where the place's own relief is told no more.
 * Gives how many indices of the ground and of the water to draw, the line the collar ends on (how
 * far out, how round: the other water is cut along it), and a line within it, at `reachM` (the
 * other ground is cut along that one, so the two lie one over the other between the lines and no
 * gap shows where their triangles differ).
 */
export function collar(
  s: SurroundGeometry3D,
  reachM: number,
): { indices: number; waterIndices: number; off: number; round: number; innerOff: number; innerRound: number } {
  const last = s.rings[s.rings.length - 1];
  const ring = s.rings.find((r) => r.off >= reachM * 1.5) ?? last;
  const inner = s.rings.find((r) => r.off >= reachM) ?? last;
  return { indices: ring.indexEnd, waterIndices: ring.waterIndexEnd, off: ring.off, round: ring.round, innerOff: inner.off, innerRound: inner.round };
}

export interface SurroundBuildInput {
  gridW: number;
  gridH: number;
  widthM: number;
  depthM: number;
  halfW: number;
  halfD: number;
  heights: Float32Array;
  waterY: Float32Array;
  biomes: Uint8Array;
  albedoTex: Uint8Array;
  refY: number;
  seaLevel: number;
  worldCellM: number;
  horizonMaxM: number;
  style: StylePreset;
  biomeVis: number;
  world: TerrainModel;
  worldRivers: TileGrid<Float32Array> | null;
  toWorldFar: (x: number, z: number) => [number, number];
}

export interface LandPalette {
  sea: number;
  maxElev: number;
  biomeVis: number;
  landStops: [number, [number, number, number]][];
  biomeCols: [number, number, number][];
  beachCol: [number, number, number];
  bedCol: [number, number, number];
}

/** Precompute normalized RGB palette tables for fast exact style + biome coloring. */
export function makeLandPalette(style: StylePreset, world: TerrainModel, biomeVis: number): LandPalette {
  const landStops: [number, [number, number, number]][] = style.land.map(([t, hex]) => {
    const rgb = hexToRgb(hex);
    return [t, [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255]];
  });
  const biomeCols = style.biomes.map((hex) => {
    const rgb = hexToRgb(hex);
    return [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255] as [number, number, number];
  });
  const beachCol: [number, number, number] = landStops[0]?.[1] ?? [0.76, 0.72, 0.58];
  const bedCol: [number, number, number] = [beachCol[0] * 0.62, beachCol[1] * 0.6, beachCol[2] * 0.52];
  return {
    sea: world.seaLevel,
    maxElev: Math.max(100, world.planet.maxElevation),
    biomeVis,
    landStops,
    biomeCols,
    beachCol,
    bedCol,
  };
}

/** Sample style elevation ramp from precomputed RGB stops. */
function samplePaletteRamp(stops: [number, [number, number, number]][], t: number, out: [number, number, number]) {
  const f = clamp(t, 0, 1);
  let k = 1;
  while (k < stops.length - 1 && f > stops[k][0]) k++;
  const a = stops[k - 1];
  const b = stops[k];
  const s = clamp((f - a[0]) / Math.max(1e-6, b[0] - a[0]), 0, 1);
  out[0] = a[1][0] + (b[1][0] - a[1][0]) * s;
  out[1] = a[1][1] + (b[1][1] - a[1][1]) * s;
  out[2] = a[1][2] + (b[1][2] - a[1][2]) * s;
}

/**
 * Compute exact map-faithful sRGB surface albedo & snow weight for a terrain sample.
 * Shared between the inner place albedo texture and the surrounding world mesh so the
 * seam across the place boundary is completely invisible.
 */
export function sampleLandColor(
  pal: LandPalette,
  rawH: number,
  rawW: number,
  isDry: boolean,
  biomeWeights: ArrayLike<number>,
  biomeOffset: number,
  riverWet01: number,
  outRgb: [number, number, number],
): { snow: number; forest: number; wet: number } {
  const overSea = Math.max(0, rawH - pal.sea);
  samplePaletteRamp(pal.landStops, overSea / pal.maxElev, outRgb);

  if (pal.biomeVis > 0.001) {
    let br = 0;
    let bg = 0;
    let bb = 0;
    let total = 0;
    for (let c = 0; c < BIOME_CHANNELS; c++) {
      const w = biomeWeights[biomeOffset + c] / 255;
      if (w <= 0.001) continue;
      br += pal.biomeCols[c][0] * w;
      bg += pal.biomeCols[c][1] * w;
      bb += pal.biomeCols[c][2] * w;
      total += w;
    }
    if (total > 0.001) {
      const k = clamp(total, 0, 1) * pal.biomeVis * 0.85;
      const inv = 1 / total;
      outRgb[0] = outRgb[0] * (1 - k) + br * inv * k;
      outRgb[1] = outRgb[1] * (1 - k) + bg * inv * k;
      outRgb[2] = outRgb[2] * (1 - k) + bb * inv * k;
    }
  }

  let wet = riverWet01;
  if (!Number.isNaN(rawW)) {
    const depth = rawW - rawH;
    if (depth > 0) {
      const dk = clamp(depth / 6, 0, 1);
      outRgb[0] = outRgb[0] * (1 - dk * 0.55) + pal.bedCol[0] * (dk * 0.55);
      outRgb[1] = outRgb[1] * (1 - dk * 0.55) + pal.bedCol[1] * (dk * 0.55);
      outRgb[2] = outRgb[2] * (1 - dk * 0.55) + pal.bedCol[2] * (dk * 0.55);
      wet = 1;
    }
  } else if (!isDry && overSea < 2.2) {
    const shore = 1 - clamp(overSea / 2.2, 0, 1);
    outRgb[0] = outRgb[0] * (1 - shore * 0.45) + pal.beachCol[0] * (shore * 0.45);
    outRgb[1] = outRgb[1] * (1 - shore * 0.45) + pal.beachCol[1] * (shore * 0.45);
    outRgb[2] = outRgb[2] * (1 - shore * 0.45) + pal.beachCol[2] * (shore * 0.45);
  }

  if (riverWet01 > 0) {
    const rk = riverWet01 * 0.42;
    outRgb[0] = outRgb[0] * (1 - rk) + pal.bedCol[0] * rk;
    outRgb[1] = outRgb[1] * (1 - rk) + pal.bedCol[1] * rk;
    outRgb[2] = outRgb[2] * (1 - rk) + pal.bedCol[2] * rk;
  }

  return {
    snow: biomeWeights[biomeOffset + 5] / 255,
    forest: biomeWeights[biomeOffset + 1] / 255,
    wet,
  };
}

/** Fast single-pass bilinear sample of all 8 world biome channels into `out` (0..255). */
export function sampleWorldBiomes(world: TerrainModel, wx: number, wy: number, out: Float32Array) {
  const g = world.biome;
  const u = wx / g.scale - 0.5;
  const v = wy / g.scale - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  for (let c = 0; c < BIOME_CHANNELS; c++) {
    out[c] =
      g.get(x0, y0, c) * w00 +
      g.get(x0 + 1, y0, c) * w10 +
      g.get(x0, y0 + 1, c) * w01 +
      g.get(x0 + 1, y0 + 1, c) * w11;
  }
}

interface RingMeta {
  start: number;
  count: number;
  off: number;
}

/**
 * Build the watertight surrounding world terrain & water geometry radiating from Ring 0
 * (the exact inner place perimeter) out to `horizonMaxM`.
 */
export function buildSurroundGeometry(inp: SurroundBuildInput): SurroundGeometry3D {
  const {
    gridW,
    gridH,
    widthM,
    depthM,
    halfW,
    halfD,
    heights,
    waterY,
    biomes,
    albedoTex,
    refY,
    seaLevel,
    worldCellM,
    horizonMaxM,
    style,
    biomeVis,
    world,
    worldRivers,
    toWorldFar,
  } = inp;

  const segX = gridW - 1;
  const segZ = gridH - 1;
  const dx = widthM / segX;
  const dz = depthM / segZ;
  const step0 = Math.max(dx, dz);
  const baseR = Math.hypot(halfW, halfD);
  const morphSpan = Math.max(widthM, depthM) * 3.0;
  const blendSpan = Math.max(45, Math.min(halfW, halfD) * 0.14);

  // Collect exact Ring 0 perimeter grid indices walking clockwise looking down from +Y:
  // North (W->E), East (N->S), South (E->W), West (S->N).
  const P0 = 2 * (segX + segZ);
  const perimIdx = new Int32Array(P0);
  const perimI = new Int32Array(P0);
  const perimJ = new Int32Array(P0);
  const perimX = new Float32Array(P0);
  const perimZ = new Float32Array(P0);
  const perimR0 = new Float32Array(P0);
  const perimCos = new Float32Array(P0);
  const perimSin = new Float32Array(P0);
  // Hand-sculpted delta at the place edge (inner height - world drawnHeight) for smooth blending onto Ring 1..3
  const perimDeltaH = new Float32Array(P0);

  let p = 0;
  const pushPerim = (i: number, j: number) => {
    const idx = j * gridW + i;
    const x = (i / segX) * widthM - halfW;
    const z = (j / segZ) * depthM - halfD;
    const r0 = Math.hypot(x, z) || 1;
    perimIdx[p] = idx;
    perimI[p] = i;
    perimJ[p] = j;
    perimX[p] = x;
    perimZ[p] = z;
    perimR0[p] = r0;
    perimCos[p] = x / r0;
    perimSin[p] = z / r0;
    const [wx, wy] = toWorldFar(x, z);
    const wh = world.drawnHeightAt(wx, wy) - refY;
    perimDeltaH[p] = heights[idx] - wh;
    p++;
  };
  for (let i = 0; i < segX; i++) pushPerim(i, 0);
  for (let j = 0; j < segZ; j++) pushPerim(segX, j);
  for (let i = segX; i > 0; i--) pushPerim(i, segZ);
  for (let j = segZ; j > 0; j--) pushPerim(0, j);

  // Build ring schedule:
  // Ring 0: P0 vertices (off = 0, exact match to inner grid)
  // Ring 1: P0/2 vertices (2:1 stitch, zero T-junctions)
  // Ring 2: P0/4 vertices (2:1 stitch, zero T-junctions)
  // Rings 3..N: P0/4 vertices expanding exponentially to horizonMaxM
  const canDecimate1 = P0 % 2 === 0;
  const canDecimate2 = P0 % 4 === 0;
  const P1 = canDecimate1 ? P0 / 2 : P0;
  const P2 = canDecimate2 ? P0 / 4 : P1;

  const off1 = Math.max(step0 * 1.8, 12);
  const off2 = Math.max(step0 * 4.5, 32);
  const maxOff = Math.max(horizonMaxM - baseR, off2 * 10, 25_000);
  const outerRings = 64;
  const ratio = Math.pow(maxOff / off2, 1 / outerRings);

  const ringOffs: number[] = [0, off1, off2];
  const ringCounts: number[] = [P0, P1, P2];
  for (let r = 1; r <= outerRings; r++) {
    ringOffs.push(off2 * Math.pow(ratio, r));
    ringCounts.push(P2);
  }
  const ringCount = ringOffs.length;

  const rings: RingMeta[] = [];
  let totalVerts = 0;
  for (let r = 0; r < ringCount; r++) {
    rings.push({ start: totalVerts, count: ringCounts[r], off: ringOffs[r] });
    totalVerts += ringCounts[r];
  }

  const vertices = new Float32Array(totalVerts * SURROUND_STRIDE);
  const ringWater = new Float32Array(totalVerts).fill(NaN);
  const pal = makeLandPalette(style, world, biomeVis);
  const sw = style.water;
  const wRgbRaw = hexToRgb(sw[Math.min(1, sw.length - 1)]?.[1] ?? '#4c88b0');
  const channelWaterRgb: [number, number, number] = [wRgbRaw[0] / 255, wRgbRaw[1] / 255, wRgbRaw[2] / 255];
  const biomeBuf = new Float32Array(BIOME_CHANNELS);
  const rgbBuf: [number, number, number] = [0, 0, 0];

  // Fill Ring 0 directly from the inner place perimeter (100% exact position, height, albedo, water).
  for (let k = 0; k < P0; k++) {
    const idx = perimIdx[k];
    const i = perimI[k];
    const j = perimJ[k];
    const o = k * SURROUND_STRIDE;
    vertices[o] = perimX[k];
    vertices[o + 1] = heights[idx];
    vertices[o + 2] = perimZ[k];

    // Exact inner grid normal at this border vertex so lighting matches inner terrain seamlessly.
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(gridW - 1, i + 1);
    const jPrev = Math.max(0, j - 1);
    const jNext = Math.min(gridH - 1, j + 1);
    const dhdx = (heights[j * gridW + iNext] - heights[j * gridW + iPrev]) / ((iNext - iPrev) * dx);
    const dhdz = (heights[jNext * gridW + i] - heights[jPrev * gridW + i]) / ((jNext - jPrev) * dz);
    const nlen = Math.hypot(-dhdx, 1, -dhdz) || 1;
    vertices[o + 3] = -dhdx / nlen;
    vertices[o + 4] = 1 / nlen;
    vertices[o + 5] = -dhdz / nlen;

    const ao = idx * 4;
    vertices[o + 6] = albedoTex[ao] / 255;
    vertices[o + 7] = albedoTex[ao + 1] / 255;
    vertices[o + 8] = albedoTex[ao + 2] / 255;
    vertices[o + 9] = albedoTex[ao + 3] / 255;
    vertices[o + 10] = biomes[idx * BIOME_CHANNELS + 1] / 255;
    ringWater[k] = waterY[idx];
  }

  // Fill outer rings 1..ringCount-1 from the real world map data.
  for (let r = 1; r < ringCount; r++) {
    const rm = rings[r];
    const off = rm.off;
    const prevOff = rings[r - 1].off;
    const radialStep = Math.max(10, off - prevOff);
    const roundness = smoothstep(0, morphSpan, off);
    const deltaDecay = Math.exp(-off / blendSpan);
    const stride = P0 / rm.count;

    for (let k = 0; k < rm.count; k++) {
      const p0 = k * stride;
      const rad = perimR0[p0] + off + roundness * (baseR - perimR0[p0]);
      const x = perimCos[p0] * rad;
      const z = perimSin[p0] * rad;
      const [wx, wy] = toWorldFar(x, z);

      // Exact cubic B-spline elevation from the world map (+ decaying edge continuity blend on rings 1..3).
      const rawH = world.drawnHeightAt(wx, wy) + (deltaDecay > 0.002 ? perimDeltaH[p0] * deltaDecay : 0);
      const localH = rawH - refY;

      // Exact world lake / DRY_LAND / sea classification.
      const ix = clamp(Math.floor(wx), 0, world.W - 1);
      const iy = clamp(Math.floor(wy), 0, world.H - 1);
      const lv = world.lake.get(ix, iy);
      const isDry = lv === DRY_LAND && rawH < seaLevel;
      let rawW = NaN;
      if (isLake(lv) && rawH < lv + 0.05) {
        rawW = lv;
      } else if (rawH < seaLevel && !isDry) {
        rawW = seaLevel;
      }

      // Painted water & major world rivers (tint wet banks/channels cleanly; sloped rivers render as
      // exact 3D ribbons rather than coarse ring-grid water quads so water never floats over steep valleys).
      let riverWet = 0;
      let isChannelWater = false;
      const wp = world.water.sample(wx / world.water.scale, wy / world.water.scale);
      if (wp > 120) {
        riverWet = Math.max(riverWet, clamp(wp / 255, 0, 1));
        if (wp > 180) isChannelWater = true;
      }
      if (worldRivers && Number.isNaN(rawW)) {
        const bankM = riverDistance(worldRivers, wx, wy) * worldCellM;
        const reach = Math.max(12, Math.min(radialStep * 0.55, worldCellM * 0.25));
        if (bankM < reach) {
          riverWet = Math.max(riverWet, clamp(1 - bankM / reach, 0, 1));
          if (bankM <= 0) isChannelWater = true;
        }
      }

      // Exact world biomes + active map style palette.
      sampleWorldBiomes(world, wx, wy, biomeBuf);
      const info = sampleLandColor(pal, rawH, rawW, isDry, biomeBuf, 0, riverWet, rgbBuf);
      if (isChannelWater && Number.isNaN(rawW)) {
        // Subtle water sheen on very distant wide riverbeds outside ribbon range.
        rgbBuf[0] = rgbBuf[0] * 0.45 + channelWaterRgb[0] * 0.55;
        rgbBuf[1] = rgbBuf[1] * 0.45 + channelWaterRgb[1] * 0.55;
        rgbBuf[2] = rgbBuf[2] * 0.45 + channelWaterRgb[2] * 0.55;
      }

      const vi = rm.start + k;
      const o = vi * SURROUND_STRIDE;
      vertices[o] = x;
      vertices[o + 1] = localH;
      vertices[o + 2] = z;
      // Normals accumulated below from exact triangulated mesh faces.
      vertices[o + 3] = 0;
      vertices[o + 4] = 0;
      vertices[o + 5] = 0;
      vertices[o + 6] = rgbBuf[0];
      vertices[o + 7] = rgbBuf[1];
      vertices[o + 8] = rgbBuf[2];
      vertices[o + 9] = info.snow;
      vertices[o + 10] = info.forest;
      ringWater[vi] = Number.isNaN(rawW) ? NaN : rawW - refY;
    }
  }

  // Build watertight CCW (+Y) triangle index buffer across all rings.
  const triIdx: number[] = [];
  // (where each ring's strip ends in the list: ring r+1's is the strip from ring r out to it)
  const stripEnd: number[] = [0];
  for (let r = 0; r < ringCount - 1; r++) {
    const inner = rings[r];
    const outer = rings[r + 1];
    if (inner.count === outer.count * 2) {
      // Exact 2:1 decimation fan (3 triangles per outer edge, zero T-junctions).
      const m = outer.count;
      for (let k = 0; k < m; k++) {
        const a = inner.start + k * 2;
        const mid = inner.start + k * 2 + 1;
        const b = inner.start + ((k * 2 + 2) % inner.count);
        const A = outer.start + k;
        const B = outer.start + ((k + 1) % m);
        triIdx.push(a, mid, A, mid, B, A, mid, b, B);
      }
    } else {
      // 1:1 quad strip (2 triangles per outer edge, CCW +Y outward).
      const m = inner.count;
      for (let k = 0; k < m; k++) {
        const kn = (k + 1) % m;
        const a = inner.start + k;
        const b = inner.start + kn;
        const A = outer.start + k;
        const B = outer.start + kn;
        triIdx.push(a, b, B, a, B, A);
      }
    }
    stripEnd.push(triIdx.length);
  }
  const indices = new Uint32Array(triIdx);

  // Accumulate area-weighted smooth face normals for Rings 1..ringCount-1 (keeping Ring 0's exact inner normals).
  const nAcc = new Float32Array(totalVerts * 3);
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t];
    const i1 = indices[t + 1];
    const i2 = indices[t + 2];
    const o0 = i0 * SURROUND_STRIDE;
    const o1 = i1 * SURROUND_STRIDE;
    const o2 = i2 * SURROUND_STRIDE;
    const ax = vertices[o1] - vertices[o0];
    const ay = vertices[o1 + 1] - vertices[o0 + 1];
    const az = vertices[o1 + 2] - vertices[o0 + 2];
    const bx = vertices[o2] - vertices[o0];
    const by = vertices[o2 + 1] - vertices[o0 + 1];
    const bz = vertices[o2 + 2] - vertices[o0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    nAcc[i0 * 3] += nx; nAcc[i0 * 3 + 1] += ny; nAcc[i0 * 3 + 2] += nz;
    nAcc[i1 * 3] += nx; nAcc[i1 * 3 + 1] += ny; nAcc[i1 * 3 + 2] += nz;
    nAcc[i2 * 3] += nx; nAcc[i2 * 3 + 1] += ny; nAcc[i2 * 3 + 2] += nz;
  }
  for (let vi = P0; vi < totalVerts; vi++) {
    const nx = nAcc[vi * 3];
    const ny = Math.max(1e-4, nAcc[vi * 3 + 1]);
    const nz = nAcc[vi * 3 + 2];
    const len = Math.hypot(nx, ny, nz) || 1;
    const o = vi * SURROUND_STRIDE;
    vertices[o + 3] = nx / len;
    vertices[o + 4] = ny / len;
    vertices[o + 5] = nz / len;
  }

  // Build watertight surrounding water mesh on the exact same concentric rings (for sea, lakes, wide rivers).
  // First extrapolate shoreline water level onto dry vertices adjacent to wet vertices so coasts meet cleanly.
  const extWater = new Float32Array(ringWater);
  for (let r = 0; r < ringCount; r++) {
    const rm = rings[r];
    const prev = r > 0 ? rings[r - 1] : null;
    const next = r < ringCount - 1 ? rings[r + 1] : null;
    for (let k = 0; k < rm.count; k++) {
      const vi = rm.start + k;
      if (!Number.isNaN(extWater[vi])) continue;
      let sum = 0;
      let n = 0;
      const add = (idx: number) => {
        const wv = ringWater[idx];
        if (!Number.isNaN(wv)) {
          sum += wv;
          n++;
        }
      };
      // Tangential neighbors on same ring
      add(rm.start + ((k - 1 + rm.count) % rm.count));
      add(rm.start + ((k + 1) % rm.count));
      // Radial neighbors on inner / outer rings
      if (prev) {
        const pk = prev.count === rm.count * 2 ? k * 2 : k;
        add(prev.start + pk);
        if (prev.count === rm.count * 2) add(prev.start + ((pk + 1) % prev.count));
      }
      if (next) {
        const nk = rm.count === next.count * 2 ? (k >> 1) : k;
        add(next.start + nk);
      }
      if (n > 0) extWater[vi] = sum / n;
    }
  }

  const wVertMap = new Int32Array(totalVerts).fill(-1);
  const wVerts: number[] = [];
  const wIdx: number[] = [];
  const getWVert = (vi: number, fallbackLevel: number): number => {
    if (wVertMap[vi] >= 0) return wVertMap[vi];
    const id = wVerts.length / 6;
    wVertMap[vi] = id;
    const o = vi * SURROUND_STRIDE;
    const wy = Number.isNaN(extWater[vi]) ? fallbackLevel : extWater[vi];
    const groundY = vertices[o + 1];
    // Never spill water from a perched mountain lake or coast over a dry lower valley / depression.
    const bedY = Number.isNaN(ringWater[vi]) && groundY < wy - 0.8 ? wy + 1.0 : groundY;
    wVerts.push(vertices[o], wy, vertices[o + 2], bedY, 0, 0);
    return id;
  };

  const waterEnd: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    while (waterEnd.length < ringCount && stripEnd[waterEnd.length] <= t) waterEnd.push(wIdx.length);
    const i0 = indices[t];
    const i1 = indices[t + 1];
    const i2 = indices[t + 2];
    const w0 = ringWater[i0];
    const w1 = ringWater[i1];
    const w2 = ringWater[i2];
    if (Number.isNaN(w0) && Number.isNaN(w1) && Number.isNaN(w2)) continue;
    // Fallback level for any dry shore corner of a wet coastal triangle
    const level = !Number.isNaN(w0) ? w0 : !Number.isNaN(w1) ? w1 : w2;
    wIdx.push(getWVert(i0, level), getWVert(i1, level), getWVert(i2, level));
  }

  while (waterEnd.length < ringCount) waterEnd.push(wIdx.length);
  return {
    vertices,
    indices,
    waterVertices: new Float32Array(wVerts),
    waterIndices: new Uint32Array(wIdx),
    maxRadiusM: baseR + maxOff,
    ringCount,
    rings: rings.map((rm, r) => ({ off: rm.off, round: smoothstep(0, morphSpan, rm.off), indexEnd: stripEnd[r], waterIndexEnd: waterEnd[r] })),
  };
}
