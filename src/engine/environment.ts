import * as THREE from 'three';
import type { SpotConfig } from '../types';

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = rot * p * 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, 0.0, 1.0);
    vec3 L = normalize(uSunDir);

    // Rich Rayleigh atmospheric sky gradient with luminous tropical horizon haze
    vec3 sky = mix(uHorizon, uZenith, pow(elev, 0.48));
    float horizonBand = pow(1.0 - elev, 6.0);
    sky = mix(sky, mix(uHorizon, uSunColor, 0.25) * 1.06, horizonBand * 0.62);

    // Subtle underwater-sky blend below horizon for clean PMREM reflections
    if (dir.y < 0.0) {
      sky = mix(uHorizon * 0.88, uZenith * 0.35, clamp(-dir.y * 2.5, 0.0, 1.0));
    }

    // Mie forward scattering solar aura + HDR sun disc
    float sunDot = max(dot(dir, L), 0.0);
    float mieWide = pow(sunDot, 5.0) * 0.34;
    float mieTight = pow(sunDot, 36.0) * 0.68;
    float sunCorona = pow(sunDot, 260.0) * 1.4;
    float sunDisc = smoothstep(0.9986, 0.9995, sunDot) * 6.0;
    sky += uSunColor * (mieWide + mieTight + sunCorona + sunDisc);

    // Multi-layered volumetric-feel tropical cumulus clouds + high wispy cirrus
    if (dir.y > 0.01) {
      // High wispy trade-wind cirrus streaks
      vec2 cirrusUv = dir.xz / (dir.y + 0.32) * 1.9 + vec2(uTime * 0.004, 0.0);
      float cirrus = fbm(vec2(cirrusUv.x * 2.4, cirrusUv.y * 0.65));
      float cirrusMask = smoothstep(0.56, 0.84, cirrus) * smoothstep(0.05, 0.35, dir.y) * (1.0 - smoothstep(0.68, 0.96, dir.y));
      sky = mix(sky, mix(vec3(0.95, 0.98, 1.0), uSunColor * 1.15, pow(sunDot, 2.0)), cirrusMask * 0.26);

      // Billowing 3D-lit tropical cumulus deck (sampling offset toward sun for self-shadowing!)
      vec2 cloudUv = dir.xz / (dir.y + 0.16) * 1.08 + vec2(uTime * 0.007, -uTime * 0.0025);
      float cBase = fbm(cloudUv);
      float cDetail = fbm(cloudUv * 2.45 + vec2(2.7, -1.9));
      float density = cBase * 0.72 + cDetail * 0.28;

      // Directional light marching offset toward sun for crisp silver-lining cloud rims!
      vec2 sunStep = L.xz * 0.095;
      float cSunSample = fbm(cloudUv + sunStep) * 0.72 + fbm((cloudUv + sunStep) * 2.45 + vec2(2.7, -1.9)) * 0.28;
      float selfLit = clamp((density - cSunSample) * 2.8 + 0.52, 0.0, 1.0);

      float cloudMask =
        smoothstep(0.47, 0.77, density) *
        smoothstep(0.015, 0.14, dir.y) *
        (1.0 - smoothstep(0.60, 0.92, dir.y));

      // Silver lining bright boost near sun
      float silverLining = pow(sunDot, 5.0) * (1.0 - smoothstep(0.55, 0.85, density)) * 0.95;

      vec3 cloudShadow = mix(uZenith * 0.62, uHorizon * 0.82, 0.58);
      vec3 cloudLit = mix(vec3(0.98, 0.99, 1.0), uSunColor * 1.22, 0.35 + 0.5 * pow(sunDot, 1.8));
      vec3 cloudCol = mix(cloudShadow, cloudLit, clamp(selfLit * 0.88 + 0.12, 0.0, 1.0));
      cloudCol += uSunColor * silverLining;

      // Blend distant horizon clouds softly into atmospheric mist
      float horizFade = smoothstep(0.01, 0.12, dir.y);
      sky = mix(sky, cloudCol, cloudMask * 0.78 * horizFade);
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

/**
 * High-detail procedural coastal mountain & tropical volcanic massif shader:
 * - Multi-octave weathered basalt/limestone rock micro-normal perturbation (zero plastic flatness!)
 * - Dense tropical rainforest canopy on slopes & ridges
 * - Silvery cascading mountain waterfalls in steep Tahitian ravines
 * - Low tropical clouds/mist hugging high peaks + physically-inspired aerial perspective!
 */
const COAST_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vRidge;
  attribute float aRidge;
  void main() {
    vRidge = aRidge;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const COAST_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uRockColor;
  uniform vec3 uRockDark;
  uniform vec3 uFoliageColor;
  uniform vec3 uFoliageLight;
  uniform vec3 uSandColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyZenith;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uIsTahiti;
  uniform float uTime;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vRidge;

  float hash21(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 noised(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 du = 6.0 * f * (1.0 - f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return vec3(
      a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
      du * vec2((b - a) + (a - b - c + d) * u.y, (c - a) + (a - b - c + d) * u.x)
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * noised(p).x;
      p = r * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 geomN = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // Analytic micro-normal bump for jagged basalt cliffs & bumpy rainforest canopy!
    vec3 nMacro = noised(vec2(vWorldPos.x * 0.055, vWorldPos.y * 0.085));
    vec3 nFine = noised(vec2(vWorldPos.x * 0.22, vWorldPos.y * 0.28 + vWorldPos.z * 0.14));
    float detailFade = 1.0 / (1.0 + dist * dist * 0.000018);
    vec3 bump = vec3(nMacro.y * 0.42 + nFine.y * 0.22, 0.0, nMacro.z * 0.35 + nFine.z * 0.18) * detailFade;
    vec3 N = normalize(geomN + bump * 0.55);

    float NdotL = max(dot(N, L), 0.0);

    // Layered weathered volcanic/limestone rock strata
    float warp = fbm(vWorldPos.xz * 0.025) * 9.0;
    float strata = sin((vWorldPos.y + warp) * 0.28) * 0.35 + 0.5;
    float crag = fbm(vec2(vWorldPos.x * 0.08, vWorldPos.y * 0.14));
    vec3 rock = mix(uRockDark, uRockColor, clamp(strata * 0.35 + crag * 0.5 + nFine.x * 0.15, 0.0, 1.0));

    // Lush emerald tropical rainforest / coastal vegetation clinging to ridges and mid-slopes!
    float canopy = fbm(vWorldPos.xz * 0.16 + vec2(vWorldPos.y * 0.05));
    float slopeAllow = uIsTahiti > 0.5 ? smoothstep(0.18, 0.62, geomN.y + (canopy - 0.45) * 0.35) : smoothstep(0.42, 0.76, geomN.y + (crag - 0.5) * 0.2);
    float aboveShore = smoothstep(2.2, 10.5, vWorldPos.y);
    float foliageMask = slopeAllow * aboveShore;

    vec3 jungle = mix(uFoliageColor, uFoliageLight, clamp(canopy * 0.85 + vRidge * 0.35, 0.0, 1.0));
    vec3 albedo = mix(rock, jungle, foliageMask);

    // Warm sandy / coral shoreline & whitewater coastal surf line at water level!
    float shoreMask = 1.0 - smoothstep(0.4, 5.2, vWorldPos.y);
    albedo = mix(albedo, uSandColor, shoreMask * 0.78);
    float surfEdge = (1.0 - smoothstep(-0.3, 1.4, vWorldPos.y)) * (0.65 + 0.35 * sin(vWorldPos.x * 0.14 + uTime * 1.4));
    albedo = mix(albedo, vec3(0.95, 0.99, 1.0), surfEdge * 0.82);

    // Iconic silvery Tahitian cliff waterfalls cascading down steep basalt valleys!
    if (uIsTahiti > 0.5) {
      float ravine = smoothstep(0.32, 0.04, abs(sin(vWorldPos.x * 0.031 + 0.8))) * (1.0 - smoothstep(0.45, 0.72, geomN.y));
      float fallLine = smoothstep(0.76, 0.92, noised(vec2(vWorldPos.x * 0.38, vWorldPos.y * 0.03 + uTime * 0.55)).x);
      float waterfall = ravine * fallLine * smoothstep(14.0, 35.0, vWorldPos.y) * (1.0 - smoothstep(115.0, 155.0, vWorldPos.y));
      albedo = mix(albedo, vec3(0.92, 0.98, 1.0), waterfall * 0.85);
    }

    // Hemisphere + directional sunlight + dramatic deep valley occlusion!
    float ao = clamp(0.28 + 0.72 * smoothstep(0.0, 52.0, vWorldPos.y) * (0.55 + 0.45 * vRidge), 0.24, 1.0);
    vec3 skyAmb = mix(uFogColor * 0.24, uSkyZenith * 0.36, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
    vec3 lit = albedo * (skyAmb * ao + uSunColor * pow(NdotL, 1.05) * 1.18);

    // Subtle warm sunlit rim scattering on serrated ridge crests
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2) * max(dot(V, -L), 0.0);
    lit += uSunColor * rim * 0.14;

    // Wispy tropical rainforest cloud-mist drifting mid-slope across high Tahitian peaks!
    if (uIsTahiti > 0.5) {
      float peakMistNoise = fbm(vec2(vWorldPos.x * 0.014 + uTime * 0.01, vWorldPos.y * 0.026));
      float mistBand = smoothstep(82.0, 155.0, vWorldPos.y) * smoothstep(0.46, 0.80, peakMistNoise);
      lit = mix(lit, mix(vec3(0.92, 0.96, 0.99), uFogColor, 0.42), mistBand * 0.46);
    }

    // Restrained aerial perspective preserving deep velvety emerald mountain silhouettes!
    float heightAtten = exp(-max(0.0, vWorldPos.y) * 0.0075);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity * (0.52 + 0.38 * heightAtten), 1.42));
    float sunInScatter = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 hazeCol = mix(uFogColor, uSunColor * 0.95, sunInScatter * 0.22);
    vec3 col = mix(lit, hazeCol, clamp(fogFactor, 0.0, 0.62));

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Deterministic hash for terrain erosion ridges
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function vnoise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function ridgedFbm(x: number, y: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(vnoise2(x * freq, y * freq) * 2 - 1);
    const r = n * n * weight;
    weight = Math.min(1, Math.max(0.15, r * 1.65));
    sum += r * amp;
    const nx = x * 0.8 + y * 0.6;
    const ny = -x * 0.6 + y * 0.8;
    x = nx;
    y = ny;
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum;
}

interface FloatingBoat {
  mesh: THREE.Group;
  baseX: number;
  baseZ: number;
  phase: number;
  baseYaw: number;
}

export class SurfEnvironment {
  public readonly group = new THREE.Group();
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly coastMaterial: THREE.ShaderMaterial;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly bounceLight: THREE.DirectionalLight;
  private readonly coastGroup = new THREE.Group();
  private readonly channelPropsGroup = new THREE.Group();
  private readonly boats: FloatingBoat[] = [];
  private currentEnv: SpotConfig['environment'] | null = null;
  private pmremEnvTarget: THREE.WebGLRenderTarget | null = null;

  constructor(spot: SpotConfig) {
    const skyGeo = new THREE.SphereGeometry(680, 48, 32);
    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: {
        uZenith: { value: new THREE.Color(spot.palette.skyZenith) },
        uHorizon: { value: new THREE.Color(spot.palette.skyHorizon) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.8) },
        uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
        uTime: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.group.add(new THREE.Mesh(skyGeo, this.skyMaterial));

    this.coastMaterial = new THREE.ShaderMaterial({
      vertexShader: COAST_VERTEX_SHADER,
      fragmentShader: COAST_FRAGMENT_SHADER,
      uniforms: {
        uRockColor: { value: new THREE.Color('#5a6760') },
        uRockDark: { value: new THREE.Color('#25302c') },
        uFoliageColor: { value: new THREE.Color('#144a2a') },
        uFoliageLight: { value: new THREE.Color('#327a3d') },
        uSandColor: { value: new THREE.Color('#d8cca8') },
        uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.8) },
        uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
        uSkyZenith: { value: new THREE.Color(spot.palette.skyZenith) },
        uFogColor: { value: new THREE.Color(spot.palette.fogColor) },
        uFogDensity: { value: 0.0017 },
        uIsTahiti: { value: 1.0 },
        uTime: { value: 0 },
      },
    });

    // Crisp tropical sun key light
    this.sunLight = new THREE.DirectionalLight(spot.palette.sunColor, 3.1);
    this.group.add(this.sunLight);

    // Rich sky-to-turquoise hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(
      spot.palette.skyHorizon,
      spot.palette.shallowGlow,
      1.35
    );
    this.group.add(this.hemiLight);

    // Upward reef-turquoise bounce light (illuminates surfer & board underside in the barrel!)
    this.bounceLight = new THREE.DirectionalLight(spot.palette.shallowGlow, 0.95);
    this.bounceLight.position.set(-15, -45, -25);
    this.group.add(this.bounceLight);

    this.group.add(this.coastGroup);
    this.group.add(this.channelPropsGroup);
    this.applySpot(spot);
  }

  /**
   * Generates a real-time HDR PMREM environment map from our procedural sky dome
   * so PBR fiberglass surfboards, wet surfer gear, and channel boats reflect the real sky & sun!
   */
  public buildEnvironmentMap(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), this.skyMaterial);
    envScene.add(envSky);

    if (this.pmremEnvTarget) {
      this.pmremEnvTarget.dispose();
    }
    this.pmremEnvTarget = pmrem.fromScene(envScene, 0.02);
    scene.environment = this.pmremEnvTarget.texture;
    pmrem.dispose();
  }

  public applySpot(spot: SpotConfig): void {
    const elev = THREE.MathUtils.degToRad(spot.palette.sunElevationDeg);
    const azim = THREE.MathUtils.degToRad(spot.palette.sunAzimuthDeg);
    const sunDir = new THREE.Vector3(
      Math.cos(elev) * Math.sin(azim),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(azim)
    ).normalize();

    this.skyMaterial.uniforms.uZenith.value.set(spot.palette.skyZenith);
    this.skyMaterial.uniforms.uHorizon.value.set(spot.palette.skyHorizon);
    this.skyMaterial.uniforms.uSunDir.value.copy(sunDir);
    this.skyMaterial.uniforms.uSunColor.value.set(spot.palette.sunColor);

    this.coastMaterial.uniforms.uSunDir.value.copy(sunDir);
    this.coastMaterial.uniforms.uSunColor.value.set(spot.palette.sunColor);
    this.coastMaterial.uniforms.uSkyZenith.value.set(spot.palette.skyZenith);
    this.coastMaterial.uniforms.uFogColor.value.set(spot.palette.fogColor);
    this.coastMaterial.uniforms.uIsTahiti.value = spot.environment === 'teahupoo' ? 1.0 : 0.0;

    if (spot.environment === 'uluwatu') {
      this.coastMaterial.uniforms.uRockColor.value.set('#d2b793');
      this.coastMaterial.uniforms.uRockDark.value.set('#6e5842');
      this.coastMaterial.uniforms.uFoliageColor.value.set('#224b27');
      this.coastMaterial.uniforms.uFoliageLight.value.set('#447539');
      this.coastMaterial.uniforms.uSandColor.value.set('#e0cfa9');
    } else if (spot.environment === 'trestles') {
      this.coastMaterial.uniforms.uRockColor.value.set('#c4a984');
      this.coastMaterial.uniforms.uRockDark.value.set('#75624a');
      this.coastMaterial.uniforms.uFoliageColor.value.set('#455e36');
      this.coastMaterial.uniforms.uFoliageLight.value.set('#6e824d');
      this.coastMaterial.uniforms.uSandColor.value.set('#d4c39e');
    } else {
      // Teahupo'o: deep velvety tropical emerald rainforest draped over dark basalt volcanic spires
      this.coastMaterial.uniforms.uRockColor.value.set('#37453f');
      this.coastMaterial.uniforms.uRockDark.value.set('#141e1b');
      this.coastMaterial.uniforms.uFoliageColor.value.set('#0b331b');
      this.coastMaterial.uniforms.uFoliageLight.value.set('#225c2d');
      this.coastMaterial.uniforms.uSandColor.value.set('#b8a986');
    }

    this.sunLight.position.copy(sunDir).multiplyScalar(140);
    this.sunLight.color.set(spot.palette.sunColor);
    this.hemiLight.color.set(spot.palette.skyHorizon);
    this.hemiLight.groundColor.set(spot.palette.shallowGlow);
    this.bounceLight.color.set(spot.palette.shallowGlow);

    if (this.currentEnv !== spot.environment) {
      this.currentEnv = spot.environment;
      this.rebuildCoastline(spot.environment);
      this.rebuildChannelProps(spot.environment);
    }
  }

  private clearGroup(g: THREE.Group): void {
    while (g.children.length > 0) {
      g.remove(g.children[0]);
    }
  }

  /**
   * Builds a photorealistic multi-layered eroded volcanic mountain / cliff coastline
   * with zero cartoon primitives!
   */
  private rebuildCoastline(env: SpotConfig['environment']): void {
    this.clearGroup(this.coastGroup);

    const width = 1280;
    const depth = 300;
    const segX = 180;
    const segZ = 44;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const ridgeAttr = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i); // -depth/2 (inland) .. +depth/2 (waterfront edge)
      const inland = THREE.MathUtils.clamp((depth * 0.5 - vz) / depth, 0, 1);

      const endFade =
        THREE.MathUtils.smoothstep(vx, -width * 0.49, -width * 0.34) *
        (1 - THREE.MathUtils.smoothstep(vx, width * 0.34, width * 0.49));

      const r1 = ridgedFbm(vx * 0.0068 + 2.4, vz * 0.009 + 1.1, 4);
      const r2 = ridgedFbm(vx * 0.018 - 1.5, vz * 0.022 + 3.8, 3);
      ridgeAttr[i] = THREE.MathUtils.clamp(r1 * 0.72 + r2 * 0.28, 0, 1);

      let h = 0;
      if (env === 'teahupoo') {
        // Broad overlapping Taiarapu Peninsula emerald volcanic massif + lush forested foothills!
        const foothills = THREE.MathUtils.smoothstep(inland, 0.03, 0.22) * (18 + r2 * 16);
        const massifRise = Math.pow(THREE.MathUtils.smoothstep(inland, 0.14, 0.88), 0.95);
        const spireShape = Math.pow(r1, 1.15) * 195 + r2 * 52;
        const bayCarve = 0.62 + 0.38 * Math.sin(vx * 0.011 + 0.6);
        h = foothills + massifRise * spireShape * bayCarve;
      } else if (env === 'uluwatu') {
        const cliffWall = THREE.MathUtils.smoothstep(inland, 0.05, 0.18);
        const plateau = 46 + (r1 - 0.4) * 28 + (r2 - 0.5) * 10;
        h = cliffWall * plateau;
      } else {
        const bluffRise = THREE.MathUtils.smoothstep(inland, 0.14, 0.68);
        h = bluffRise * (24 + r1 * 32 + r2 * 8);
      }

      pos.setY(i, Math.max(-2.5, h * endFade - 1.4));
    }

    geo.setAttribute('aRidge', new THREE.BufferAttribute(ridgeAttr, 1));
    geo.computeVertexNormals();
    const terrain = new THREE.Mesh(geo, this.coastMaterial);
    terrain.position.set(35, 0, env === 'teahupoo' ? -335 : -245);
    this.coastGroup.add(terrain);

    // Iconic Pura Luhur Uluwatu tiered Balinese cliff temple
    if (env === 'uluwatu') {
      const templeGroup = new THREE.Group();
      const templeMat = new THREE.MeshStandardMaterial({ color: '#271e18', roughness: 0.88 });
      templeGroup.position.set(-24, 46, -198);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 7), templeMat);
      plinth.position.y = -2;
      templeGroup.add(plinth);
      for (let tier = 0; tier < 4; tier++) {
        const size = 5.0 - tier * 0.95;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(size, 2.1, 4), templeMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = tier * 1.9 + 1.0;
        templeGroup.add(roof);
      }
      this.coastGroup.add(templeGroup);
    }
  }

  /**
   * Distant Teahupo'o channel spectator boats & WSL stilt judging tower
   * realistically scaled & weathered in the deep pass!
   */
  private rebuildChannelProps(env: SpotConfig['environment']): void {
    this.clearGroup(this.channelPropsGroup);
    this.boats.length = 0;

    if (env !== 'teahupoo') return;

    const hullOffWhite = new THREE.MeshStandardMaterial({
      color: '#cfd6dc',
      roughness: 0.35,
      metalness: 0.05,
    });
    const hullNavy = new THREE.MeshStandardMaterial({ color: '#102f4d', roughness: 0.4 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#0c1822',
      roughness: 0.12,
      metalness: 0.35,
    });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#9eb0be', roughness: 0.78 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#8a98a3', metalness: 0.65, roughness: 0.35 });

    const createChannelBoat = (scale: number): THREE.Group => {
      const boat = new THREE.Group();

      const hull = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.15, 2.3), hullOffWhite);
      hull.position.y = 0.42;
      boat.add(hull);

      const bowGeo = new THREE.ConeGeometry(1.6, 2.4, 4);
      bowGeo.rotateZ(-Math.PI / 2);
      bowGeo.rotateX(Math.PI / 4);
      bowGeo.scale(1, 0.52, 1.0);
      const bow = new THREE.Mesh(bowGeo, hullOffWhite);
      bow.position.set(4.3, 0.46, 0);
      boat.add(bow);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.38, 2.36), hullNavy);
      stripe.position.y = 0.16;
      boat.add(stripe);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.15, 1.7), hullOffWhite);
      cabin.position.set(0.2, 1.4, 0);
      boat.add(cabin);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.75, 1.62), glassMat);
      windshield.position.set(1.28, 1.52, 0);
      windshield.rotation.z = -0.35;
      boat.add(windshield);

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 1.95), canopyMat);
      canopy.position.set(-0.2, 2.38, 0);
      boat.add(canopy);

      const postGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.25, 6);
      for (const [px, pz] of [
        [-1.5, 0.85],
        [-1.5, -0.85],
        [1.1, 0.85],
        [1.1, -0.85],
      ]) {
        const post = new THREE.Mesh(postGeo, railMat);
        post.position.set(px, 1.72, pz);
        boat.add(post);
      }

      boat.scale.setScalar(scale);
      return boat;
    };

    // Realistically scaled boats further out in the deep Teahupo'o pass
    const boatSpecs: [number, number, number, number][] = [
      [58, -54, 0.76, 2.65],
      [78, -68, 0.92, 2.35],
      [44, -74, 0.72, 2.85],
      [98, -58, 0.88, 2.15],
      [72, -92, 1.0, 2.45],
    ];

    for (let i = 0; i < boatSpecs.length; i++) {
      const [bx, bz, scale, yaw] = boatSpecs[i];
      const mesh = createChannelBoat(scale);
      mesh.position.set(bx, 0, bz);
      mesh.rotation.y = yaw;
      this.channelPropsGroup.add(mesh);
      this.boats.push({
        mesh,
        baseX: bx,
        baseZ: bz,
        phase: i * 1.37,
        baseYaw: yaw,
      });
    }

    // Iconic Teahupo'o WSL Stilt Judging Tower in the lagoon channel
    const tower = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: '#9c8f78', roughness: 0.82 });
    const pilingsMat = new THREE.MeshStandardMaterial({ color: '#454e54', roughness: 0.75, metalness: 0.35 });
    const pilingGeo = new THREE.CylinderGeometry(0.2, 0.24, 11, 8);
    for (const [px, pz] of [
      [-2.6, -2.6],
      [2.6, -2.6],
      [-2.6, 2.6],
      [2.6, 2.6],
    ]) {
      const p = new THREE.Mesh(pilingGeo, pilingsMat);
      p.position.set(px, 4.0, pz);
      tower.add(p);
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.4, 6.6), woodMat);
    deck.position.y = 8.0;
    tower.add(deck);
    const booth = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.9, 5.0), hullOffWhite);
    booth.position.y = 9.7;
    tower.add(booth);
    const boothGlass = new THREE.Mesh(new THREE.BoxGeometry(5.32, 1.25, 5.12), glassMat);
    boothGlass.position.y = 10.1;
    tower.add(boothGlass);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.28, 6.3), canopyMat);
    roof.position.y = 11.4;
    tower.add(roof);

    tower.position.set(106, 0, -112);
    this.channelPropsGroup.add(tower);
  }

  public update(reefDistance: number, time: number): void {
    this.skyMaterial.uniforms.uTime.value = time;
    this.coastMaterial.uniforms.uTime.value = time;

    // Subtle parallax drift along distant headland & mountain range
    const coastWrap = 420;
    const coastOffset = -((reefDistance * 0.16) % coastWrap) + coastWrap * 0.38;
    this.coastGroup.position.x = coastOffset;

    // Gentle swell bobbing on Teahupo'o channel boats!
    for (const b of this.boats) {
      const swell = Math.sin(time * 1.45 + b.phase);
      const roll = Math.cos(time * 1.25 + b.phase * 1.3);
      b.mesh.position.y = -0.15 + swell * 0.28;
      b.mesh.rotation.x = roll * 0.065;
      b.mesh.rotation.z = swell * 0.045;
      b.mesh.rotation.y = b.baseYaw + Math.sin(time * 0.35 + b.phase) * 0.06;
    }
  }

  public dispose(): void {
    if (this.pmremEnvTarget) {
      this.pmremEnvTarget.dispose();
      this.pmremEnvTarget = null;
    }
  }
}
