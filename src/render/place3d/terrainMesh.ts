import type { Place3DData } from './sceneData';

/*
 * Builds the 3D inner terrain heightfield mesh and combined water mesh
 * (open sea/lakes inside the place plus smooth flowing river ribbons).
 */

export interface TerrainGeometry3D {
  /** Interleaved: x, groundY, z, nx, ny, nz, u, v (8 floats/vertex). */
  vertices: Float32Array;
  indices: Uint32Array;
}

export interface WaterGeometry3D {
  /** Interleaved: x, waterY, z, bedY, flowX, flowZ (6 floats/vertex). */
  vertices: Float32Array;
  indices: Uint32Array;
}

/**
 * Build the high-detail inner terrain heightfield mesh for the detail place.
 * Triangles use CCW winding (+Y outward normals) matching `scene.heightAt`.
 */
export function buildTerrainGeometry(scene: Place3DData): TerrainGeometry3D {
  const { gridW, gridH, widthM, depthM, halfW, halfD, heights } = scene;
  const vertCount = gridW * gridH;
  // (the ground's own points, and its edge once more, let down: see the skirt below)
  const edgeCount = 2 * (gridW + gridH);
  const vertices = new Float32Array((vertCount + edgeCount) * 8);
  const dx = widthM / (gridW - 1);
  const dz = depthM / (gridH - 1);

  for (let j = 0; j < gridH; j++) {
    const v = j / (gridH - 1);
    const z = v * depthM - halfD;
    const jPrev = Math.max(0, j - 1);
    const jNext = Math.min(gridH - 1, j + 1);
    const spanZ = (jNext - jPrev) * dz;

    for (let i = 0; i < gridW; i++) {
      const u = i / (gridW - 1);
      const x = u * widthM - halfW;
      const idx = j * gridW + i;
      const h = heights[idx];

      const iPrev = Math.max(0, i - 1);
      const iNext = Math.min(gridW - 1, i + 1);
      const spanX = (iNext - iPrev) * dx;

      const dhdx = (heights[j * gridW + iNext] - heights[j * gridW + iPrev]) / spanX;
      const dhdz = (heights[jNext * gridW + i] - heights[jPrev * gridW + i]) / spanZ;
      // Surface tangent_x = (1, dhdx, 0), tangent_z = (0, dhdz, 1)
      // Outward (+Y) normal = tangent_z × tangent_x = (-dhdx, 1, -dhdz)
      const len = Math.hypot(-dhdx, 1, -dhdz) || 1;
      const o = idx * 8;
      vertices[o] = x;
      vertices[o + 1] = h;
      vertices[o + 2] = z;
      vertices[o + 3] = -dhdx / len;
      vertices[o + 4] = 1 / len;
      vertices[o + 5] = -dhdz / len;
      vertices[o + 6] = u;
      vertices[o + 7] = v;
    }
  }

  // A skirt: the ground's edge let down, a wall about the place under its ground. The land beyond the place is
  // drawn by other triangles than the place's own (see flightGround.ts), which meet its edge only at their own
  // points; where they lie a little lower between them, the skirt is what shows, and not the sky under the place.
  const skirtM = Math.max(8, Math.min(widthM, depthM) * 0.01);
  const edge: number[] = [];
  for (let i = 0; i < gridW; i++) edge.push(i);
  for (let j = 0; j < gridH; j++) edge.push(j * gridW + gridW - 1);
  for (let i = gridW - 1; i >= 0; i--) edge.push((gridH - 1) * gridW + i);
  for (let j = gridH - 1; j >= 0; j--) edge.push(j * gridW);
  for (let e = 0; e < edgeCount; e++) {
    const from = edge[e] * 8;
    const to = (vertCount + e) * 8;
    for (let k = 0; k < 8; k++) vertices[to + k] = vertices[from + k];
    vertices[to + 1] -= skirtM;
  }

  const quads = (gridW - 1) * (gridH - 1);
  const indices = new Uint32Array(quads * 6 + edgeCount * 6);
  let ptr = 0;
  for (let j = 0; j < gridH - 1; j++) {
    for (let i = 0; i < gridW - 1; i++) {
      const a = j * gridW + i; // (0,0) NW
      const b = a + 1; // (1,0) NE
      const c = a + gridW; // (0,1) SW
      const d = c + 1; // (1,1) SE
      // Diagonal a-d matches scene.heightAt:
      // Triangle 1 (SW): a -> c -> d  => (0,0,1) × (1,0,1) = (0,+1,0)
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = d;
      // Triangle 2 (NE): a -> d -> b  => (1,0,1) × (1,0,0) = (0,+1,0)
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
    }
  }

  // (the skirt's triangles: round the place north, east, south, west, each facing out)
  for (let e = 0; e < edgeCount; e++) {
    const n = (e + 1) % edgeCount;
    if (edge[e] === edge[n]) continue;
    indices[ptr++] = edge[e];
    indices[ptr++] = edge[n];
    indices[ptr++] = vertCount + e;
    indices[ptr++] = edge[n];
    indices[ptr++] = vertCount + n;
    indices[ptr++] = vertCount + e;
  }

  return { vertices, indices: indices.subarray(0, ptr) };
}

/**
 * Build combined water geometry:
 * 1) Open water surfaces (sea & lakes) with clean shoreline overlap into the ground.
 * 2) Flowing 3D river ribbons along river splines inside the place.
 */
export function buildWaterGeometry(scene: Place3DData): WaterGeometry3D {
  const { gridW, gridH, widthM, depthM, halfW, halfD, heights, waterY, rivers } = scene;
  const verts: number[] = [];
  const idx: number[] = [];

  // Map grid index -> water vertex index for quads that contain water.
  const vertMap = new Int32Array(gridW * gridH).fill(-1);
  // Compute a water level for shore vertices adjacent to wet vertices so the water plane extends smoothly into sloped banks.
  const extWater = new Float32Array(waterY);
  for (let j = 0; j < gridH; j++) {
    for (let i = 0; i < gridW; i++) {
      const k = j * gridW + i;
      if (!Number.isNaN(extWater[k])) continue;
      let sum = 0;
      let n = 0;
      for (let dj = -1; dj <= 1; dj++) {
        const nj = j + dj;
        if (nj < 0 || nj >= gridH) continue;
        for (let di = -1; di <= 1; di++) {
          const ni = i + di;
          if (ni < 0 || ni >= gridW) continue;
          const wv = waterY[nj * gridW + ni];
          if (!Number.isNaN(wv)) {
            sum += wv;
            n++;
          }
        }
      }
      if (n > 0) extWater[k] = sum / n;
    }
  }

  const getVert = (i: number, j: number): number => {
    const k = j * gridW + i;
    if (vertMap[k] >= 0) return vertMap[k];
    const id = verts.length / 6;
    vertMap[k] = id;
    const x = (i / (gridW - 1)) * widthM - halfW;
    const z = (j / (gridH - 1)) * depthM - halfD;
    verts.push(x, extWater[k], z, heights[k], 0, 0);
    return id;
  };

  for (let j = 0; j < gridH - 1; j++) {
    for (let i = 0; i < gridW - 1; i++) {
      const a = j * gridW + i;
      const b = a + 1;
      const c = a + gridW;
      const d = c + 1;
      // Emit quad if at least one corner is genuinely wet (not just extrapolated).
      if (Number.isNaN(waterY[a]) && Number.isNaN(waterY[b]) && Number.isNaN(waterY[c]) && Number.isNaN(waterY[d])) continue;
      const va = getVert(i, j);
      const vb = getVert(i + 1, j);
      const vc = getVert(i, j + 1);
      const vd = getVert(i + 1, j + 1);
      idx.push(va, vc, vd, va, vd, vb);
    }
  }

  // Add smooth 3D river ribbons along river centerlines (continuing cleanly through nearby valleys).
  for (const riv of rivers) {
    const n = riv.pts.length;
    if (n < 2) continue;
    const surfaceH = new Float32Array(n);
    const inOpenSea = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const [px, pz] = riv.pts[k];
      const ground = scene.worldHeightAt(px, pz);
      const openW = scene.worldWaterAt(px, pz);
      const hw = riv.halfWidths[k];
      const lift = Math.min(2.2, 0.3 + hw * 0.045);
      if (openW !== null) {
        surfaceH[k] = Math.max(openW + 0.03, ground + 0.05);
        if (ground < openW - 1.2) inOpenSea[k] = 1;
      } else {
        surfaceH[k] = ground + lift;
      }
    }
    // Gentle 3-tap smoothing of river surface height.
    const smoothH = new Float32Array(surfaceH);
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 1; k < n - 1; k++) {
        smoothH[k] = surfaceH[k - 1] * 0.25 + surfaceH[k] * 0.5 + surfaceH[k + 1] * 0.25;
      }
      surfaceH.set(smoothH);
    }

    const base = verts.length / 6;
    for (let k = 0; k < n; k++) {
      const [px, pz] = riv.pts[k];
      const prev = riv.pts[Math.max(0, k - 1)];
      const next = riv.pts[Math.min(n - 1, k + 1)];
      const tx = next[0] - prev[0];
      const tz = next[1] - prev[1];
      const len = Math.hypot(tx, tz) || 1;
      const fx = tx / len;
      const fz = tz / len;
      // Right perpendicular to flow (fx, fz) looking down from +Y: (-fz, fx)
      const rx = -fz;
      const rz = fx;
      const hw = riv.halfWidths[k] * 1.15;
      const lx = px - rx * hw;
      const lz = pz - rz * hw;
      const rxp = px + rx * hw;
      const rzp = pz + rz * hw;
      const wy = surfaceH[k];
      const midBed = wy - Math.max(1.2, Math.min(5, hw * 0.22));
      const edgeBed = wy - 0.12;
      verts.push(lx, wy, lz, edgeBed, fx, fz);
      verts.push(px, wy + 0.04, pz, midBed, fx, fz);
      verts.push(rxp, wy, rzp, edgeBed, fx, fz);

      if (k > 0 && !(inOpenSea[k - 1] && inOpenSea[k])) {
        const p0 = base + (k - 1) * 3;
        const c0 = base + k * 3;
        idx.push(p0, p0 + 1, c0 + 1, p0, c0 + 1, c0);
        idx.push(p0 + 1, p0 + 2, c0 + 2, p0 + 1, c0 + 2, c0 + 1);
      }
    }
  }

  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(idx),
  };
}
