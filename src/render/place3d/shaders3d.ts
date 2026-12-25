import { LAMP_BEAT_GLSL } from './lampGlow';

/*
 * WebGL2 GLSL 300 es shaders for the 3D place view:
 * sky dome, shadow depth passes, inner terrain + cliff strata,
 * surrounding world terrain to the planetary/human horizon,
 * draped plots & roads, procedural architectural facades/roofs,
 * instanced wind-swaying vegetation, and animated Fresnel water.
 *
 * All authored colors (style ramps, roofs, walls, sky, water) enter in sRGB
 * and are converted to linear space via toLinear() before lighting & ACES tone mapping,
 * then gamma-encoded once at output for crisp, rich cartographic tones.
 *
 * Planetary curvature drop (-d^2 / (2 * R_eff)) is applied relative to camera XZ
 * in every main-pass vertex shader, and Koschmieder optical extinction dissolves
 * distant peaks seamlessly into the sky horizon at the human atmospheric visual limit.
 */

const COMMON_GLSL = /* glsl */ `
vec3 toLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

// The light of the sky on a face that looks along N: of the whole sky, pale at the horizon and blue only
// overhead, and not of its zenith alone, which made every shadow and every shaded wall blue.
vec3 skyLight(vec3 N, vec3 groundBounce, vec3 skyTop, vec3 skyHorizon, float ambient) {
  vec3 sky = mix(toLinear(skyHorizon), toLinear(skyTop), 0.3);
  sky = mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), sky, 0.55) * 0.62;
  return mix(toLinear(groundBounce), sky, 0.5 + 0.5 * N.y) * ambient;
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm3(vec2 p) {
  return 0.54 * vnoise(p) + 0.30 * vnoise(p * 2.13 + 11.7) + 0.16 * vnoise(p * 4.37 + 31.3);
}

// the time the clouds go by, seconds
uniform float uCloudTime;

// The sun's share that reaches a point of the land under the clouds that drift over it: all of it in the open, less
// under a cloud. Clouds a kilometre or two across, going with the wind as fast as a wind goes; the same for the ground,
// for what is laid and built on it and for what grows on it, so that a cloud's shade passes over them as one.
float cloudShade(vec2 p) {
  vec2 q = p * 0.00062 + vec2(uCloudTime * 0.0055, uCloudTime * 0.0024);
  float c = 0.66 * fbm3(q) + 0.34 * vnoise(q * 2.9 + 17.0);
  return 1.0 - 0.55 * smoothstep(0.5, 0.62, c);
}

vec3 acesTone(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 finishColor(
  vec3 linearCol,
  vec3 worldPos,
  vec3 eyePos,
  vec3 fogColSrgb,
  vec3 skyHorizonSrgb,
  float visRange,
  float exposure
) {
  float dist = length(worldPos - eyePos);
  float f = dist / max(visRange, 500.0);
  // Koschmieder atmospheric extinction + clean horizon dissolve at the human visual limit (f = 1.0)
  float extinct = 1.0 - exp(-2.4 * f - 2.6 * f * f);
  float horizonFade = smoothstep(0.80, 1.0, f);
  float fog = clamp(max(extinct, horizonFade), 0.0, 1.0);
  vec3 fogL = mix(toLinear(fogColSrgb), toLinear(skyHorizonSrgb), smoothstep(0.22, 0.85, fog));
  vec3 outCol = mix(linearCol, fogL, fog);
  outCol = acesTone(outCol * exposure);
  return pow(outCol, vec3(1.0 / 2.2));
}

// The ground's grain: what bare land looks like by the point alone, the same over the place's own ground and over
// the land beyond it, so that the two are one ground and neither is a flat colour beside a tilled field. From afar
// the land's wide patches; nearer the patches of a meadow, drier and greener; close by the tufts of its grass.
// Gives the colour, and in grain what the rock after it is drawn by (the near patches, the far ones, how near).
vec3 groundGrain(vec3 srgb, vec2 p, float dist, float snow, out vec3 grain) {
  float nearFade = 1.0 - smoothstep(140.0, 950.0, dist);
  float midFade = 1.0 - smoothstep(1200.0, 14000.0, dist);
  float macroNear = fbm3(p * 0.022);
  float micro = vnoise(p * 0.35);
  float macroFar = fbm3(p * 0.00075);
  float nearGrain = mix(1.0, 0.88 + 0.24 * macroNear + 0.09 * (micro - 0.5), (0.55 + 0.45 * nearFade) * midFade);
  float farGrain = mix(1.0, 0.90 + 0.20 * macroFar, 1.0 - nearFade * 0.7);
  srgb *= nearGrain * farGrain;

  float bare = 1.0 - snow;
  // (patches some ten metres wide: here the grass is drier and paler, there thicker and darker)
  float meadowFade = (1.0 - smoothstep(300.0, 1600.0, dist)) * bare;
  float meadow = fbm3(p * 0.11 + 31.7) - 0.5;
  srgb = mix(srgb, srgb * mix(vec3(0.90, 0.97, 0.84), vec3(1.10, 1.05, 0.90), meadow + 0.5), meadowFade * 0.75);
  // (tufts a metre or so wide, and the blades among them, each told only as near as a pixel can tell it)
  float tuftFade = (1.0 - smoothstep(70.0, 380.0, dist)) * bare;
  float bladeFade = (1.0 - smoothstep(18.0, 110.0, dist)) * bare;
  float tuft = vnoise(p * 1.3 + 7.1) - 0.5;
  float blade = vnoise(p * 4.7 + 3.3) - 0.5;
  srgb *= 1.0 + tuft * 0.22 * tuftFade + blade * 0.16 * bladeFade;

  grain = vec3(macroNear, macroFar, midFade);
  return srgb;
}

// Rock where the ground is steep (unless thick snow lies on it), in bands along its height. Gives the colour in linear light.
vec3 groundRock(vec3 srgb, vec3 N, float rawY, vec2 p, float snow, vec3 grain) {
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float rockMask = smoothstep(0.14, 0.34, slope) * (1.0 - snow * 0.65);
  float strataNear = sin(rawY * 0.45 + fbm3(p * 0.04) * 3.0) * 0.5 + 0.5;
  float strataFar = sin(rawY * 0.045 + grain.y * 4.5) * 0.5 + 0.5;
  float strata = mix(strataFar, strataNear, grain.z);
  vec3 rockSrgb = mix(vec3(0.37, 0.35, 0.32), vec3(0.53, 0.49, 0.44), strata) * (0.88 + 0.24 * mix(grain.y, grain.x, grain.z));
  return toLinear(mix(srgb, rockSrgb, rockMask * 0.88));
}
`;

/*
 * What of a ground or of its water is left out. A flight's ground (flightGround.ts) lies in sheets,
 * one within another, about a place that has ground of its own: each sheet is cut where the finer
 * sheet lies, all of them where the place and the ground drawn about it lie, and on a flat map
 * where the world ends. Left as they begin, at nothing, the three cut nothing.
 */
const CUT_GLSL = /* glsl */ `
// a square left out: its west, north, east and south (none: nothing)
uniform vec4 uCutRect;
// the place and the ground about it, left out: half its width, half its depth, how far out its ground goes, how round that line is
uniform vec4 uCutPlace;
// the world's own rectangle, beyond which nothing is: west, north, east, south (none: nothing)
uniform vec4 uKeepRect;

bool cutAway(vec2 p) {
  if (uCutRect.z > uCutRect.x && p.x > uCutRect.x && p.x < uCutRect.z && p.y > uCutRect.y && p.y < uCutRect.w) return true;
  if (uKeepRect.z > uKeepRect.x && (p.x < uKeepRect.x || p.x > uKeepRect.z || p.y < uKeepRect.y || p.y > uKeepRect.w)) return true;
  if (uCutPlace.x > 0.0) {
    vec2 a = max(abs(p), vec2(1e-3));
    float r = length(p);
    // (how far the place's edge is from its middle that way; the ground about it ends a set way beyond, on a line between the rectangle's and a circle's)
    float edge = r * min(uCutPlace.x / a.x, uCutPlace.y / a.y);
    if (r < edge + uCutPlace.z + uCutPlace.w * (length(uCutPlace.xy) - edge)) return true;
  }
  return false;
}
`;

const SHADOW_SAMPLE_GLSL = /* glsl */ `
uniform highp sampler2DShadow uShadowMap;
uniform float uShadowTexel;
// how much of the shadows is cast: none when the shadow map is too coarse to tell a house's
uniform float uShadowStrength;

float sampleShadow(vec4 lightSpacePos, vec3 N, vec3 sunDir) {
  vec3 proj = lightSpacePos.xyz / lightSpacePos.w;
  proj = proj * 0.5 + 0.5;
  if (uShadowStrength <= 0.0 || proj.x <= 0.01 || proj.x >= 0.99 || proj.y <= 0.01 || proj.y >= 0.99 || proj.z >= 1.0) {
    return 1.0;
  }
  float edge = min(min(proj.x, 1.0 - proj.x), min(proj.y, 1.0 - proj.y));
  float fade = smoothstep(0.01, 0.09, edge);
  float ndl = max(dot(N, sunDir), 0.0);
  float bias = max(0.0005, 0.0022 * (1.0 - ndl));
  float z = proj.z - bias;
  float sum = 0.0;
  sum += texture(uShadowMap, vec3(proj.xy, z)) * 0.28;
  sum += texture(uShadowMap, vec3(proj.xy + vec2( uShadowTexel,  uShadowTexel), z)) * 0.18;
  sum += texture(uShadowMap, vec3(proj.xy + vec2(-uShadowTexel,  uShadowTexel), z)) * 0.18;
  sum += texture(uShadowMap, vec3(proj.xy + vec2( uShadowTexel, -uShadowTexel), z)) * 0.18;
  sum += texture(uShadowMap, vec3(proj.xy + vec2(-uShadowTexel, -uShadowTexel), z)) * 0.18;
  return mix(1.0, sum, fade * uShadowStrength);
}
`;

// ------------------------------------------------------------ Sky Dome

export const SKY_VS = /* glsl */ `#version 300 es
out vec2 vNdc;
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  vNdc = pos[gl_VertexID];
  gl_Position = vec4(vNdc, 0.9999, 1.0);
}
`;

export const SKY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 fragColor;

uniform mat4 uInvVP;
uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundBounce;
uniform float uHorizonDip;
uniform float uExposure;

${COMMON_GLSL}

void main() {
  vec4 farP = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(farP.xyz / farP.w - uEyePos);

  vec3 skyTopL = toLinear(uSkyTop);
  vec3 skyHorL = toLinear(uSkyHorizon);
  vec3 sunColL = toLinear(uSunColor);
  vec3 gndL = toLinear(uGroundBounce);

  float h = dir.y + uHorizonDip;
  vec3 col;
  if (h >= 0.0) {
    float t = pow(clamp(h, 0.0, 1.0), 0.42);
    col = mix(skyHorL, skyTopL, t);
    // Soft high-altitude clouds
    if (h > 0.025) {
      vec2 skyUV = dir.xz / (h + 0.2) * 1.45 + vec2(uCloudTime * 0.004, uCloudTime * 0.0017);
      float cloud = smoothstep(0.5, 0.8, fbm3(skyUV + vec2(2.3, 1.7)));
      float cloudFade = smoothstep(0.025, 0.2, h) * (1.0 - smoothstep(0.55, 0.92, h));
      vec3 cloudCol = mix(skyHorL * 1.18, sunColL * 1.25, 0.35);
      col = mix(col, cloudCol, cloud * cloudFade * 0.34);
    }
    // Atmospheric sun scatter + sun disc
    float sDot = max(dot(dir, uSunDir), 0.0);
    col += sunColL * pow(sDot, 7.0) * 0.34;
    col += sunColL * pow(sDot, 80.0) * 0.78;
    col += sunColL * smoothstep(0.9985, 0.9996, sDot) * 2.8;
  } else {
    float down = smoothstep(0.0, 0.45, -h);
    col = mix(skyHorL, gndL * 0.32 + vec3(0.015, 0.018, 0.024), down);
  }
  col = acesTone(col * uExposure);
  fragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}
`;

// ------------------------------------------------------------ Shadow Depth Passes

export const SHADOW_TERRAIN_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uLightVP;
uniform float uReliefScale;
void main() {
  gl_Position = uLightVP * vec4(aPos.x, aPos.y * uReliefScale, aPos.z, 1.0);
}
`;

export const SHADOW_STRUCT_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aLocalY;
uniform mat4 uLightVP;
uniform float uReliefScale;
void main() {
  gl_Position = uLightVP * vec4(aPos.x, aPos.y * uReliefScale + aLocalY, aPos.z, 1.0);
}
`;

export const SHADOW_PROP_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 3) in float aSway;
layout(location = 4) in vec3 iPos;
layout(location = 5) in vec3 iMeta; // scale, rotY, tint
uniform mat4 uLightVP;
uniform float uReliefScale;
uniform float uTime;
void main() {
  float sc = iMeta.x;
  float rot = iMeta.y;
  float c = cos(rot);
  float s = sin(rot);
  vec3 lp = vec3(aPos.x * c - aPos.z * s, aPos.y, aPos.x * s + aPos.z * c) * sc;
  float wind = sin(uTime * 1.35 + iPos.x * 0.08 + iPos.z * 0.07) * 0.14 * aSway * sc;
  vec3 wp = vec3(iPos.x + lp.x + wind, iPos.y * uReliefScale + lp.y, iPos.z + lp.z + wind * 0.5);
  gl_Position = uLightVP * vec4(wp, 1.0);
}
`;

export const SHADOW_FS = /* glsl */ `#version 300 es
precision highp float;
void main() {}
`;

// ------------------------------------------------------------ Inner Terrain Surface

export const TERRAIN_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;

uniform mat4 uVP;
uniform mat4 uLightVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;

out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out float vRawY;
out vec4 vLightPos;

void main() {
  vec3 wp = vec3(aPos.x, aPos.y * uReliefScale, aPos.z);
  vRawY = wp.y;
  vLightPos = uLightVP * vec4(wp, 1.0);
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vNormal = normalize(vec3(aNormal.x * uReliefScale, aNormal.y, aNormal.z * uReliefScale));
  vUV = aUV;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const TERRAIN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUV;
in float vRawY;
in vec4 vLightPos;
out vec4 fragColor;

uniform sampler2D uAlbedo;
uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundBounce;
uniform vec3 uFogColor;
uniform float uVisRange;
uniform float uAmbient;
uniform float uExposure;

${COMMON_GLSL}
${SHADOW_SAMPLE_GLSL}

void main() {
  vec3 N = normalize(vNormal);
  vec4 samp = texture(uAlbedo, vUV);
  vec3 baseSrgb = samp.rgb;
  float snow = samp.a;

  // (the ground's grain and its rock: the same as over the land beyond the place, see groundGrain)
  float dist = length(vWorld - uEyePos);
  vec3 grain;
  baseSrgb = groundGrain(baseSrgb, vWorld.xz, dist, snow, grain);
  vec3 base = groundRock(baseSrgb, N, vRawY, vWorld.xz, snow, grain);

  float ndl = max(dot(N, uSunDir), 0.0);
  float shadow = ndl > 0.01 ? sampleShadow(vLightPos, N, uSunDir) : 0.0;
  vec3 skyL = skyLight(N, uGroundBounce, uSkyTop, uSkyHorizon, uAmbient);
  vec3 sunL = toLinear(uSunColor) * cloudShade(vWorld.xz);
  float backLight = max(dot(N, normalize(vec3(-uSunDir.x, 0.4, -uSunDir.z))), 0.0) * 0.14;
  vec3 lit = base * (skyL + sunL * (ndl * shadow * 1.15 + backLight * 0.35));

  fragColor = vec4(finishColor(lit, vWorld, uEyePos, uFogColor, uSkyHorizon, uVisRange, uExposure), 1.0);
}
`;

// ------------------------------------------------------------ Surrounding World Terrain (to Horizon)

export const SURROUND_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aMeta; // snow, forest

uniform mat4 uVP;
uniform mat4 uLightVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec2 vMeta;
out float vRawY;
out vec4 vLightPos;

void main() {
  vec3 wp = vec3(aPos.x, aPos.y * uReliefScale, aPos.z);
  vRawY = wp.y;
  vLightPos = uLightVP * vec4(wp, 1.0);
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vNormal = normalize(vec3(aNormal.x * uReliefScale, aNormal.y, aNormal.z * uReliefScale));
  vColor = aColor;
  vMeta = aMeta;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const SURROUND_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vMeta;
in float vRawY;
in vec4 vLightPos;
out vec4 fragColor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundBounce;
uniform vec3 uFogColor;
uniform float uVisRange;
uniform float uAmbient;
uniform float uExposure;

${COMMON_GLSL}
${SHADOW_SAMPLE_GLSL}
${CUT_GLSL}

void main() {
  if (cutAway(vWorld.xz)) discard;
  vec3 N = normalize(vNormal);
  vec3 baseSrgb = vColor;
  float snow = vMeta.x;
  float forest = vMeta.y;

  // (the ground's grain and its rock: the same as over the place's own ground, see groundGrain)
  float dist = length(vWorld - uEyePos);
  vec3 grain;
  baseSrgb = groundGrain(baseSrgb, vWorld.xz, dist, snow, grain);

  // Distant forest canopy mottling so outer wooded hills blend naturally with the 3D tree collar.
  float canopyFade = smoothstep(250.0, 1600.0, dist) * (1.0 - smoothstep(35000.0, 110000.0, dist));
  float canopy = fbm3(vWorld.xz * 0.014);
  vec3 forestShade = mix(vec3(0.16, 0.28, 0.14), vec3(0.28, 0.40, 0.20), canopy);
  baseSrgb = mix(baseSrgb, baseSrgb * 0.55 + forestShade * 0.45, forest * canopyFade * 0.52);

  vec3 base = groundRock(baseSrgb, N, vRawY, vWorld.xz, snow, grain);

  float ndl = max(dot(N, uSunDir), 0.0);
  float shadow = ndl > 0.01 ? sampleShadow(vLightPos, N, uSunDir) : 0.0;
  vec3 skyL = skyLight(N, uGroundBounce, uSkyTop, uSkyHorizon, uAmbient);
  vec3 sunL = toLinear(uSunColor) * cloudShade(vWorld.xz);
  float backLight = max(dot(N, normalize(vec3(-uSunDir.x, 0.4, -uSunDir.z))), 0.0) * 0.14;
  vec3 lit = base * (skyL + sunL * (ndl * shadow * 1.15 + backLight * 0.35));

  fragColor = vec4(finishColor(lit, vWorld, uEyePos, uFogColor, uSkyHorizon, uVisRange, uExposure), 1.0);
}
`;

// ------------------------------------------------------------ Draped Plots & Roads

export const DRAPED_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aLiftY;
layout(location = 2) in vec3 aNormal;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec2 aUV;
layout(location = 5) in vec2 aMeta; // kind, seed

uniform mat4 uVP;
uniform mat4 uLightVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;
// how much what is laid on the ground is raised for each metre it is from the eye: none in the place; a little beyond it,
// where the ground far off is drawn coarsely and would else come through a road or a field
uniform float uFarLift;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUV;
out vec2 vMeta;
out vec4 vLightPos;

void main() {
  vec3 wp = vec3(aPos.x, aPos.y * uReliefScale + aLiftY, aPos.z);
  vLightPos = uLightVP * vec4(wp, 1.0);
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y += uFarLift * length(dCam);
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vNormal = normalize(vec3(aNormal.x * uReliefScale, aNormal.y, aNormal.z * uReliefScale));
  vColor = aColor;
  vUV = aUV;
  vMeta = aMeta;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const DRAPED_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
in vec2 vMeta;
in vec4 vLightPos;
out vec4 fragColor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundBounce;
uniform vec3 uFogColor;
uniform float uVisRange;
uniform float uAmbient;
uniform float uExposure;

${COMMON_GLSL}
${SHADOW_SAMPLE_GLSL}
${CUT_GLSL}

void main() {
  if (cutAway(vWorld.xz)) discard;
  vec3 N = normalize(vNormal);
  vec3 col = vColor;
  float kind = vMeta.x;
  float seed = vMeta.y;
  vec2 p = vUV;
  float mpp = max(length(dFdx(p)), length(dFdy(p)));
  float fine = clamp(1.0 - mpp * 0.8, 0.0, 1.0);
  float stand = fbm3(p * 0.06 + seed * 37.0);

  if (kind < 4.5) {
    float ad = abs(p.y);
    float grain = vnoise(p * 1.4 + seed * 19.0);
    if (kind < 0.5) {
      col *= (0.88 + 0.2 * grain) * (0.94 + 0.12 * stand);
      float rut = exp(-pow((ad - 0.85) * 2.2, 2.0));
      col *= 1.0 - 0.16 * rut * fine;
    } else if (kind < 1.5) {
      col *= 0.9 + 0.2 * vnoise(p * 2.6);
    } else if (kind < 2.5) {
      vec2 cell = floor(p / 0.55 + vec2(0.5 * mod(floor(p.y / 0.55), 2.0), 0.0));
      float stone = 0.88 + 0.22 * hash21(cell + seed);
      col *= mix(1.0, stone, fine * 0.85);
    } else {
      col *= 0.94 + 0.1 * grain;
      float dash = step(0.45, fract(p.x / 5.5)) * (1.0 - smoothstep(0.08, 0.18, ad));
      col = mix(col, vec3(0.88, 0.85, 0.74), dash * 0.75 * fine);
    }
  } else if (kind >= 9.5 && kind < 15.5) {
    float crop = kind - 10.0;
    float rowWave = sin(p.y * 6.28318 / 1.9) * clamp(1.0 - mpp * 1.2, 0.0, 1.0);
    if (crop < 0.5) {
      col *= (0.92 + 0.16 * stand) * (0.97 + 0.05 * rowWave);
    } else if (crop < 1.5) {
      col *= (0.9 + 0.14 * stand) * (0.92 + 0.11 * sin(p.y * 6.28318 / 2.2) * fine);
    } else if (crop < 2.5) {
      col = mix(vec3(0.46, 0.37, 0.27), col, clamp(0.45 + (stand - 0.5) * 1.4, 0.0, 1.0));
    } else if (crop < 3.5) {
      col = mix(vec3(0.41, 0.32, 0.24), col * (0.92 + 0.16 * stand), 0.55 + 0.35 * rowWave);
    } else if (crop < 4.5) {
      col *= (0.92 + 0.14 * stand) * (0.96 + 0.06 * rowWave);
    } else {
      col *= (0.95 + 0.1 * stand) * (0.97 + 0.04 * sin(p.y * 6.28318 / 3.0) * fine);
    }
  } else if (kind < 16.5) {
    float bed = fract(p.y / 2.5);
    float isPath = 1.0 - smoothstep(0.12, 0.22, min(bed, 1.0 - bed));
    vec3 green = mix(vec3(0.32, 0.46, 0.22), vec3(0.44, 0.53, 0.26), hash21(vec2(floor(p.y / 2.5), seed * 17.0)));
    col = mix(green * (0.9 + 0.16 * vnoise(p * 1.5)), vec3(0.46, 0.37, 0.27), isPath * 0.85);
  } else if (kind > 19.5) {
    vec2 cb = floor(p / 0.5 + vec2(0.5 * mod(floor(p.y / 0.5), 2.0), 0.0));
    col *= mix(0.95 + 0.1 * stand, 0.88 + 0.22 * hash21(cb + seed), fine * 0.8);
  } else {
    col *= 0.9 + 0.2 * stand;
  }

  vec3 base = toLinear(col);
  float ndl = max(dot(N, uSunDir), 0.0);
  float shadow = ndl > 0.01 ? sampleShadow(vLightPos, N, uSunDir) : 0.0;
  vec3 hemi = skyLight(N, uGroundBounce, uSkyTop, uSkyHorizon, uAmbient);
  vec3 lit = base * (hemi + toLinear(uSunColor) * cloudShade(vWorld.xz) * ndl * shadow * 1.12);

  fragColor = vec4(finishColor(lit, vWorld, uEyePos, uFogColor, uSkyHorizon, uVisRange, uExposure), 1.0);
}
`;

// ------------------------------------------------------------ 3D Buildings, Bridges, Fences, Jetties

export const STRUCT_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aLocalY;
layout(location = 2) in vec3 aNormal;
layout(location = 3) in vec3 aColor;
layout(location = 4) in vec2 aUV;
layout(location = 5) in vec2 aMat; // materialKind, seed

uniform mat4 uVP;
uniform mat4 uLightVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUV;
out vec2 vMat;
out float vLocalY;
out vec4 vLightPos;

void main() {
  vec3 wp = vec3(aPos.x, aPos.y * uReliefScale + aLocalY, aPos.z);
  vLightPos = uLightVP * vec4(wp, 1.0);
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vNormal = normalize(aNormal);
  vColor = aColor;
  vUV = aUV;
  vMat = aMat;
  vLocalY = aLocalY;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const STRUCT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
in vec2 vMat;
in float vLocalY;
in vec4 vLightPos;
out vec4 fragColor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundBounce;
uniform vec3 uFogColor;
uniform float uVisRange;
uniform float uAmbient;
uniform float uExposure;
uniform float uWindowGlow;
// the fronts of walls (facadeAtlas.ts): a sheet to a layer, what is drawn over a wall, its colour times its cover
uniform highp sampler2DArray uFronts;
// how many metres of a wall one whole sheet is across
uniform float uFrontSpan;

${COMMON_GLSL}
${SHADOW_SAMPLE_GLSL}
${LAMP_BEAT_GLSL}

// A roof's covering laid in courses: each rowH up the slope, its pieces colW wide, a course half a piece aside of
// the one under it. A piece has a tone of its own, a joint to either side, and the shadow of the course over it along
// its top. Told only as near as a pixel can tell a course: from afar the roof is of its mean shade.
float roofCourses(vec2 p, float rowH, float colW, float tone, float seed, float mpp) {
  float r = p.y / rowH;
  float row = floor(r);
  float fy = fract(r);
  float c = p.x / colW + 0.5 * mod(row, 2.0) + 0.37 * hash21(vec2(row, seed * 91.0));
  float fx = fract(c);
  float piece = hash21(vec2(floor(c), row) + seed * 17.0);
  float joint = smoothstep(0.0, 0.09, min(fx, 1.0 - fx));
  float lap = mix(1.05, 0.74, smoothstep(0.66, 1.0, fy));
  float k = (1.0 + tone * (piece - 0.5)) * mix(0.8, 1.0, joint) * lap;
  float seen = 1.0 - smoothstep(rowH * 0.3, rowH * 0.85, mpp);
  // (how its courses' tones come and go over a few metres, which is still seen when the courses are not)
  float worn = 0.95 + 0.1 * vnoise(p * 0.55 + seed * 23.0);
  return mix(0.95, k, seen) * worn;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorld);
  vec3 col = vColor;
  float mat = vMat.x;
  float seed = vMat.y;
  vec2 p = vUV;
  vec2 pdx = dFdx(p);
  vec2 pdy = dFdy(p);
  float mpp = max(length(pdx), length(pdy));
  float crisp = clamp(1.0 - mpp * 1.4, 0.0, 1.0);
  float emissive = 0.0;
  float lamp = 0.0;
  float specPower = 0.0;
  float specAmt = 0.0;

  // ---- Roofs (1..5) and Glazed Domes (6)
  if (mat >= 0.5 && mat < 5.5) {
    float k = 1.0;
    if (mat < 1.5) {
      // (clay tiles: each a little rounded across)
      k = roofCourses(p, 0.36, 0.27, 0.2, seed, mpp);
    } else if (mat < 2.5) {
      // (thatch: its straws run down the slope, laid in thick layers)
      float layer = fract(p.y / 1.15);
      float straw = vnoise(vec2(p.x * 11.0, p.y * 0.9) + seed * 13.0);
      k = (0.9 + 0.18 * straw) * mix(1.04, 0.8, smoothstep(0.8, 1.0, layer)) * (0.95 + 0.1 * vnoise(p * 0.5));
      k = mix(0.95, k, 1.0 - smoothstep(0.12, 0.5, mpp));
    } else if (mat < 3.5) {
      k = roofCourses(p, 0.3, 0.4, 0.16, seed, mpp);
    } else if (mat < 4.5) {
      k = roofCourses(p, 0.3, 0.2, 0.26, seed, mpp);
    } else {
      k = 0.84 + 0.28 * vnoise(p * 1.4);
    }
    col *= k;
  } else if (mat >= 20.5) {
    // ---- The holiday dress (gnomes3d.ts): 21 a lamp's glass, 22 a striped pike, 23 wool, 24 hair and fur, 25 anything smooth
    if (mat < 21.5) {
      lamp = lampBeat(seed, uCloudTime);
      specPower = 40.0;
      specAmt = 0.6;
    } else if (mat < 22.5) {
      float turn = fract(p.x + p.y * 2.2);
      col = mix(col, vec3(0.78, 0.08, 0.09), smoothstep(0.46, 0.5, turn) * (1.0 - smoothstep(0.96, 1.0, turn)));
    } else if (mat < 23.5) {
      col *= 0.9 + 0.2 * vnoise(vWorld.xz * 9.0 + vLocalY * 13.0);
    } else if (mat < 24.5) {
      col *= 0.86 + 0.24 * vnoise(vec2(p.x * 60.0, p.y * 5.0));
    }
  } else if (mat >= 19.5) {
    // ---- A wall with its front laid on it
    float sheet = floor(seed + 0.5);
    vec4 f = textureGrad(uFronts, vec3(p, sheet), pdx, pdy);
    // (told as near as a pixel can tell a window; farther off the wall is of its own colour, a little darker for what was on it)
    float seen = 1.0 - smoothstep(0.75, 1.7, mpp * uFrontSpan);
    f *= seen;
    col *= mix(0.92, 1.0, seen) * (0.95 + 0.09 * vnoise(vWorld.xz * 0.7 + vLocalY * 0.9 + sheet));
    // (its foot is darker: splashed by the rain)
    col *= 1.0 - 0.2 * (1.0 - smoothstep(0.15, 0.6, vLocalY));
    col = col * (1.0 - f.a) + f.rgb;
    // (glass: what is drawn in ink and filled; by evening half the windows are lit)
    float lum = dot(f.rgb, vec3(0.3, 0.5, 0.2)) / max(f.a, 0.001);
    float glass = smoothstep(0.9, 0.99, f.a) * (1.0 - smoothstep(0.18, 0.24, lum));
    float litWin = step(0.5, hash21(floor(vWorld.xz * 0.45) + floor(vLocalY / 2.9) * 7.0));
    // (a wall with a way through it: what is drawn in ink up to the top of its arch is the way, not a window)
    if (mat > 20.1) glass *= step(4.9, vLocalY);
    col = mix(col, vec3(1.0, 0.72, 0.32), glass * uWindowGlow * litWin * 0.9);
    emissive = glass * uWindowGlow * litWin * 0.9;
    specPower = 32.0;
    specAmt = glass * 0.3;
  } else if (mat >= 5.5 && mat < 7.0) {
    specPower = 52.0;
    specAmt = 0.72;
    float tile = 0.94 + 0.1 * hash21(floor(p * 1.6));
    col *= mix(1.0, tile, crisp * 0.6);
  } else if (mat >= 9.5 && mat < 10.5) {
    // ---- Half-timbered medieval house wall
    float storey = floor(p.y / 3.0);
    float sy = fract(p.y / 3.0) * 3.0;
    float bay = floor(p.x / 2.7);
    float sx = fract(p.x / 2.7) * 2.7;

    float plinth = 1.0 - smoothstep(0.55, 0.68, p.y);
    col = mix(col, vec3(0.47, 0.44, 0.40) * (0.9 + 0.18 * vnoise(p * 2.0)), plinth);

    vec3 timber = vec3(0.28, 0.20, 0.14);
    float hBeam = 1.0 - smoothstep(0.08, 0.15, min(sy, 3.0 - sy));
    float vBeam = (1.0 - smoothstep(0.06, 0.13, min(sx, 2.7 - sx))) * step(0.6, p.y);
    col = mix(col, timber, max(hBeam, vBeam) * 0.88 * crisp);

    float winChance = hash21(vec2(bay + seed * 31.0, storey + seed * 13.0));
    bool isDoorBay = (storey < 0.5 && abs(bay - floor(seed * 3.0)) < 0.5 && p.x > 0.6);
    if (isDoorBay && sx > 0.92 && sx < 1.78 && p.y < 2.1) {
      col = mix(col, vec3(0.26, 0.18, 0.11) * (0.9 + 0.15 * sin(sx * 24.0)), crisp);
    } else if (winChance > 0.25 && sx > 0.9 && sx < 1.8 && sy > 1.1 && sy < 2.1) {
      float frame = step(0.97, sx) * step(sx, 1.73) * step(1.17, sy) * step(sy, 2.03);
      float litWin = step(0.45, hash21(vec2(bay * 7.0 + seed * 53.0, storey * 11.0 + 3.0)));
      vec3 glass = mix(vec3(0.14, 0.17, 0.22), vec3(1.0, 0.72, 0.32), uWindowGlow * litWin);
      col = mix(col, mix(timber, glass, frame), crisp);
      emissive = frame * uWindowGlow * litWin * 0.9 * crisp;
      specPower = 32.0;
      specAmt = frame * 0.35 * crisp;
    }
  } else if (mat >= 10.5 && mat < 11.5) {
    // ---- Dressed stone masonry WITH narrow medieval lancet windows / arrow slits (towers, keeps, churches, halls)
    float row = floor(p.y / 0.58);
    float blockX = floor(p.x / 1.15 + 0.5 * mod(row, 2.0));
    float mortarY = 1.0 - smoothstep(0.02, 0.06, min(fract(p.y / 0.58), 1.0 - fract(p.y / 0.58)));
    float mortarX = 1.0 - smoothstep(0.015, 0.045, min(fract(p.x / 1.15 + 0.5 * mod(row, 2.0)), 1.0 - fract(p.x / 1.15 + 0.5 * mod(row, 2.0))));
    float stoneTone = 0.88 + 0.22 * hash21(vec2(blockX, row + seed * 17.0));
    col *= mix(1.0, stoneTone * (1.0 - 0.16 * max(mortarX, mortarY)), crisp);

    // Narrow medieval lancet windows / embrasures (spaced wider so towers look authentic)
    float sy = fract(p.y / 3.0) * 3.0;
    float sx = fract(p.x / 4.2) * 4.2;
    float bay = floor(p.x / 4.2);
    float storey = floor(p.y / 3.0);
    if (p.y > 1.8 && sx > 1.88 && sx < 2.32 && sy > 1.05 && sy < 2.15) {
      float litWin = step(0.58, hash21(vec2(bay * 5.0 + seed * 41.0, storey * 9.0)));
      vec3 slit = mix(vec3(0.09, 0.10, 0.12), vec3(1.0, 0.68, 0.28), uWindowGlow * litWin);
      col = mix(col, slit, crisp);
      emissive = uWindowGlow * litWin * 0.85 * crisp;
    }
  } else if (mat >= 16.5) {
    // ---- Solid fortified ashlar stone wall (curtain walls, parapets, bastions — NO windows!)
    float row = floor(p.y / 0.58);
    float blockX = floor(p.x / 1.2 + 0.5 * mod(row, 2.0));
    float mortarY = 1.0 - smoothstep(0.02, 0.06, min(fract(p.y / 0.58), 1.0 - fract(p.y / 0.58)));
    float mortarX = 1.0 - smoothstep(0.015, 0.045, min(fract(p.x / 1.2 + 0.5 * mod(row, 2.0)), 1.0 - fract(p.x / 1.2 + 0.5 * mod(row, 2.0))));
    float stoneTone = 0.87 + 0.24 * hash21(vec2(blockX, row + seed * 17.0));
    float weather = 0.92 + 0.14 * fbm3(p * 0.28 + seed * 11.0);
    col *= mix(1.0, stoneTone * weather * (1.0 - 0.18 * max(mortarX, mortarY)), crisp);
  } else if (mat >= 11.5 && mat < 12.5) {
    // ---- Adobe / mudbrick desert wall
    col *= 0.92 + 0.16 * fbm3(p * 0.7 + seed * 19.0);
    float sy = fract(p.y / 3.0) * 3.0;
    float sx = fract(p.x / 2.9) * 2.9;
    float bay = floor(p.x / 2.9);
    float storey = floor(p.y / 3.0);
    if (p.y > 1.2 && sx > 1.18 && sx < 1.72 && sy > 1.3 && sy < 2.1 && hash21(vec2(bay + seed * 23.0, storey)) > 0.35) {
      float litWin = step(0.5, hash21(vec2(bay * 3.0 + seed * 17.0, storey * 7.0)));
      col = mix(col, mix(vec3(0.14, 0.11, 0.09), vec3(1.0, 0.72, 0.34), uWindowGlow * litWin), crisp);
      emissive = uWindowGlow * litWin * 0.8 * crisp;
    }
    if (sy > 2.65 && sy < 2.86 && fract(p.x / 0.9) > 0.42 && fract(p.x / 0.9) < 0.58) {
      col = mix(col, vec3(0.28, 0.21, 0.14), crisp * 0.85);
    }
  } else if (mat >= 12.5 && mat < 13.5) {
    // ---- Coastal whitewash lime plaster
    col *= 0.96 + 0.08 * vnoise(p * 0.8 + seed * 11.0);
    float sy = fract(p.y / 3.0) * 3.0;
    float sx = fract(p.x / 2.8) * 2.8;
    float bay = floor(p.x / 2.8);
    float storey = floor(p.y / 3.0);
    if (p.y > 0.8 && sx > 0.95 && sx < 1.85 && sy > 1.1 && sy < 2.1) {
      float shutter = step(0.95, sx) * step(sx, 1.85) - step(1.15, sx) * step(sx, 1.65);
      float litWin = step(0.45, hash21(vec2(bay * 7.0 + seed * 29.0, storey * 5.0)));
      vec3 glass = mix(vec3(0.13, 0.18, 0.25), vec3(1.0, 0.76, 0.38), uWindowGlow * litWin);
      vec3 shutCol = vec3(0.2, 0.42, 0.64);
      col = mix(col, shutter > 0.5 ? shutCol : glass, crisp);
      emissive = (1.0 - shutter) * uWindowGlow * litWin * 0.85 * crisp;
    }
  } else if (mat >= 13.5 && mat < 14.5) {
    // ---- Timber plank wall / wooden bridge deck
    float plank = hash21(vec2(floor(p.x / 0.34), floor(p.y / 3.0) + seed * 7.0));
    float seam = 1.0 - smoothstep(0.03, 0.08, min(fract(p.x / 0.34), 1.0 - fract(p.x / 0.34)));
    col *= mix(1.0, (0.86 + 0.24 * plank) * (1.0 - 0.22 * seam), crisp);
  } else if (mat >= 14.5 && mat < 15.5) {
    // ---- Canvas / felt tent & yurt wall
    float seam = 1.0 - smoothstep(0.02, 0.05, min(fract(p.x / 1.4), 1.0 - fract(p.x / 1.4)));
    col *= mix(1.0, 1.0 - 0.14 * seam, crisp);
    if (p.y > 1.45 && p.y < 1.72) {
      col = mix(col, vec3(0.58, 0.24, 0.19), crisp * 0.55);
    }
  } else if (mat >= 15.5) {
    // ---- Weathered ruin / site stone
    col *= 0.86 + 0.26 * fbm3(p * 1.1 + seed * 23.0);
  }

  vec3 base = toLinear(col);
  float ao = 0.7 + 0.3 * smoothstep(-0.2, 2.8, vLocalY);
  float ndl = max(dot(N, uSunDir), 0.0);
  float shadow = ndl > 0.01 ? sampleShadow(vLightPos, N, uSunDir) : 0.0;
  // From afar a house is a few pixels, its lit and its shaded walls a pixel each: a town was a field of light and dark
  // specks. So the farther off, the nearer a wall's light is to the mean of all its sides.
  float small = smoothstep(0.5, 2.2, length(fwidth(vWorld)));
  float sun = mix(ndl * shadow, 0.42, small * 0.75);
  vec3 hemi = skyLight(N, uGroundBounce, uSkyTop, uSkyHorizon, uAmbient);
  vec3 sunL = toLinear(uSunColor) * cloudShade(vWorld.xz);
  float backLight = max(dot(N, normalize(vec3(-uSunDir.x, 0.35, -uSunDir.z))), 0.0) * 0.15;
  vec3 lit = base * mix(ao, 0.88, small) * (hemi + sunL * (sun * 1.15 + backLight * 0.4));

  if (specAmt > 0.001) {
    vec3 H = normalize(uSunDir + V);
    float spec = pow(max(dot(N, H), 0.0), specPower) * specAmt * shadow;
    lit += sunL * spec;
  }
  lit += toLinear(vec3(1.0, 0.72, 0.32)) * emissive * 1.35;
  // (a lamp of the holiday dress: its own colour, and paler in its midst the brighter it burns)
  if (lamp > 0.0) lit += (base + 0.03 * uWindowGlow) * lamp * (0.5 + 1.25 * uWindowGlow);
  // (and what stands among the lamps has a little of their light)
  else if (mat >= 21.5) lit += base * vec3(1.0, 0.84, 0.62) * (0.06 + 0.42 * uWindowGlow);

  fragColor = vec4(finishColor(lit, vWorld, uEyePos, uFogColor, uSkyHorizon, uVisRange, uExposure), 1.0);
}
`;

// ------------------------------------------------------------ Instanced Vegetation & Rocks

export const PROP_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in float aSway;
layout(location = 4) in vec3 iPos;
layout(location = 5) in vec3 iMeta; // scale, rotY, tint

uniform mat4 uVP;
uniform mat4 uLightVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;
uniform float uTime;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out float vSway;
out vec4 vLightPos;

void main() {
  float sc = iMeta.x;
  float rot = iMeta.y;
  float tint = iMeta.z;
  float c = cos(rot);
  float s = sin(rot);
  vec3 lp = vec3(aPos.x * c - aPos.z * s, aPos.y, aPos.x * s + aPos.z * c) * sc;
  vec3 ln = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  float wind = sin(uTime * 1.35 + iPos.x * 0.08 + iPos.z * 0.07) * 0.14 * aSway * sc;
  vec3 wp = vec3(iPos.x + lp.x + wind, iPos.y * uReliefScale + lp.y, iPos.z + lp.z + wind * 0.5);
  vLightPos = uLightVP * vec4(wp, 1.0);
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vNormal = normalize(ln);
  vColor = aColor * tint;
  vSway = aSway;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const PROP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in float vSway;
in vec4 vLightPos;
out vec4 fragColor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uGroundBounce;
uniform vec3 uFogColor;
uniform float uVisRange;
uniform float uAmbient;
uniform float uExposure;

${COMMON_GLSL}
${SHADOW_SAMPLE_GLSL}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorld);
  vec3 base = toLinear(vColor);
  float ndl = max(dot(N, uSunDir), 0.0);
  float shadow = ndl > 0.01 ? sampleShadow(vLightPos, N, uSunDir) : 0.0;
  vec3 hemi = skyLight(N, uGroundBounce, uSkyTop, uSkyHorizon, uAmbient);
  vec3 sunL = toLinear(uSunColor) * cloudShade(vWorld.xz);
  float trans = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 3.0) * vSway * 0.24 * (0.4 + 0.6 * shadow);
  vec3 lit = base * (hemi + sunL * (ndl * shadow * 1.12 + trans));
  fragColor = vec4(finishColor(lit, vWorld, uEyePos, uFogColor, uSkyHorizon, uVisRange, uExposure), 1.0);
}
`;

// ------------------------------------------------------------ What grows about the camera (groundCover.ts)

// A tuft, a flower, a shrub or a stone, one of many: lit as a tree is (PROP_FS). It bends in the wind by its tip, takes
// the colour of the ground it grows from, and grows small towards the edge of what is kept about the camera, so that
// none of it comes or goes at once.
export const COVER_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aLook; // shade, sway, how much of the colour is the instance's own
layout(location = 3) in vec3 iPos;
layout(location = 4) in vec2 iMeta; // scale, rotY
layout(location = 5) in vec3 iColor;

uniform mat4 uVP;
uniform mat4 uLightVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;
uniform float uTime;
// within the first all of it stands, at the second none
uniform vec2 uReach;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out float vSway;
out vec4 vLightPos;

void main() {
  float away = length(iPos.xz - uEyePos.xz);
  // (each has its own distance at which it is gone, some near and some at the very edge: the growth thins out with
  // distance and has no line where it ends; what is left far off stands a little larger, to be seen at all)
  float own = fract(sin(dot(iPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float gone = mix(uReach.x * 0.45, uReach.y, own * own);
  float sc = iMeta.x * (1.0 - smoothstep(gone * 0.8, gone, away)) * (1.0 + 0.5 * away / uReach.y);
  float c = cos(iMeta.y);
  float s = sin(iMeta.y);
  vec3 lp = vec3(aPos.x * c - aPos.z * s, aPos.y, aPos.x * s + aPos.z * c) * sc;
  vec3 ln = vec3(aNormal.x * c - aNormal.z * s, aNormal.y, aNormal.x * s + aNormal.z * c);
  // (the wind: a slow swell over the land, and a quicker tremble of each)
  float swell = sin(uTime * 0.9 + iPos.x * 0.045 + iPos.z * 0.06);
  float tremble = sin(uTime * 3.1 + iPos.x * 1.7 + iPos.z * 2.3);
  float wind = (0.6 * swell + 0.25 * tremble + 0.3) * 0.16 * aLook.y * sc;
  vec3 wp = vec3(iPos.x + lp.x + wind, iPos.y * uReliefScale + lp.y, iPos.z + lp.z + wind * 0.55);
  vLightPos = uLightVP * vec4(wp, 1.0);
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vNormal = normalize(ln);
  vColor = mix(vec3(0.34, 0.43, 0.2), iColor, aLook.z) * aLook.x;
  vSway = aLook.y;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

// ------------------------------------------------------------ Birds

// A bird of a flock: two wings that beat, seen dark against the sky and the land.
export const BIRD_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos; // along the wing, how much of a tip it is, along the body
layout(location = 1) in vec3 iPos;
layout(location = 2) in vec3 iMeta; // heading, beat, size

uniform mat4 uVP;
uniform vec3 uEyePos;
uniform float uInv2Reff;
uniform float uTime;

out vec3 vWorld;

void main() {
  float beat = sin(uTime * 7.5 + iMeta.y);
  // (it glides a while between beats)
  float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.6 + iMeta.y * 1.7));
  float lift = aPos.y * (0.1 + 0.42 * beat * glide);
  float c = cos(iMeta.x);
  float s = sin(iMeta.x);
  vec3 lp = vec3(aPos.x * c - aPos.z * s, lift, aPos.x * s + aPos.z * c) * iMeta.z;
  vec3 wp = iPos + lp;
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const BIRD_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
out vec4 fragColor;

uniform vec3 uEyePos;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform float uVisRange;
uniform float uAmbient;
uniform float uExposure;

${COMMON_GLSL}

void main() {
  vec3 lit = toLinear(vec3(0.2, 0.19, 0.2)) * (0.5 + uAmbient);
  fragColor = vec4(finishColor(lit, vWorld, uEyePos, uFogColor, uSkyHorizon, uVisRange, uExposure), 1.0);
}
`;

// ------------------------------------------------------------ Animated Fresnel Water

export const WATER_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aBedY;
layout(location = 2) in vec2 aFlow;

uniform mat4 uVP;
uniform mat4 uLightVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;

out vec3 vWorld;
out float vDepth;
out vec2 vFlow;
out vec4 vLightPos;

void main() {
  vec3 wp = vec3(aPos.x, aPos.y * uReliefScale, aPos.z);
  vLightPos = uLightVP * vec4(wp, 1.0);
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vDepth = aPos.y - aBedY;
  vFlow = aFlow;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const WATER_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in float vDepth;
in vec2 vFlow;
in vec4 vLightPos;
out vec4 fragColor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uShallowWater;
uniform vec3 uDeepWater;
uniform vec3 uFogColor;
uniform float uVisRange;
uniform float uAmbient;
uniform float uExposure;
uniform float uTime;

${COMMON_GLSL}
${SHADOW_SAMPLE_GLSL}
${CUT_GLSL}

void main() {
  if (vDepth < -0.15 || cutAway(vWorld.xz)) discard;
  vec3 toEye = uEyePos - vWorld;
  float dist = length(toEye);
  vec3 V = toEye / max(dist, 0.001);

  float flowLen = length(vFlow);
  vec2 driftA = flowLen > 0.05 ? -vFlow * uTime * 2.2 : vec2(uTime * 0.35, uTime * 0.24);
  vec2 driftB = flowLen > 0.05 ? -vFlow * uTime * 3.4 : vec2(-uTime * 0.28, uTime * 0.31);

  // Smoothly damp high-frequency ripples with distance and blend in broad ocean swell so distant seas never alias.
  float nearWave = 1.0 - smoothstep(850.0, 12000.0, dist);
  float swellWave = 1.0 - smoothstep(14000.0, 75000.0, dist);
  vec2 pA = vWorld.xz * 0.16 + driftA;
  vec2 pB = vWorld.xz * 0.37 + driftB;
  float h0 = vnoise(pA) * 0.65 + vnoise(pB) * 0.35;
  float hx = vnoise(pA + vec2(0.18, 0.0)) * 0.65 + vnoise(pB + vec2(0.18, 0.0)) * 0.35;
  float hz = vnoise(pA + vec2(0.0, 0.18)) * 0.65 + vnoise(pB + vec2(0.0, 0.18)) * 0.35;

  vec2 pS = vWorld.xz * 0.0085 + vec2(uTime * 0.08, uTime * 0.05);
  float s0 = vnoise(pS);
  float sx = vnoise(pS + vec2(0.22, 0.0));
  float sz = vnoise(pS + vec2(0.0, 0.22));

  float waveAmp = mix(0.32, 0.48, clamp(flowLen, 0.0, 1.0)) * nearWave;
  float swellAmp = 0.08 * swellWave;
  vec3 N = normalize(vec3(
    (h0 - hx) * waveAmp + (s0 - sx) * swellAmp,
    1.0,
    (h0 - hz) * waveAmp + (s0 - sz) * swellAmp
  ));

  // Rich depth-absorbed linear water color
  float depthK = 1.0 - exp(-max(0.0, vDepth) * 0.26);
  vec3 bodyCol = mix(toLinear(uShallowWater), toLinear(uDeepWater), depthK);

  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.06 + 0.94 * pow(1.0 - ndv, 4.0);
  vec3 R = reflect(-V, N);
  vec3 skyRefl = mix(toLinear(uSkyHorizon), toLinear(uSkyTop), pow(clamp(R.y, 0.0, 1.0), 0.55));

  float shadow = sampleShadow(vLightPos, vec3(0.0, 1.0, 0.0), uSunDir);
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 sunL = toLinear(uSunColor) * cloudShade(vWorld.xz);
  vec3 waterCol = bodyCol * (uAmbient * 0.65 + 0.85 * ndl * (0.45 + 0.55 * shadow));
  vec3 col = mix(waterCol, skyRefl, fresnel * 0.68);

  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), mix(56.0, 120.0, nearWave)) * mix(0.85, 1.8, nearWave) * shadow;
  col += sunL * spec;

  // (foam is a thing of the surf, seen close: a river is shallow all its width, and from a height its foam ran together
  // into one white streak across the land; so a stream has little of it, and none is seen from afar)
  float foamFade = (1.0 - smoothstep(350.0, 1800.0, dist)) * (flowLen > 0.05 ? 0.3 : 1.0);
  float foamWave = vnoise(vWorld.xz * 0.6 + driftA * 0.8);
  float foam = (1.0 - smoothstep(0.0, 0.65, vDepth)) * smoothstep(0.34, 0.74, foamWave) * smoothstep(-0.08, 0.06, vDepth) * foamFade;
  vec3 foamCol = toLinear(vec3(0.92, 0.95, 0.96)) * (uAmbient * 0.75 + sunL * ndl * 0.55);
  col = mix(col, foamCol, foam * 0.52);

  float alpha = clamp(smoothstep(-0.04, 0.22, vDepth) * (0.76 + 0.22 * depthK + 0.2 * fresnel), 0.0, 0.98);
  fragColor = vec4(finishColor(col, vWorld, uEyePos, uFogColor, uSkyHorizon, uVisRange, uExposure), alpha);
}
`;

// ------------------------------------------------------------ 3D Building Ghost & Selection Highlight

export const GHOST_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aLocalY;
layout(location = 2) in vec3 aNormal;
layout(location = 3) in vec3 aColor;

uniform mat4 uVP;
uniform vec3 uEyePos;
uniform float uReliefScale;
uniform float uInv2Reff;
uniform float uPush;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;

void main() {
  vec3 N = normalize(aNormal);
  vec3 wp = vec3(aPos.x, aPos.y * uReliefScale + aLocalY, aPos.z) + N * uPush;
  vec2 dCam = wp.xz - uEyePos.xz;
  wp.y -= dot(dCam, dCam) * uInv2Reff;
  vWorld = wp;
  vNormal = N;
  vColor = aColor;
  gl_Position = uVP * vec4(wp, 1.0);
}
`;

export const GHOST_FS = /* glsl */ `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
out vec4 fragColor;

uniform vec3 uEyePos;
uniform vec3 uSunDir;
uniform vec3 uGhostColor;
uniform float uGhostAlpha;
uniform float uTime;

${COMMON_GLSL}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEyePos - vWorld);
  float ndl = 0.55 + 0.45 * max(dot(N, uSunDir), 0.0);
  float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 2.1);
  float pulse = 0.92 + 0.08 * sin(uTime * 3.6);
  // Blend the building's true sRGB architectural palette with the semantic status tint + bright rim.
  vec3 tintL = toLinear(uGhostColor);
  vec3 baseL = mix(toLinear(vColor), tintL, 0.52) * ndl;
  vec3 col = baseL + tintL * (0.28 + rim * 0.95) * pulse;
  col = acesTone(col * 1.15);
  float alpha = clamp(uGhostAlpha + rim * 0.24, 0.0, 0.95);
  fragColor = vec4(pow(col, vec3(1.0 / 2.2)), alpha);
}
`;
