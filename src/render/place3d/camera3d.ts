import { clamp } from '../../core/math';
import { mat4Invert, mat4LookAt, mat4Multiply, mat4Perspective, unproject, type Mat4, type Vec3 } from './math3d';

export type CameraMode = 'orbit' | 'walk' | 'fly';
export type SunPreset = 'morning' | 'day' | 'golden' | 'dusk';

export interface SunConfig {
  id: SunPreset;
  /** Unit vector pointing TOWARD the sun (+X east, +Y up, +Z south). */
  dir: Vec3;
  sunColor: Vec3;
  skyTop: Vec3;
  skyHorizon: Vec3;
  groundBounce: Vec3;
  fogColor: Vec3;
  /** Clear-air optical visibility range at sea level (metres, Koschmieder boundary layer). */
  visSeaM: number;
  /** Maximum human clear-air visibility ceiling from high alpine peaks (metres, Rayleigh limit). */
  visMaxM: number;
  ambient: number;
  exposure: number;
  /** Warm interior glow in building windows (stronger at golden hour and dusk). */
  windowGlow: number;
}

function norm(x: number, y: number, z: number): Vec3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Sun and atmosphere presets — default 'day' matches the 2D map's NW lighting angle. */
export const SUN_PRESETS: Record<SunPreset, SunConfig> = {
  morning: {
    id: 'morning',
    dir: norm(0.76, 0.42, 0.49),
    sunColor: [1.0, 0.88, 0.72],
    skyTop: [0.24, 0.50, 0.84],
    skyHorizon: [0.89, 0.84, 0.74],
    groundBounce: [0.36, 0.38, 0.30],
    fogColor: [0.84, 0.81, 0.75],
    visSeaM: 38_000,
    visMaxM: 165_000,
    ambient: 0.55,
    exposure: 1.18,
    windowGlow: 0.12,
  },
  day: {
    id: 'day',
    dir: norm(-0.56, 0.68, -0.47),
    sunColor: [1.0, 0.96, 0.89],
    skyTop: [0.18, 0.47, 0.84],
    skyHorizon: [0.74, 0.85, 0.94],
    groundBounce: [0.36, 0.39, 0.30],
    fogColor: [0.74, 0.83, 0.90],
    visSeaM: 48_000,
    visMaxM: 210_000,
    ambient: 0.58,
    exposure: 1.15,
    windowGlow: 0.0,
  },
  golden: {
    id: 'golden',
    dir: norm(-0.84, 0.25, 0.48),
    sunColor: [1.0, 0.65, 0.34],
    skyTop: [0.16, 0.30, 0.60],
    skyHorizon: [0.95, 0.60, 0.36],
    groundBounce: [0.36, 0.26, 0.19],
    fogColor: [0.86, 0.62, 0.44],
    visSeaM: 34_000,
    visMaxM: 145_000,
    ambient: 0.48,
    exposure: 1.24,
    windowGlow: 0.65,
  },
  dusk: {
    id: 'dusk',
    dir: norm(-0.88, 0.14, -0.45),
    sunColor: [0.78, 0.48, 0.60],
    skyTop: [0.06, 0.10, 0.26],
    skyHorizon: [0.46, 0.30, 0.42],
    groundBounce: [0.14, 0.15, 0.24],
    fogColor: [0.28, 0.23, 0.36],
    visSeaM: 26_000,
    visMaxM: 105_000,
    ambient: 0.44,
    exposure: 1.25,
    windowGlow: 1.15,
  },
};

/**
 * Physically-based human atmospheric visibility range (metres) as a function of viewer
 * altitude above sea level. Lower boundary-layer haze clears exponentially with elevation
 * (scale height ≈ 2.2 km), asymptotically capped by the human clear-air Rayleigh limit.
 */
export function computeVisibilityRangeM(eyeAboveSeaM: number, sun: SunConfig, planetRadiusM: number): number {
  const alt = Math.max(0, eyeAboveSeaM);
  const clearFrac = 1 - Math.exp(-alt / 2200);
  const range = sun.visSeaM + (sun.visMaxM - sun.visSeaM) * clearFrac;
  return Math.min(range, Math.max(25_000, planetRadiusM * 0.21));
}

/** Refracted geometric sea-horizon distance sqrt(2 * R_eff * h) in metres. */
export function computeHorizonDistanceM(eyeAboveSeaM: number, inv2Reff: number): number {
  if (inv2Reff <= 0 || eyeAboveSeaM <= 0) return Infinity;
  return Math.sqrt(eyeAboveSeaM / inv2Reff);
}

export interface Bounds3D {
  halfW: number;
  halfD: number;
  minY: number;
  maxY: number;
  seaY: number;
}

/**
 * Smoothly damped 3D camera supporting diorama Orbit, street-level Walk and free Flight.
 * Right-handed coordinates in metres: +X east, +Y up, +Z south.
 *
 * Orbit and Walk are kept to the place. A flight is not: the camera is a point in the air with a
 * heading, it goes where it looks (and sideways, up and down), over the place and out over the
 * world as far as `flightRect` lets it, never under the ground. It flies the faster the higher it
 * is, so a valley is crossed at a walk's pace close to the ground and a continent from high above.
 */
export class Camera3D {
  mode: CameraMode = 'orbit';
  /** Orbit target (metres, XZ plane) and smoothed target elevation. */
  tx = 0;
  ty = 0;
  tz = 0;
  goalTx = 0;
  goalTz = 0;
  /** Azimuth in radians: 0 looks North (-Z), +PI/2 looks West (-X). */
  yaw = 0.22;
  goalYaw = 0.22;
  /** Orbit elevation angle above horizontal (radians). */
  pitch = 0.56;
  goalPitch = 0.56;
  /** Distance from orbit target (metres). */
  dist = 400;
  goalDist = 400;

  /** Walk mode eye height above ground (metres) and pitch. */
  walkHeight = 2.6;
  goalWalkHeight = 2.6;
  walkPitch = 0.04;
  goalWalkPitch = 0.04;

  /** A flight: where the camera is, and how far up or down it looks (radians, up positive). Its heading is `yaw`. */
  flyX = 0;
  flyY = 300;
  flyZ = 0;
  goalFlyX = 0;
  goalFlyY = 300;
  goalFlyZ = 0;
  flyPitch = -0.35;
  goalFlyPitch = -0.35;
  /** How far a flight may go: west, north, east, south, metres. */
  flightRect: [number, number, number, number] = [-1e7, -1e7, 1e7, 1e7];
  /** How high above the ground the camera is now (metres as drawn). */
  heightAboveGround = 300;

  fovY = (46 * Math.PI) / 180;
  aspect = 1.6;
  bounds: Bounds3D;
  minDist = 14;
  maxDist = 4000;

  eye: Vec3 = [0, 200, 400];
  target: Vec3 = [0, 0, 0];
  view: Mat4 = new Float32Array(16);
  proj: Mat4 = new Float32Array(16);
  vp: Mat4 = new Float32Array(16);
  invVP: Mat4 = new Float32Array(16);

  private surfaceAt: (x: number, z: number) => number;
  private reliefScale = 1;
  private inv2Reff = 0;
  private visRangeM = 60_000;

  constructor(bounds: Bounds3D, surfaceAt: (x: number, z: number) => number, inv2Reff = 0) {
    this.bounds = bounds;
    this.surfaceAt = surfaceAt;
    this.inv2Reff = inv2Reff;
    const span = Math.max(bounds.halfW * 2, bounds.halfD * 2);
    this.minDist = Math.max(10, Math.min(20, span * 0.02));
    this.maxDist = Math.max(300, span * 2.1);
    this.reset(true);
  }

  setReliefScale(scale: number) {
    this.reliefScale = scale;
  }

  setVisibilityRange(visRangeM: number) {
    const next = Math.max(2000, visRangeM);
    if (Math.abs(next - this.visRangeM) > 100) {
      this.visRangeM = next;
      this.updateMatrices();
    } else {
      this.visRangeM = next;
    }
  }

  resize(w: number, h: number) {
    this.aspect = Math.max(0.2, w / Math.max(1, h));
    this.updateMatrices();
  }

  /** Frame the whole place (or a specific focus point + span). */
  reset(instant = false, focusX = 0, focusZ = 0, spanM?: number) {
    // (from a flight: landed first, so the camera glides to the frame from where it is)
    if (this.mode === 'fly') this.setMode('orbit');
    this.mode = 'orbit';
    const span = spanM ?? Math.max(this.bounds.halfW * 2, this.bounds.halfD * 2);
    this.goalTx = clamp(focusX, -this.bounds.halfW * 0.95, this.bounds.halfW * 0.95);
    this.goalTz = clamp(focusZ, -this.bounds.halfD * 0.95, this.bounds.halfD * 0.95);
    this.goalYaw = 0.25;
    this.goalPitch = 0.58;
    this.goalDist = clamp(span * 0.88, this.minDist, this.maxDist);
    if (instant) {
      this.tx = this.goalTx;
      this.tz = this.goalTz;
      this.ty = this.surfaceAt(this.tx, this.tz) * this.reliefScale;
      this.yaw = this.goalYaw;
      this.pitch = this.goalPitch;
      this.dist = this.goalDist;
      this.updateMatrices();
    }
  }

  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    const was = this.mode;
    if (mode === 'fly') {
      // Take off from where the camera is, looking the way it looks; from a walk, rising clear of the roofs.
      this.flyX = this.goalFlyX = this.eye[0];
      this.flyY = this.goalFlyY = this.eye[1];
      this.flyZ = this.goalFlyZ = this.eye[2];
      this.flyPitch = this.goalFlyPitch = was === 'walk' ? this.walkPitch : -this.pitch;
      if (was === 'walk') {
        this.goalFlyY = this.eye[1] + 60;
        this.goalFlyPitch = -0.3;
      }
      this.goalYaw = this.yaw;
      this.mode = mode;
      this.updateMatrices();
      return;
    }
    if (was === 'fly') {
      // Land: over the place where the flight was, as high as it was; from beyond the place, at its nearest point.
      const up = Math.max(2, this.heightAboveGround);
      this.tx = this.goalTx = clamp(this.flyX, -this.bounds.halfW, this.bounds.halfW);
      this.tz = this.goalTz = clamp(this.flyZ, -this.bounds.halfD, this.bounds.halfD);
      this.ty = this.surfaceAt(this.tx, this.tz) * this.reliefScale;
      this.goalYaw = this.yaw;
      this.pitch = this.goalPitch = clamp(-this.flyPitch, 0.2, 1.3);
      this.dist = this.goalDist = clamp(up / Math.sin(this.pitch), this.minDist, this.maxDist);
      if (Math.abs(this.flyX) > this.bounds.halfW || Math.abs(this.flyZ) > this.bounds.halfD) {
        // (the flight was beyond the place: the camera comes back to the frame of the whole of it)
        this.goalTx = 0;
        this.goalTz = 0;
        this.goalPitch = 0.58;
        this.goalDist = clamp(Math.max(this.bounds.halfW, this.bounds.halfD) * 2 * 0.88, this.minDist, this.maxDist);
      }
      this.mode = mode;
      if (mode === 'walk') {
        this.walkHeight = Math.min(up, 25);
        this.goalWalkHeight = 2.6;
        this.walkPitch = clamp(this.flyPitch, -0.78, 1.05);
        this.goalWalkPitch = 0.04;
      }
      this.updateMatrices();
      return;
    }
    this.mode = mode;
    if (mode === 'walk') {
      // Keep position at current orbit target and look straight ahead horizontally.
      this.goalWalkHeight = 2.6;
      this.walkHeight = Math.min(Math.max(2.6, this.dist * 0.25), 25);
      this.goalWalkPitch = 0.04;
      this.walkPitch = -Math.min(0.4, this.pitch * 0.4);
    } else {
      // Pull back smoothly from the walker's feet into an orbit view.
      this.goalPitch = 0.48;
      this.pitch = 0.14;
      this.goalDist = clamp(Math.max(120, Math.min(this.bounds.halfW, this.bounds.halfD) * 0.65), this.minDist, this.maxDist);
      this.dist = Math.max(this.minDist, 18);
    }
  }

  /** Align camera to face due North. */
  faceNorth() {
    // Shortest angular path to 0 mod 2PI.
    const twoPi = Math.PI * 2;
    const cur = ((this.goalYaw % twoPi) + twoPi) % twoPi;
    const delta = cur > Math.PI ? twoPi - cur : -cur;
    this.goalYaw += delta;
  }

  /** Orbit drag (or Street-View look drag in walk mode), pixel deltas. */
  dragRotate(dx: number, dy: number) {
    if (this.mode === 'fly') {
      this.goalYaw += dx * 0.0045;
      this.goalFlyPitch = clamp(this.goalFlyPitch + dy * 0.0038, -1.5, 1.2);
      return;
    }
    if (this.mode === 'walk') {
      this.goalYaw += dx * 0.0045;
      this.goalWalkPitch = clamp(this.goalWalkPitch + dy * 0.0038, -0.78, 1.05);
    } else {
      this.goalYaw -= dx * 0.0055;
      this.goalPitch = clamp(this.goalPitch + dy * 0.005, 0.055, 1.48);
    }
  }

  /** Ground-plane pan in orbit mode, pixel deltas. */
  dragPan(dx: number, dy: number, viewportH: number) {
    if (this.mode === 'walk' || this.mode === 'fly') {
      this.dragRotate(dx, dy);
      return;
    }
    const worldPerPx = (2 * this.dist * Math.tan(this.fovY / 2)) / Math.max(1, viewportH);
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    // Horizontal right = (cosY, -sinY); horizontal forward = (-sinY, -cosY)
    const moveX = (-dx * cosY - dy * sinY) * worldPerPx;
    const moveZ = (dx * sinY - dy * cosY) * worldPerPx;
    this.goalTx = clamp(this.goalTx + moveX, -this.bounds.halfW, this.bounds.halfW);
    this.goalTz = clamp(this.goalTz + moveZ, -this.bounds.halfD, this.bounds.halfD);
  }

  /** Zoom by a multiplicative factor (< 1 zooms in, > 1 zooms out). */
  zoom(factor: number) {
    if (this.mode === 'fly') {
      // (the wheel carries the camera along its look: in, towards what it looks at; out, back from it)
      const step = (1 - factor) * Math.max(30, this.heightAboveGround) * 1.6;
      const cp = Math.cos(this.flyPitch);
      this.flyTo(this.goalFlyX - Math.sin(this.yaw) * cp * step, this.goalFlyY + Math.sin(this.flyPitch) * step, this.goalFlyZ - Math.cos(this.yaw) * cp * step);
      return;
    }
    if (this.mode === 'walk') {
      this.goalWalkHeight = clamp(this.goalWalkHeight * factor, 1.8, 70);
      return;
    }
    this.goalDist = clamp(this.goalDist * factor, this.minDist, this.maxDist);
  }

  /** Smoothly move focus to a 3D terrain point (e.g. on double-click). */
  focusOn(x: number, z: number, closeFactor = 0.55) {
    if (this.mode === 'fly') {
      // (a flight goes two thirds of the way to the point, keeping its height above the ground there)
      const gx = this.goalFlyX + (x - this.goalFlyX) * 0.66;
      const gz = this.goalFlyZ + (z - this.goalFlyZ) * 0.66;
      this.flyTo(gx, this.surfaceAt(gx, gz) * this.reliefScale + this.heightAboveGround * 0.66, gz);
      return;
    }
    this.goalTx = clamp(x, -this.bounds.halfW, this.bounds.halfW);
    this.goalTz = clamp(z, -this.bounds.halfD, this.bounds.halfD);
    if (this.mode === 'orbit') {
      this.goalDist = clamp(Math.min(this.goalDist * closeFactor, 260), this.minDist * 1.4, this.maxDist);
      this.goalPitch = clamp(this.goalPitch, 0.25, 0.85);
    }
  }

  /** How fast a flight goes, metres a second: about its own height above the ground each second, so the ground passes at one pace near and far. */
  flightSpeed(fast: boolean): number {
    return clamp(this.heightAboveGround * 0.9, 18, 60_000) * (fast ? 4 : 1);
  }

  /** A flight is sent to a point: kept within its bounds, above the ground and below the top of the air. */
  private flyTo(x: number, y: number, z: number) {
    const r = this.flightRect;
    this.goalFlyX = clamp(x, r[0], r[2]);
    this.goalFlyZ = clamp(z, r[1], r[3]);
    const ground = this.surfaceAt(this.goalFlyX, this.goalFlyZ) * this.reliefScale;
    this.goalFlyY = clamp(y, ground + 2.2, ground + 120_000);
  }

  /** A flight's movement: `forward` along the look (so looking down, it descends), `strafe` to the right, `rise` straight up. */
  moveFlight(forward: number, strafe: number, rise: number, dt: number, fast: boolean) {
    if (!forward && !strafe && !rise) return;
    const step = this.flightSpeed(fast) * dt;
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const cp = Math.cos(this.flyPitch);
    const sp = Math.sin(this.flyPitch);
    this.flyTo(
      this.goalFlyX + (-sinY * cp * forward + cosY * strafe) * step,
      this.goalFlyY + (sp * forward + rise) * step,
      this.goalFlyZ + (-cosY * cp * forward - sinY * strafe) * step,
    );
  }

  /** WASD / Arrow movement in camera heading; `forward` (+1 forward, -1 back), `strafe` (+1 right, -1 left). */
  moveHorizontal(forward: number, strafe: number, dt: number, fast: boolean) {
    if (!forward && !strafe) return;
    const len = Math.hypot(forward, strafe) || 1;
    const f = forward / len;
    const s = strafe / len;
    const baseSpeed = this.mode === 'walk' ? (fast ? 34 : 11) : Math.max(24, this.dist * (fast ? 1.5 : 0.65));
    const step = baseSpeed * dt;
    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    const dx = (-sinY * f + cosY * s) * step;
    const dz = (-cosY * f - sinY * s) * step;
    this.goalTx = clamp(this.goalTx + dx, -this.bounds.halfW, this.bounds.halfW);
    this.goalTz = clamp(this.goalTz + dz, -this.bounds.halfD, this.bounds.halfD);
  }

  /** Advance smooth damping by `dt` seconds. Returns true if camera moved noticeably. */
  tick(dt: number): boolean {
    const k = 1 - Math.exp(-Math.min(0.1, dt) * 11);
    if (this.mode === 'fly') {
      const was = [this.flyX, this.flyY, this.flyZ, this.yaw, this.flyPitch];
      this.flyX += (this.goalFlyX - this.flyX) * k;
      this.flyY += (this.goalFlyY - this.flyY) * k;
      this.flyZ += (this.goalFlyZ - this.flyZ) * k;
      this.yaw += (this.goalYaw - this.yaw) * k;
      this.flyPitch += (this.goalFlyPitch - this.flyPitch) * k;
      this.updateMatrices();
      return (
        Math.abs(this.flyX - was[0]) > 1e-3 ||
        Math.abs(this.flyY - was[1]) > 1e-3 ||
        Math.abs(this.flyZ - was[2]) > 1e-3 ||
        Math.abs(this.yaw - was[3]) > 1e-5 ||
        Math.abs(this.flyPitch - was[4]) > 1e-5
      );
    }
    const prev = [this.tx, this.ty, this.tz, this.yaw, this.pitch, this.dist, this.walkHeight, this.walkPitch];

    this.goalTx = clamp(this.goalTx, -this.bounds.halfW, this.bounds.halfW);
    this.goalTz = clamp(this.goalTz, -this.bounds.halfD, this.bounds.halfD);
    this.tx = clamp(this.tx + (this.goalTx - this.tx) * k, -this.bounds.halfW, this.bounds.halfW);
    this.tz = clamp(this.tz + (this.goalTz - this.tz) * k, -this.bounds.halfD, this.bounds.halfD);
    const groundY = this.surfaceAt(this.tx, this.tz) * this.reliefScale;
    this.ty += (groundY - this.ty) * Math.min(1, k * 1.15);
    this.yaw += (this.goalYaw - this.yaw) * k;
    this.pitch += (this.goalPitch - this.pitch) * k;
    this.dist += (this.goalDist - this.dist) * k;
    this.walkHeight += (this.goalWalkHeight - this.walkHeight) * k;
    this.walkPitch += (this.goalWalkPitch - this.walkPitch) * k;

    this.updateMatrices();
    return (
      Math.abs(this.tx - prev[0]) > 1e-4 ||
      Math.abs(this.ty - prev[1]) > 1e-4 ||
      Math.abs(this.tz - prev[2]) > 1e-4 ||
      Math.abs(this.yaw - prev[3]) > 1e-5 ||
      Math.abs(this.pitch - prev[4]) > 1e-5 ||
      Math.abs(this.dist - prev[5]) > 1e-3 ||
      Math.abs(this.walkHeight - prev[6]) > 1e-4 ||
      Math.abs(this.walkPitch - prev[7]) > 1e-5
    );
  }

  updateMatrices() {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    if (this.mode === 'fly') {
      // (never under the ground, whatever lies between where it was and where it is going)
      const ground = this.surfaceAt(this.flyX, this.flyZ) * this.reliefScale;
      if (this.flyY < ground + 2.2) this.flyY = ground + 2.2;
      this.heightAboveGround = this.flyY - ground;
      const cp = Math.cos(this.flyPitch);
      const sp = Math.sin(this.flyPitch);
      this.eye = [this.flyX, this.flyY, this.flyZ];
      this.target = [this.flyX - sinY * cp * 30, this.flyY + sp * 30, this.flyZ - cosY * cp * 30];
    } else if (this.mode === 'walk') {
      const ground = this.surfaceAt(this.tx, this.tz) * this.reliefScale;
      const eyeY = ground + this.walkHeight;
      this.eye = [this.tx, eyeY, this.tz];
      const cp = Math.cos(this.walkPitch);
      const sp = Math.sin(this.walkPitch);
      this.target = [this.tx - sinY * cp * 30, eyeY + sp * 30, this.tz - cosY * cp * 30];
    } else {
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      const ex = this.tx + sinY * cp * this.dist;
      const ez = this.tz + cosY * cp * this.dist;
      let ey = this.ty + sp * this.dist;
      // Never clip under the terrain or water surface (inside or on surrounding world slopes).
      const eyeGround = this.surfaceAt(ex, ez) * this.reliefScale;
      if (ey < eyeGround + 2.2) ey = eyeGround + 2.2;
      this.eye = [ex, ey, ez];
      this.target = [this.tx, this.ty, this.tz];
    }
    if (this.mode !== 'fly') this.heightAboveGround = Math.max(2, this.eye[1] - this.surfaceAt(this.eye[0], this.eye[2]) * this.reliefScale);

    const span = Math.max(this.bounds.halfW * 2, this.bounds.halfD * 2);
    // (a flight: what is nearer than a little of the camera's height is not drawn, which keeps far ground from flickering through near)
    const near = this.mode === 'fly' ? clamp(this.heightAboveGround * 0.04, 0.6, 400) : this.mode === 'walk' ? 0.6 : Math.max(1.2, Math.min(18, this.dist * 0.015));
    const far = Math.max(12_000, this.visRangeM * 1.25 + this.dist * 2.5, span * 4.5);
    mat4LookAt(this.eye, this.target, [0, 1, 0], this.view);
    mat4Perspective(this.fovY, this.aspect, near, far, this.proj);
    mat4Multiply(this.proj, this.view, this.vp);
    mat4Invert(this.vp, this.invVP);
  }

  /** Cast a ray from canvas CSS coordinates `(sx, sy)` onto the curved terrain heightfield up to the visual horizon. */
  raycastTerrain(sx: number, sy: number, viewW: number, viewH: number): Vec3 | null {
    const ndcX = (sx / Math.max(1, viewW)) * 2 - 1;
    const ndcY = 1 - (sy / Math.max(1, viewH)) * 2;
    const p0 = unproject(this.invVP, ndcX, ndcY, -1);
    const p1 = unproject(this.invVP, ndcX, ndcY, 1);
    let dx = p1[0] - p0[0];
    let dy = p1[1] - p0[1];
    let dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return null;
    dx /= len;
    dy /= len;
    dz /= len;

    const ex = this.eye[0];
    const ez = this.eye[2];
    const curvedSurface = (x: number, z: number): number => {
      const rx = x - ex;
      const rz = z - ez;
      return this.surfaceAt(x, z) * this.reliefScale - (rx * rx + rz * rz) * this.inv2Reff;
    };

    const maxT = Math.min(this.mode === 'fly' ? 600_000 : 250_000, Math.max(this.visRangeM * 1.02, Math.max(this.bounds.halfW, this.bounds.halfD) * 4 + this.dist * 2));
    const steps = 160;
    let prevT = 0;

    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      // Cubic-quadratic spacing: fine precision close up inside the place, smooth reach to the horizon.
      const t = maxT * (0.25 * f * f + 0.75 * f * f * f);
      const x = p0[0] + dx * t;
      const y = p0[1] + dy * t;
      const z = p0[2] + dz * t;
      const h = curvedSurface(x, z);
      const diff = y - h;
      if (diff <= 0) {
        // Refine intersection with binary search.
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) * 0.5;
          const mx = p0[0] + dx * mid;
          const my = p0[1] + dy * mid;
          const mz = p0[2] + dz * mid;
          if (my <= curvedSurface(mx, mz)) hi = mid;
          else lo = mid;
        }
        const hit = (lo + hi) * 0.5;
        const hx = p0[0] + dx * hit;
        const hz = p0[2] + dz * hit;
        if (Math.hypot(hx - ex, hz - ez) > this.visRangeM * 1.02) return null;
        return [hx, this.surfaceAt(hx, hz) * this.reliefScale, hz];
      }
      prevT = t;
    }
    return null;
  }
}
