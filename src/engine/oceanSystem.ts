import * as THREE from 'three';
import type { SpotConfig } from '../types';
import type { ProceduralTexturePack } from './proceduralTextures';
import { WaveField } from './waveMath';

// Non-uniformly concentrated tessellation: ultra-smooth curves in barrel pocket, fast 60fps everywhere!
const WAVE_SEGMENTS_X = 168;
const WAVE_SEGMENTS_U = 68;
const LIP_SEGMENTS_X = 144;
const LIP_SEGMENTS_V = 20;
const X_MIN = -58;
const X_MAX = 96;

function mapIndexToX(i: number, count: number, minX: number, maxX: number): number {
  const t = i / count;
  // Concentrate ~68% of mesh columns tightly across the critical barrel & riding pocket (-14..+32)!
  if (t < 0.14) {
    const k = t / 0.14;
    return minX + (-14 - minX) * Math.pow(k, 0.85);
  }
  if (t < 0.82) {
    const k = (t - 0.14) / 0.68;
    return -14 + 46 * k;
  }
  const k = (t - 0.82) / 0.18;
  return 32 + (maxX - 32) * Math.pow(k, 1.15);
}

function mapIndexToU(j: number, count: number): number {
  const t = j / count;
  // Dense sampling across the steep concave wall & crest transition
  if (t < 0.13) return (t / 0.13) * 0.24;
  if (t < 0.80) return 0.24 + ((t - 0.13) / 0.67) * 0.48;
  return 0.72 + ((t - 0.80) / 0.20) * 0.28;
}

const SHARED_OCEAN_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uReefDist;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uShallowGlow;
  uniform vec3 uLipSubsurface;
  uniform vec3 uFoamColor;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyZenith;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uReefClarity;

  uniform sampler2D uOceanNormalMap;
  uniform sampler2D uDetailNormalMap;
  uniform sampler2D uFoamMap;

  const float PI = 3.14159265359;

  // Hardware-mipmapped crisp caustic interference (zero loops, razor-sharp reef sunlight!)
  float sampleCaustics(vec2 p) {
    vec2 a = p * 1.25 + vec2(uTime * 0.42, -uTime * 0.30);
    vec2 b = mat2(0.76, -0.65, 0.65, 0.76) * p * 1.65 + vec2(-uTime * 0.34, uTime * 0.46);
    float w1 = abs(sin(a.x + sin(a.y * 1.1 + uTime * 0.4)) + cos(a.y + cos(a.x * 0.9 - uTime * 0.3)));
    float w2 = abs(sin(b.x + cos(b.y * 1.2 - uTime * 0.5)) + cos(b.y + sin(b.x * 1.05 + uTime * 0.35)));
    float c1 = pow(clamp(1.0 - w1 * 0.56, 0.0, 1.0), 3.4);
    float c2 = pow(clamp(1.0 - w2 * 0.56, 0.0, 1.0), 3.4);
    return clamp(c1 * 0.65 + c2 * 0.55, 0.0, 1.0);
  }

  // Dramatic Dawn-Patrol / Golden-Hour reflection sky matching environment.ts!
  vec3 evalReflectionSky(vec3 dir) {
    vec3 d = normalize(dir);
    float elev = clamp(d.y, 0.0, 1.0);
    vec3 L = normalize(uSunDir);
    float sunDot = max(dot(d, L), 0.0);

    // Rich opposing color temperatures: deep indigo-cobalt zenith -> warm alpenglow horizon!
    vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(elev, 0.46));
    float horizonGlow = pow(1.0 - elev, 5.2);
    vec3 alpenglow = mix(uSkyHorizon, uSunColor * 1.15, 0.45 + 0.35 * sunDot);
    sky = mix(sky, alpenglow, horizonGlow * 0.72);

    // Crisp Mie solar aura + HDR sun disc
    sky += uSunColor * (pow(sunDot, 6.0) * 0.44 + pow(sunDot, 42.0) * 0.85);
    sky += uSunColor * smoothstep(0.9985, 0.9996, sunDot) * 6.5;

    // Fast hardware-sampled cloud reflections tinted warm coral/gold near the sun!
    if (d.y > 0.015) {
      vec2 cloudUv = d.xz / (d.y + 0.16) * 0.24 + vec2(uTime * 0.0025, -uTime * 0.001);
      float c = texture2D(uFoamMap, cloudUv).g * 0.65 + texture2D(uFoamMap, cloudUv * 2.1 + 0.37).g * 0.35;
      float mask = smoothstep(0.46, 0.78, c) * smoothstep(0.015, 0.16, d.y) * (1.0 - smoothstep(0.62, 0.94, d.y));
      vec3 cloudShadow = mix(uSkyZenith * 0.55, uSkyHorizon * 0.72, 0.48);
      vec3 cloudSun = mix(vec3(0.98, 0.95, 0.92), uSunColor * 1.32, 0.45 + 0.45 * pow(sunDot, 1.6));
      sky = mix(sky, mix(cloudShadow, cloudSun, smoothstep(0.42, 0.78, c + sunDot * 0.2)), mask * 0.62);
    }

    // Dark emerald mountain silhouette reflection on lagoon side
    float coastBand = smoothstep(-0.02, 0.05, d.y) * (1.0 - smoothstep(0.05, 0.20, d.y)) * smoothstep(-0.1, -0.75, d.z);
    sky = mix(sky, mix(uDeepColor * 0.8, vec3(0.05, 0.16, 0.14), 0.55), coastBand * 0.36);

    return sky;
  }

  // Unpacks tangent-space normal from hardware-mipmapped DataTexture
  vec2 unpackNormalXY(vec4 sampleTex) {
    return sampleTex.rg * 2.0 - 1.0;
  }

  // Razor-sharp multi-scale hardware-mipmapped spectral ocean normals (ZERO moiré, crisp 3cm facets!)
  void computeWaterMicroSurface(
    vec3 baseNormal,
    vec3 wp,
    float foamAmt,
    float dist,
    float faceSlope,
    float isBarrelCeiling,
    out vec3 outNormal,
    out float outRoughness,
    out float microCrest
  ) {
    vec2 p = vec2(wp.x + uReefDist, wp.z);

    // 3 hardware-mipmapped multi-scale scrolling spectral normal maps:
    //   1) Medium ocean swell facets (~12m tile)
    //   2) Crisp wind chop wavelets (~4.2m tile, counter-rotated)
    //   3) Razor-sharp capillary micro-ripples (~1.4m tile)
    vec4 s1 = texture2D(uOceanNormalMap, p * 0.078 + vec2(-uTime * 0.032, uTime * 0.068));
    vec2 pRot = mat2(0.82, 0.57, -0.57, 0.82) * p;
    vec4 s2 = texture2D(uOceanNormalMap, pRot * 0.23 + vec2(uTime * 0.055, -uTime * 0.11));
    vec4 s3 = texture2D(uDetailNormalMap, p * 0.68 + vec2(-uTime * 0.09, uTime * 0.17));

    // Signature vertical glassy "draw-up" water ribs pulled taut up the concave Teahupo'o face & ceiling!
    vec2 drawUv = vec2((wp.x + uReefDist) * 0.28, wp.y * 0.08 - uTime * 0.34);
    vec4 sDraw = texture2D(uDetailNormalMap, drawUv);

    vec2 g =
      unpackNormalXY(s1) * 0.56 +
      unpackNormalXY(s2) * 0.42 +
      unpackNormalXY(s3) * 0.34;

    float drawWeight = 0.28 + 0.72 * faceSlope + isBarrelCeiling * 0.82;
    vec2 gDraw = unpackNormalXY(sDraw) * vec2(0.62, 0.16) * drawWeight;

    microCrest = clamp(s1.a * 0.45 + s2.a * 0.35 + s3.a * 0.20, 0.0, 1.0);

    float foamCalm = 1.0 - foamAmt * 0.78;
    vec3 T = normalize(abs(baseNormal.y) < 0.98 ? cross(vec3(0.0, 1.0, 0.0), baseNormal) : vec3(1.0, 0.0, 0.0));
    vec3 B = normalize(cross(baseNormal, T));

    vec3 perturb = T * (g.x + gDraw.x) + B * (g.y + gDraw.y);
    float strength = (isBarrelCeiling > 0.5 ? 0.62 : 0.48) * foamCalm;
    outNormal = normalize(baseNormal - perturb * strength);

    // Subtle distance roughness widening for silky far-horizon golden sun path (no shimmering dots!)
    float distRough = smoothstep(25.0, 260.0, dist) * 0.075;
    outRoughness = clamp(0.022 + distRough + foamAmt * 0.58, 0.02, 0.72);
  }

  float ggxSpecular(vec3 N, vec3 V, vec3 L, float roughness) {
    vec3 H = normalize(L + V);
    float NdotH = max(dot(N, H), 0.0);
    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.001);

    float a = roughness * roughness;
    float a2 = a * a;
    float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
    float D = a2 / max(PI * denom * denom, 1e-5);

    float k = (roughness + 1.0);
    k = (k * k) * 0.125;
    float G = (NdotV / (NdotV * (1.0 - k) + k)) * (NdotL / (NdotL * (1.0 - k) + k));

    return (D * G) / max(4.0 * NdotV * NdotL + 0.001, 0.001);
  }

  vec3 shadeOcean(
    vec3 wp,
    vec3 geomNormal,
    float foamAmt,
    float thinness,
    float isBarrelUnderside,
    float lipV,
    out float outShallowAlpha
  ) {
    vec3 geomN = normalize(geomNormal);
    vec3 V = normalize(cameraPosition - wp);
    vec3 L = normalize(uSunDir);
    float dist = length(cameraPosition - wp);
    float faceSlope = 1.0 - clamp(abs(geomN.y), 0.0, 1.0);

    vec3 N;
    float roughness;
    float microCrest;
    computeWaterMicroSurface(geomN, wp, foamAmt, dist, faceSlope, isBarrelUnderside, N, roughness, microCrest);

    if (dot(N, V) < 0.02) {
      N = normalize(mix(N, geomN, 0.65));
    }

    float NdotV = max(dot(N, V), 0.001);
    float NdotL = max(dot(N, L), 0.0);

    float fresnel = (0.02 + 0.98 * pow(1.0 - NdotV, 5.0)) * mix(1.0, 0.25, roughness);

    // =========================================================================
    // 1. SHALLOW CORAL REEF REFRACTION + CAUSTICS + BEER-LAMBERT DEPTH
    // =========================================================================
    float channelDrop = smoothstep(-7.5, -22.0, wp.z);
    float shallowPotential = (1.0 - channelDrop) * uReefClarity * smoothstep(95.0, 12.0, dist);

    // Allow real 3D coral bommies underneath the shallow trough to show cleanly through crystal water!
    outShallowAlpha = clamp(1.0 - shallowPotential * (1.0 - fresnel) * (1.0 - foamAmt) * (1.0 - faceSlope * 0.7) * 0.34, 0.66, 1.0);

    float elevBlend = smoothstep(-0.3, 4.6, wp.y);
    vec3 scatterBase = mix(uDeepColor, uMidColor, clamp(elevBlend * 0.70 + shallowPotential * 0.30 + thinness * 0.22, 0.0, 1.0));
    vec3 volumeCol = scatterBase * (0.30 + 0.42 * max(L.y, 0.22) + 0.32 * NdotL);
    volumeCol += uShallowGlow * (0.05 + 0.11 * shallowPotential) * (0.35 + 0.65 * elevBlend);

    vec3 refractedCol = volumeCol;
    if (shallowPotential > 0.02 && isBarrelUnderside < 0.5) {
      vec3 refrDir = refract(-V, N, 0.75);
      if (length(refrDir) < 0.01) refrDir = -V;

      vec2 bedSampleUv = vec2(wp.x + uReefDist, wp.z) * 0.045;
      float reefVar = texture2D(uFoamMap, bedSampleUv).g;
      float bedY = mix(-1.9 - reefVar * 1.35, -18.0, channelDrop);
      float rayDown = max(-refrDir.y, 0.20);
      float waterDepth = max(0.45, wp.y - bedY);
      float opticalDist = min(22.0, waterDepth / rayDown);

      vec2 bedPos = vec2(wp.x + uReefDist, wp.z) + refrDir.xz * min(waterDepth / rayDown, 6.0);
      float coralTex = texture2D(uFoamMap, bedPos * 0.12).r;
      float sandPatch = smoothstep(0.38, 0.68, texture2D(uFoamMap, bedPos * 0.055).g);
      vec3 coralRockCol = mix(vec3(0.12, 0.14, 0.10), vec3(0.30, 0.23, 0.16), coralTex);
      vec3 sandCol = vec3(0.60, 0.72, 0.66);
      vec3 seabedCol = mix(coralRockCol, sandCol, sandPatch);

      float caustics = sampleCaustics(bedPos - L.xz * waterDepth * 0.42);
      float shallowMask = shallowPotential * smoothstep(6.0, 0.35, waterDepth);
      seabedCol *= (0.40 + 0.50 * max(L.y, 0.25)) + caustics * uSunColor * 1.25 * shallowMask;

      vec3 transmittance = exp(-opticalDist * vec3(0.56, 0.19, 0.11));
      refractedCol = mix(volumeCol, seabedCol * transmittance + volumeCol * (1.0 - transmittance), clamp(shallowPotential * 0.82, 0.0, 1.0));
    }

    // =========================================================================
    // 2. LIQUID-CRYSTAL BARREL CEILING & BACKLIT EMERALD-GOLD SSS!
    // =========================================================================
    float thinCurve = pow(clamp(thinness, 0.0, 1.0), 1.65);
    vec3 backDir = normalize(L + N * 0.42);
    float forwardScatter = pow(clamp(dot(V, -backDir), 0.0, 1.0), 2.8);
    float skyThrough = clamp(0.36 + 0.64 * L.y, 0.0, 1.0);

    vec3 bodyColor;
    if (isBarrelUnderside > 0.5) {
      vec2 roofUv = vec2((wp.x + uReefDist) * 0.22, lipV * 0.9 - uTime * 0.38);
      vec4 roofTex = texture2D(uDetailNormalMap, roofUv);
      vec4 roofFine = texture2D(uOceanNormalMap, roofUv * 2.2 + vec2(0.2, -uTime * 0.25));
      float waterCord = clamp(roofTex.a * 0.6 + roofFine.a * 0.4, 0.0, 1.0);

      float lightWindow = smoothstep(0.24, 0.84, waterCord) * (0.42 + 0.58 * lipV);
      vec3 deepRoof = mix(uDeepColor * 0.72, uMidColor * 1.02, waterCord * 0.76 + 0.16);
      vec3 jadeGlow = mix(uShallowGlow, uLipSubsurface, smoothstep(0.35, 0.92, lipV)) * (0.24 + 0.64 * lightWindow + 0.52 * forwardScatter);
      // Warm dawn-gold sunlight peeking through the thinnest translucent barrel edge!
      vec3 sunRimThrough = uSunColor * pow(forwardScatter, 2.0) * thinCurve * 0.42;
      float ceilingCaustic = pow(smoothstep(0.56, 0.90, roofFine.a), 2.2) * 0.38;
      bodyColor = deepRoof + jadeGlow * thinCurve + sunRimThrough + uLipSubsurface * ceilingCaustic;
    } else {
      vec3 sssTint = mix(uShallowGlow, uLipSubsurface, clamp(thinCurve * 0.75, 0.0, 1.0));
      float sssIntensity = thinCurve * (0.22 * skyThrough + 0.74 * forwardScatter);
      // Warm golden backlight right through the thin sunlit crest!
      vec3 crestSun = uSunColor * thinCurve * pow(forwardScatter, 2.2) * 0.35;
      bodyColor = refractedCol + sssTint * sssIntensity + crestSun;
    }

    // Crisp micro-facet contrast & deep trough occlusion
    float creaseAO = 1.0 - (1.0 - smoothstep(-0.2, 2.2, wp.y)) * faceSlope * 0.26;
    bodyColor *= creaseAO * (0.90 + 0.20 * microCrest);

    // =========================================================================
    // 3. RAZOR-SHARP MIRROR SKY REFLECTION + GOLDEN GGX SPECULAR DIAMONDS
    // =========================================================================
    vec3 R = reflect(-V, N);
    if (R.y < 0.02 && isBarrelUnderside < 0.5) {
      R = normalize(vec3(R.x, max(R.y, 0.025), R.z));
    }
    vec3 skyRefl = evalReflectionSky(R);
    float exitGlint = smoothstep(0.28, 0.94, dot(normalize(R), normalize(vec3(0.88, -0.14, -0.45))));
    vec3 barrelBounceRefl = mix(uDeepColor * 0.68, mix(uMidColor * 1.12, uSkyHorizon * 0.95, exitGlint), smoothstep(-0.5, 0.45, R.y));
    vec3 envRefl = mix(skyRefl, barrelBounceRefl, isBarrelUnderside * 0.86);

    float reflWeight = fresnel * (isBarrelUnderside > 0.5 ? 0.62 : 0.92);
    vec3 color = mix(bodyColor, envRefl, reflWeight);

    // Crisp pin-sharp GGX sun glints across micro-facets!
    float specGGX = ggxSpecular(N, V, L, roughness) * NdotL;
    float specPin = ggxSpecular(N, V, L, max(0.012, roughness * 0.38)) * NdotL;
    vec3 specular = uSunColor * (specGGX * 0.48 + specPin * 0.32) * (1.0 - foamAmt * 0.92) * (1.0 - isBarrelUnderside * 0.70);
    color += min(specular, vec3(4.5));

    // =========================================================================
    // 4. PHOTOGRAPHIC HARDWARE-MIPMAPPED WORLEY LACY SEAFOAM
    // =========================================================================
    if (foamAmt > 0.018) {
      vec2 foamUv = vec2(wp.x + uReefDist, wp.z + uTime * 3.0);
      vec3 fMacro = texture2D(uFoamMap, foamUv * 0.095 + vec2(-uTime * 0.02, uTime * 0.05)).rgb;
      vec3 fFine = texture2D(uFoamMap, foamUv * 0.34 - vec2(uTime * 0.04, uTime * 0.11)).rgb;

      float laceWeb = clamp(fMacro.r * 0.62 + fFine.r * 0.52 + fFine.b * 0.25, 0.0, 1.0);
      float laceMask = smoothstep(0.24, 0.68, laceWeb * 0.78 + foamAmt * 0.80 - 0.14) * smoothstep(0.03, 0.28, foamAmt);
      float solidBoil = smoothstep(0.34, 0.74, foamAmt + (fMacro.g - 0.48) * 0.36);
      float foamMask = clamp(max(solidBoil, laceMask * 0.94), 0.0, 1.0);

      // Two-temperature foam shading: cool cobalt-teal shadow side vs warm golden-white sunlit crests!
      vec3 foamShadow = mix(uMidColor * 0.95, uSkyZenith * 0.75, 0.42);
      vec3 foamSun = uFoamColor * (0.88 + 0.22 * NdotL) + uSunColor * 0.16 * NdotL;
      vec3 foamLit = mix(foamShadow, foamSun, clamp(0.36 + 0.64 * NdotL + fFine.b * 0.12, 0.0, 1.0));
      color = mix(color, foamLit, foamMask);
    }

    // =========================================================================
    // 5. AERIAL PERSPECTIVE ATMOSPHERIC HAZE (GOLDEN SUN IN-SCATTERING)
    // =========================================================================
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.48));
    float sunView = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 fogCol = mix(uFogColor, uSunColor * 1.05, sunView * 0.36);
    color = mix(color, fogCol, clamp(fogFactor, 0.0, 0.92));

    return color;
  }
`;

const WAVE_VERTEX_SHADER = /* glsl */ `
  attribute float aFoam;
  attribute float aThinness;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vThinness;

  void main() {
    vFoam = aFoam;
    vThinness = aThinness;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WAVE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vThinness;
  ${SHARED_OCEAN_FRAGMENT}
  void main() {
    float dummyAlpha;
    vec3 col = shadeOcean(vWorldPos, vNormal, vFoam, vThinness, 0.0, 0.0, dummyAlpha);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const LIP_VERTEX_SHADER = /* glsl */ `
  attribute float aFoam;
  attribute float aThinness;
  attribute float aAlpha;
  attribute float aUnder;
  attribute float aLipV;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vThinness;
  varying float vAlpha;
  varying float vUnder;
  varying float vLipV;

  void main() {
    vFoam = aFoam;
    vThinness = aThinness;
    vAlpha = aAlpha;
    vUnder = aUnder;
    vLipV = aLipV;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const LIP_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vThinness;
  varying float vAlpha;
  varying float vUnder;
  varying float vLipV;
  ${SHARED_OCEAN_FRAGMENT}
  void main() {
    if (vAlpha <= 0.015) discard;
    vec3 n = gl_FrontFacing ? vNormal : -vNormal;
    float under = max(vUnder, gl_FrontFacing ? 0.0 : 1.0) * smoothstep(0.0, 0.16, vLipV);
    float dummyAlpha;
    vec3 col = shadeOcean(vWorldPos, n, vFoam, vThinness, under, vLipV, dummyAlpha);

    float edgeSoft = 1.0 - smoothstep(0.90, 1.0, vLipV) * 0.25;
    float alpha = clamp(vAlpha * edgeSoft, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

const SKIRT_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uReefDist;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float distFromWave = max(
      max(0.0, abs(wp.z) - 41.0),
      max(0.0, max(-57.0 - wp.x, wp.x - 95.0))
    );
    float seamFade = smoothstep(0.0, 22.0, distFromWave);
    float sx = wp.x + uReefDist;

    float p1 = wp.z * 0.095 + uTime * 1.25 + sx * 0.018;
    float p2 = sx * 0.065 - wp.z * 0.055 + uTime * 0.92;
    float h = (sin(p1) * 0.22 + cos(p2) * 0.13) * seamFade;
    float dhdx = (cos(p1) * 0.22 * 0.018 - sin(p2) * 0.13 * 0.065) * seamFade;
    float dhdz = (cos(p1) * 0.22 * 0.095 + sin(p2) * 0.13 * 0.055) * seamFade;

    wp.y += h;
    vNormal = normalize(vec3(-dhdx, 1.0, -dhdz));
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKIRT_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  ${SHARED_OCEAN_FRAGMENT}
  void main() {
    if (vWorldPos.x > -57.7 && vWorldPos.x < 95.7 && vWorldPos.z > -41.7 && vWorldPos.z < 41.7) {
      discard;
    }
    float dummyAlpha;
    vec3 col = shadeOcean(vWorldPos, vNormal, 0.0, 0.0, 0.0, 0.0, dummyAlpha);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Real 3D shallow coral reef bommies visible rushing beneath the crystal turquoise trough!
const REEF_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  void main() {
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const REEF_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uReefDist;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uShallowGlow;
  uniform vec3 uDeepColor;
  uniform sampler2D uTerrainNormalMap;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    vec2 uv = vec2(vWorldPos.x + uReefDist, vWorldPos.y * 0.8 + vWorldPos.z) * 0.22;
    vec4 tex = texture2D(uTerrainNormalMap, uv);
    float crag = tex.a;

    // Dark wet volcanic basalt rock with subtle warm dawn sunlight
    vec3 basalt = mix(vec3(0.08, 0.10, 0.11), vec3(0.24, 0.23, 0.21), crag);
    float ndl = max(dot(N, L), 0.0);
    vec3 lit = basalt * (vec3(0.18, 0.24, 0.32) + uSunColor * ndl * 1.15);

    // Frothy whitewater surf collar wrapping the wet rock base at sea level!
    float collar = (1.0 - smoothstep(-0.15, 0.72, vWorldPos.y)) * (0.65 + 0.35 * sin(vWorldPos.x * 0.6 + uTime * 2.2));
    lit = mix(lit, vec3(0.95, 0.96, 0.98), clamp(collar * 0.85, 0.0, 1.0));

    float dist = length(cameraPosition - vWorldPos);
    float fog = 1.0 - exp(-pow(dist * 0.0022, 1.4));
    vec3 col = mix(lit, mix(uDeepColor * 1.5, uSunColor * 0.75, 0.45), clamp(fog, 0.0, 0.75));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class OceanSystem {
  public readonly group = new THREE.Group();
  private readonly waveGeometry: THREE.BufferGeometry;
  private readonly lipGeometry: THREE.BufferGeometry;
  private readonly waveMaterial: THREE.ShaderMaterial;
  private readonly reefGroup = new THREE.Group();
  private readonly reefMaterial: THREE.ShaderMaterial;

  private readonly posAttr: THREE.BufferAttribute;
  private readonly foamAttr: THREE.BufferAttribute;
  private readonly thinAttr: THREE.BufferAttribute;
  private readonly uTable: Float32Array;
  private readonly xTable: Float32Array;

  private readonly lipProfileSteps: number;
  private readonly lipPosAttr: THREE.BufferAttribute;
  private readonly lipFoamAttr: THREE.BufferAttribute;
  private readonly lipThinAttr: THREE.BufferAttribute;
  private readonly lipAlphaAttr: THREE.BufferAttribute;
  private readonly lipUnderAttr: THREE.BufferAttribute;
  private readonly lipVAttr: THREE.BufferAttribute;
  private readonly lipXTable: Float32Array;

  private readonly centerY = new Float32Array(LIP_SEGMENTS_V + 1);
  private readonly centerZ = new Float32Array(LIP_SEGMENTS_V + 1);
  private readonly centerThick = new Float32Array(LIP_SEGMENTS_V + 1);
  private readonly centerFoam = new Float32Array(LIP_SEGMENTS_V + 1);
  private readonly centerThin = new Float32Array(LIP_SEGMENTS_V + 1);
  private readonly centerVis = new Float32Array(LIP_SEGMENTS_V + 1);

  constructor(spot: SpotConfig, textures: ProceduralTexturePack) {
    // 1. High-density non-uniformly concentrated concave wave surface
    const vertsX = WAVE_SEGMENTS_X + 1;
    const vertsU = WAVE_SEGMENTS_U + 1;
    const totalVerts = vertsX * vertsU;

    this.xTable = new Float32Array(vertsX);
    for (let i = 0; i < vertsX; i++) {
      this.xTable[i] = mapIndexToX(i, WAVE_SEGMENTS_X, X_MIN, X_MAX);
    }

    this.uTable = new Float32Array(vertsU);
    for (let j = 0; j < vertsU; j++) {
      this.uTable[j] = mapIndexToU(j, WAVE_SEGMENTS_U);
    }

    const indices = new Uint32Array(WAVE_SEGMENTS_X * WAVE_SEGMENTS_U * 6);
    let ptr = 0;
    for (let j = 0; j < WAVE_SEGMENTS_U; j++) {
      for (let i = 0; i < WAVE_SEGMENTS_X; i++) {
        const a = j * vertsX + i;
        const b = a + 1;
        const c = (j + 1) * vertsX + i;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = d;
        indices[ptr++] = a;
        indices[ptr++] = d;
        indices[ptr++] = b;
      }
    }

    this.waveGeometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(totalVerts * 3), 3);
    this.foamAttr = new THREE.BufferAttribute(new Float32Array(totalVerts), 1);
    this.thinAttr = new THREE.BufferAttribute(new Float32Array(totalVerts), 1);
    this.waveGeometry.setAttribute('position', this.posAttr);
    this.waveGeometry.setAttribute('aFoam', this.foamAttr);
    this.waveGeometry.setAttribute('aThinness', this.thinAttr);
    this.waveGeometry.setIndex(new THREE.BufferAttribute(indices, 1));

    const sunDir = this.computeSunDir(spot);
    const commonUniforms = {
      uTime: { value: 0 },
      uReefDist: { value: 0 },
      uSunDir: { value: sunDir.clone() },
      uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
      uDeepColor: { value: new THREE.Color(spot.palette.deepWater) },
      uMidColor: { value: new THREE.Color(spot.palette.midWater) },
      uShallowGlow: { value: new THREE.Color(spot.palette.shallowGlow) },
      uLipSubsurface: { value: new THREE.Color(spot.palette.lipSubsurface) },
      uFoamColor: { value: new THREE.Color(spot.palette.foamColor) },
      uSkyHorizon: { value: new THREE.Color(spot.palette.skyHorizon) },
      uSkyZenith: { value: new THREE.Color(spot.palette.skyZenith) },
      uFogColor: { value: new THREE.Color(spot.palette.fogColor) },
      uFogDensity: { value: 0.00175 },
      uReefClarity: { value: spot.id === 'teahupoo' ? 0.96 : spot.id === 'uluwatu' ? 0.72 : 0.42 },
      uOceanNormalMap: { value: textures.oceanNormal },
      uDetailNormalMap: { value: textures.oceanDetailNormal },
      uFoamMap: { value: textures.foamLace },
    };

    this.waveMaterial = new THREE.ShaderMaterial({
      vertexShader: WAVE_VERTEX_SHADER,
      fragmentShader: WAVE_FRAGMENT_SHADER,
      uniforms: commonUniforms,
      side: THREE.FrontSide,
    });

    const waveMesh = new THREE.Mesh(this.waveGeometry, this.waveMaterial);
    waveMesh.frustumCulled = false;
    this.group.add(waveMesh);

    // 2. High-density Volumetric Thick Barrel Lip Arch (zero polygonal segments along curve!)
    const noseArcSegs = 3;
    this.lipProfileSteps = LIP_SEGMENTS_V * 2 + noseArcSegs + 1;
    const lX = LIP_SEGMENTS_X + 1;
    const lP = this.lipProfileSteps + 1;
    const lipVerts = lX * lP;

    this.lipXTable = new Float32Array(lX);
    for (let i = 0; i < lX; i++) {
      this.lipXTable[i] = mapIndexToX(i, LIP_SEGMENTS_X, -36, 66);
    }

    const lipIndices = new Uint32Array(LIP_SEGMENTS_X * this.lipProfileSteps * 6);
    let lPtr = 0;
    for (let j = 0; j < this.lipProfileSteps; j++) {
      for (let i = 0; i < LIP_SEGMENTS_X; i++) {
        const a = j * lX + i;
        const b = a + 1;
        const c = (j + 1) * lX + i;
        const d = c + 1;
        lipIndices[lPtr++] = a;
        lipIndices[lPtr++] = b;
        lipIndices[lPtr++] = d;
        lipIndices[lPtr++] = a;
        lipIndices[lPtr++] = d;
        lipIndices[lPtr++] = c;
      }
    }

    this.lipGeometry = new THREE.BufferGeometry();
    this.lipPosAttr = new THREE.BufferAttribute(new Float32Array(lipVerts * 3), 3);
    this.lipFoamAttr = new THREE.BufferAttribute(new Float32Array(lipVerts), 1);
    this.lipThinAttr = new THREE.BufferAttribute(new Float32Array(lipVerts), 1);
    this.lipAlphaAttr = new THREE.BufferAttribute(new Float32Array(lipVerts), 1);
    this.lipUnderAttr = new THREE.BufferAttribute(new Float32Array(lipVerts), 1);
    this.lipVAttr = new THREE.BufferAttribute(new Float32Array(lipVerts), 1);
    this.lipGeometry.setAttribute('position', this.lipPosAttr);
    this.lipGeometry.setAttribute('aFoam', this.lipFoamAttr);
    this.lipGeometry.setAttribute('aThinness', this.lipThinAttr);
    this.lipGeometry.setAttribute('aAlpha', this.lipAlphaAttr);
    this.lipGeometry.setAttribute('aUnder', this.lipUnderAttr);
    this.lipGeometry.setAttribute('aLipV', this.lipVAttr);
    this.lipGeometry.setIndex(new THREE.BufferAttribute(lipIndices, 1));

    const lipMaterial = new THREE.ShaderMaterial({
      vertexShader: LIP_VERTEX_SHADER,
      fragmentShader: LIP_FRAGMENT_SHADER,
      uniforms: commonUniforms,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: true,
    });
    const lipMesh = new THREE.Mesh(this.lipGeometry, lipMaterial);
    lipMesh.frustumCulled = false;
    lipMesh.renderOrder = 3;
    this.group.add(lipMesh);

    // 3. Endless surrounding ocean skirt (identical hardware-mipmapped normal maps = ZERO seam!)
    const skirtGeo = new THREE.PlaneGeometry(1500, 1500, 72, 72);
    skirtGeo.rotateX(-Math.PI / 2);
    const skirtMaterial = new THREE.ShaderMaterial({
      vertexShader: SKIRT_VERTEX_SHADER,
      fragmentShader: SKIRT_FRAGMENT_SHADER,
      uniforms: commonUniforms,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMaterial);
    skirtMesh.position.set(19, 0, 0);
    skirtMesh.frustumCulled = false;
    skirtMesh.renderOrder = 1;
    this.group.add(skirtMesh);

    // 4. Real 3D Instanced Shallow Coral Reef Bommies beneath the crystal trough!
    this.reefMaterial = new THREE.ShaderMaterial({
      vertexShader: REEF_VERTEX_SHADER,
      fragmentShader: REEF_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uReefDist: { value: 0 },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
        uShallowGlow: { value: new THREE.Color(spot.palette.shallowGlow) },
        uDeepColor: { value: new THREE.Color(spot.palette.deepWater) },
        uTerrainNormalMap: { value: textures.terrainNormal },
      },
    });
    this.buildShallowCoralReef();
    this.group.add(this.reefGroup);
  }

  private buildShallowCoralReef(): void {
    // Sculpt organic displaced dark basalt volcanic sea-stack / reef outcrop prototype
    const rockGeo = new THREE.IcosahedronGeometry(1.0, 1);
    const rp = rockGeo.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const vx = rp.getX(i);
      const vy = rp.getY(i);
      const vz = rp.getZ(i);
      const bump = 0.78 + 0.28 * Math.sin(vx * 3.7 + vz * 2.9) + 0.16 * Math.cos(vy * 5.2 - vx * 4.1);
      rp.setXYZ(i, vx * bump * 1.45, vy * bump * 0.92, vz * bump * 1.35);
    }
    rockGeo.computeVertexNormals();

    const count = 28;
    const instanced = new THREE.InstancedMesh(rockGeo, this.reefMaterial, count);
    instanced.frustumCulled = false;

    const dummy = new THREE.Object3D();
    let seed = 8821;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      // Dramatic dark basalt reef outcrops & sea stacks along the outer left lagoon shoals!
      const rx = -50 + rand() * 190;
      const rz = -95 - rand() * 85;
      const sx = 2.4 + rand() * 5.2;
      const sy = 1.4 + rand() * 5.5;
      const sz = 2.2 + rand() * 4.8;

      dummy.position.set(rx, sy * 0.25 - 0.5, rz);
      dummy.rotation.set((rand() - 0.5) * 0.2, rand() * Math.PI * 2, (rand() - 0.5) * 0.2);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    this.reefGroup.add(instanced);
  }

  private computeSunDir(spot: SpotConfig): THREE.Vector3 {
    const elev = THREE.MathUtils.degToRad(spot.palette.sunElevationDeg);
    const azim = THREE.MathUtils.degToRad(spot.palette.sunAzimuthDeg);
    return new THREE.Vector3(
      Math.cos(elev) * Math.sin(azim),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(azim)
    ).normalize();
  }

  public applySpot(spot: SpotConfig): void {
    const sunDir = this.computeSunDir(spot);
    const u = this.waveMaterial.uniforms;
    u.uSunDir.value.copy(sunDir);
    u.uSunColor.value.set(spot.palette.sunColor);
    u.uDeepColor.value.set(spot.palette.deepWater);
    u.uMidColor.value.set(spot.palette.midWater);
    u.uShallowGlow.value.set(spot.palette.shallowGlow);
    u.uLipSubsurface.value.set(spot.palette.lipSubsurface);
    u.uFoamColor.value.set(spot.palette.foamColor);
    u.uSkyHorizon.value.set(spot.palette.skyHorizon);
    u.uSkyZenith.value.set(spot.palette.skyZenith);
    u.uFogColor.value.set(spot.palette.fogColor);
    u.uReefClarity.value = spot.id === 'teahupoo' ? 0.96 : spot.id === 'uluwatu' ? 0.72 : 0.42;

    const ru = this.reefMaterial.uniforms;
    ru.uSunDir.value.copy(sunDir);
    ru.uSunColor.value.set(spot.palette.sunColor);
    ru.uShallowGlow.value.set(spot.palette.shallowGlow);
    ru.uDeepColor.value.set(spot.palette.deepWater);
    this.reefGroup.visible = spot.id !== 'trestles';
  }

  public update(waveField: WaveField, time: number): void {
    const vertsX = WAVE_SEGMENTS_X + 1;
    const vertsU = WAVE_SEGMENTS_U + 1;
    const pos = this.posAttr.array as Float32Array;
    const foam = this.foamAttr.array as Float32Array;
    const thin = this.thinAttr.array as Float32Array;

    for (let j = 0; j < vertsU; j++) {
      const uVal = this.uTable[j];
      for (let i = 0; i < vertsX; i++) {
        const xVal = this.xTable[i];
        const sample = waveField.evaluatePoint(xVal, uVal, time);
        const idx = j * vertsX + i;
        pos[idx * 3] = sample.x;
        pos[idx * 3 + 1] = sample.y;
        pos[idx * 3 + 2] = sample.z;
        foam[idx] = sample.foam;
        thin[idx] = sample.thinness;
      }
    }

    this.posAttr.needsUpdate = true;
    this.foamAttr.needsUpdate = true;
    this.thinAttr.needsUpdate = true;
    this.waveGeometry.computeVertexNormals();

    const lX = LIP_SEGMENTS_X + 1;
    const lPos = this.lipPosAttr.array as Float32Array;
    const lFoam = this.lipFoamAttr.array as Float32Array;
    const lThin = this.lipThinAttr.array as Float32Array;
    const lAlpha = this.lipAlphaAttr.array as Float32Array;
    const lUnder = this.lipUnderAttr.array as Float32Array;
    const lVAttr = this.lipVAttr.array as Float32Array;

    const writeLipVert = (
      profileRow: number,
      i: number,
      x: number,
      y: number,
      z: number,
      f: number,
      th: number,
      al: number,
      under: number,
      vParam: number
    ) => {
      const idx = profileRow * lX + i;
      lPos[idx * 3] = x;
      lPos[idx * 3 + 1] = y;
      lPos[idx * 3 + 2] = z;
      lFoam[idx] = f;
      lThin[idx] = th;
      lAlpha[idx] = al;
      lUnder[idx] = under;
      lVAttr[idx] = vParam;
    };

    for (let i = 0; i < lX; i++) {
      const xVal = this.lipXTable[i];

      for (let k = 0; k <= LIP_SEGMENTS_V; k++) {
        const vVal = k / LIP_SEGMENTS_V;
        const s = waveField.evaluateLipArch(xVal, vVal, time);
        this.centerY[k] = s.y;
        this.centerZ[k] = s.z;
        this.centerThick[k] = s.thickness;
        this.centerFoam[k] = s.foam;
        this.centerThin[k] = s.thinness;
        this.centerVis[k] = s.visible;
      }

      for (let k = 0; k <= LIP_SEGMENTS_V; k++) {
        const prev = Math.max(0, k - 1);
        const next = Math.min(LIP_SEGMENTS_V, k + 1);
        const ty = this.centerY[next] - this.centerY[prev];
        const tz = this.centerZ[next] - this.centerZ[prev];
        const len = Math.hypot(ty, tz) || 1;
        const ny = -tz / len;
        const nz = ty / len;

        const vVal = k / LIP_SEGMENTS_V;
        const halfT = this.centerThick[k] * 0.5;
        const weld = Math.min(1, vVal * 4.5);
        const off = halfT * weld;

        const vis = this.centerVis[k];
        const tipFeather = 1 - Math.max(0, (vVal - 0.9) / 0.1) * 0.35;

        writeLipVert(
          k,
          i,
          xVal,
          this.centerY[k] + ny * off,
          this.centerZ[k] + nz * off,
          this.centerFoam[k],
          this.centerThin[k] * 0.9,
          vis * tipFeather,
          0.0,
          vVal
        );

        const innerRow = this.lipProfileSteps - k;
        writeLipVert(
          innerRow,
          i,
          xVal,
          this.centerY[k] - ny * off,
          this.centerZ[k] - nz * off,
          this.centerFoam[k] * 0.72,
          Math.min(1, this.centerThin[k] * 1.15),
          vis * tipFeather,
          1.0,
          vVal
        );
      }

      const tipIdx = LIP_SEGMENTS_V;
      const ty = this.centerY[tipIdx] - this.centerY[tipIdx - 1];
      const tz = this.centerZ[tipIdx] - this.centerZ[tipIdx - 1];
      const len = Math.hypot(ty, tz) || 1;
      const dirY = ty / len;
      const dirZ = tz / len;
      const ny = -dirZ;
      const nz = dirY;
      const halfT = this.centerThick[tipIdx] * 0.5;
      const vis = this.centerVis[tipIdx];

      for (let arc = 1; arc <= 3; arc++) {
        const theta = (arc / 4) * Math.PI;
        const cosA = Math.cos(theta);
        const sinA = Math.sin(theta);
        const py = this.centerY[tipIdx] + (ny * cosA + dirY * sinA * 1.15) * halfT;
        const pz = this.centerZ[tipIdx] + (nz * cosA + dirZ * sinA * 1.15) * halfT;
        writeLipVert(
          LIP_SEGMENTS_V + arc,
          i,
          xVal,
          py,
          pz,
          Math.min(1, this.centerFoam[tipIdx] + 0.12),
          1.0,
          vis * 0.78,
          arc >= 2 ? 0.65 : 0.25,
          1.0
        );
      }
    }

    this.lipPosAttr.needsUpdate = true;
    this.lipFoamAttr.needsUpdate = true;
    this.lipThinAttr.needsUpdate = true;
    this.lipAlphaAttr.needsUpdate = true;
    this.lipUnderAttr.needsUpdate = true;
    this.lipVAttr.needsUpdate = true;
    this.lipGeometry.computeVertexNormals();

    this.waveMaterial.uniforms.uTime.value = time;
    this.waveMaterial.uniforms.uReefDist.value = waveField.reefDistance;
    this.reefMaterial.uniforms.uTime.value = time;
    this.reefMaterial.uniforms.uReefDist.value = waveField.reefDistance;
    // Scroll the 3D coral reef smoothly beneath the trough!
    const reefWrap = 70;
    this.reefGroup.position.x = -((waveField.reefDistance) % reefWrap) + reefWrap * 0.35;
  }
}
