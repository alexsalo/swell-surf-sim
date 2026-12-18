import * as THREE from 'three';
import type { SpotConfig } from '../types';
import type { ProceduralTexturePack } from './proceduralTextures';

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
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, 0.0, 1.0);
    vec3 L = normalize(uSunDir);
    float sunDot = max(dot(dir, L), 0.0);

    // Cinematic two-temperature Dawn Patrol / Golden Hour atmospheric gradient:
    // Deep moody indigo-cobalt zenith sweeping down into warm coral-amber sunrise horizon!
    vec3 midSky = mix(uHorizon, uZenith, 0.42);
    vec3 sky = mix(uHorizon, midSky, smoothstep(0.0, 0.24, elev));
    sky = mix(sky, uZenith, smoothstep(0.18, 0.82, elev));

    // Warm horizon alpenglow band strongest toward the solar azimuth
    float horizonBand = pow(1.0 - elev, 5.2);
    vec3 alpenglow = mix(uHorizon, uSunColor * 1.18, 0.42 + 0.42 * pow(sunDot, 1.8));
    sky = mix(sky, alpenglow, horizonBand * 0.72);

    if (dir.y < 0.0) {
      sky = mix(uHorizon * 0.78, uZenith * 0.30, clamp(-dir.y * 2.5, 0.0, 1.0));
    }

    // Mie forward scattering solar aura + crisp HDR sun disc
    float mieWide = pow(sunDot, 5.0) * 0.42;
    float mieTight = pow(sunDot, 38.0) * 0.82;
    float sunCorona = pow(sunDot, 240.0) * 1.65;
    float sunDisc = smoothstep(0.9986, 0.9995, sunDot) * 6.5;
    sky += uSunColor * (mieWide + mieTight + sunCorona + sunDisc);

    // Dramatic 3D-lit brooding cumulus & high cirrus catching warm sunrise coral-gold rims!
    if (dir.y > 0.01) {
      vec2 cirrusUv = dir.xz / (dir.y + 0.30) * 1.85 + vec2(uTime * 0.004, 0.0);
      float cirrus = fbm(vec2(cirrusUv.x * 2.4, cirrusUv.y * 0.65));
      float cirrusMask = smoothstep(0.54, 0.84, cirrus) * smoothstep(0.05, 0.34, dir.y) * (1.0 - smoothstep(0.68, 0.96, dir.y));
      vec3 cirrusCol = mix(uHorizon * 1.08, uSunColor * 1.25, 0.35 + 0.55 * pow(sunDot, 1.6));
      sky = mix(sky, cirrusCol, cirrusMask * 0.32);

      vec2 cloudUv = dir.xz / (dir.y + 0.16) * 1.06 + vec2(uTime * 0.006, -uTime * 0.002);
      float cBase = fbm(cloudUv);
      float cDetail = fbm(cloudUv * 2.45 + vec2(2.7, -1.9));
      float density = cBase * 0.70 + cDetail * 0.30;

      // Light-marching step toward low dawn sun for high-contrast moody cloud bases & fiery warm rims!
      vec2 sunStep = L.xz * 0.11;
      float cSunSample = fbm(cloudUv + sunStep) * 0.70 + fbm((cloudUv + sunStep) * 2.45 + vec2(2.7, -1.9)) * 0.30;
      float selfLit = clamp((density - cSunSample) * 3.2 + 0.46, 0.0, 1.0);

      float cloudMask =
        smoothstep(0.45, 0.76, density) *
        smoothstep(0.012, 0.13, dir.y) *
        (1.0 - smoothstep(0.62, 0.94, dir.y));

      float silverLining = pow(sunDot, 4.5) * (1.0 - smoothstep(0.52, 0.84, density)) * 1.15;

      vec3 cloudDark = mix(uZenith * 0.52, vec3(0.24, 0.25, 0.36), 0.52);
      vec3 cloudWarm = mix(uHorizon * 1.12, uSunColor * 1.32, 0.48 + 0.45 * pow(sunDot, 1.5));
      vec3 cloudCol = mix(cloudDark, cloudWarm, clamp(selfLit * 0.92 + 0.08, 0.0, 1.0));
      cloudCol += uSunColor * silverLining;

      float horizFade = smoothstep(0.01, 0.11, dir.y);
      sky = mix(sky, cloudCol, cloudMask * 0.82 * horizFade);
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

/**
 * High-resolution hardware-normal-mapped volcanic mountain massif shader:
 * Uses our 256px seamless ridged basalt/foliage normal map (16x anisotropic!)
 * so distant cliffs & peaks look razor-sharp with zero polygonal shading!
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
  uniform vec3 uSkyHorizon;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uIsTahiti;
  uniform float uTime;
  uniform sampler2D uTerrainNormalMap;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vRidge;

  void main() {
    vec3 geomN = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // Hardware-mipmapped dual-scale ridged rock & rainforest canopy normal perturbation!
    vec2 uvMacro = vec2(vWorldPos.x * 0.018, vWorldPos.y * 0.024 + vWorldPos.z * 0.012);
    vec2 uvFine = vec2(vWorldPos.x * 0.068, vWorldPos.y * 0.088 + vWorldPos.z * 0.04);
    vec4 tMacro = texture2D(uTerrainNormalMap, uvMacro);
    vec4 tFine = texture2D(uTerrainNormalMap, uvFine);

    vec2 bumpXY = (tMacro.rg * 2.0 - 1.0) * 0.52 + (tFine.rg * 2.0 - 1.0) * 0.34;
    vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), geomN + vec3(0.001, 0.0, 0.001)));
    vec3 B = normalize(cross(geomN, T));
    vec3 N = normalize(geomN + T * bumpXY.x + B * bumpXY.y);

    float NdotL = max(dot(N, L), 0.0);
    float crag = clamp(tMacro.a * 0.6 + tFine.a * 0.4, 0.0, 1.0);

    vec3 rock = mix(uRockDark, uRockColor, clamp(crag * 0.72 + vRidge * 0.28, 0.0, 1.0));

    // Velvety dark-emerald tropical rainforest canopy on ridges & mid-slopes
    float slopeAllow = uIsTahiti > 0.5
      ? smoothstep(0.16, 0.58, geomN.y + (crag - 0.45) * 0.32)
      : smoothstep(0.40, 0.75, geomN.y + (crag - 0.48) * 0.22);
    float aboveShore = smoothstep(2.0, 9.5, vWorldPos.y);
    float foliageMask = slopeAllow * aboveShore;

    vec3 jungle = mix(uFoliageColor, uFoliageLight, clamp(tFine.a * 0.7 + vRidge * 0.45, 0.0, 1.0));
    vec3 albedo = mix(rock, jungle, foliageMask);

    // Coastal shoreline & whitewater reef break
    float shoreMask = 1.0 - smoothstep(0.4, 5.0, vWorldPos.y);
    albedo = mix(albedo, uSandColor, shoreMask * 0.74);
    float surfEdge = (1.0 - smoothstep(-0.3, 1.3, vWorldPos.y)) * (0.65 + 0.35 * sin(vWorldPos.x * 0.14 + uTime * 1.4));
    albedo = mix(albedo, vec3(0.95, 0.96, 0.98), surfEdge * 0.78);

    // Silvery cascading Tahitian waterfalls in steep cliff ravines!
    if (uIsTahiti > 0.5) {
      float ravine = smoothstep(0.30, 0.04, abs(sin(vWorldPos.x * 0.031 + 0.8))) * (1.0 - smoothstep(0.44, 0.70, geomN.y));
      float fallLine = smoothstep(0.68, 0.88, texture2D(uTerrainNormalMap, vec2(vWorldPos.x * 0.08, vWorldPos.y * 0.01 + uTime * 0.08)).a);
      float waterfall = ravine * fallLine * smoothstep(14.0, 35.0, vWorldPos.y) * (1.0 - smoothstep(115.0, 155.0, vWorldPos.y));
      albedo = mix(albedo, vec3(0.95, 0.94, 0.96), waterfall * 0.82);
    }

    // RIDGE-style dramatic two-temperature mountain lighting:
    // Cool moody indigo-slate valley shadows vs warm coral-gold dawn alpenglow on upper serrated peaks!
    float ao = clamp(0.24 + 0.76 * smoothstep(0.0, 56.0, vWorldPos.y) * (0.50 + 0.50 * vRidge), 0.22, 1.0);
    vec3 coolShadow = mix(uSkyZenith * 0.42, uFogColor * 0.28, 0.45);
    float alpenglowElev = smoothstep(38.0, 140.0, vWorldPos.y);
    vec3 sunTint = mix(uSunColor, uSkyHorizon * 1.35, alpenglowElev * 0.55);
    vec3 lit = albedo * (coolShadow * ao + sunTint * pow(NdotL, 1.05) * 1.32);

    // Warm golden rim-light along serrated volcanic silhouettes
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * (0.25 + 0.75 * max(dot(V, -L), 0.0));
    lit += uSunColor * rim * (0.14 + 0.24 * alpenglowElev);

    // Drifting low-lying rainforest mist bands hugging valley troughs & peaks
    if (uIsTahiti > 0.5) {
      float mistTex = texture2D(uTerrainNormalMap, vec2(vWorldPos.x * 0.004 + uTime * 0.003, vWorldPos.y * 0.008)).a;
      float lowMist = (1.0 - smoothstep(8.0, 48.0, vWorldPos.y)) * smoothstep(0.32, 0.76, mistTex);
      float peakMist = smoothstep(86.0, 165.0, vWorldPos.y) * smoothstep(0.44, 0.82, mistTex);
      vec3 mistCol = mix(uFogColor * 0.95, uSkyHorizon * 1.06, 0.48);
      lit = mix(lit, mistCol, clamp(lowMist * 0.42 + peakMist * 0.46, 0.0, 0.62));
    }

    // Aerial perspective haze with warm sun forward scattering
    float heightAtten = exp(-max(0.0, vWorldPos.y) * 0.0075);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity * (0.52 + 0.36 * heightAtten), 1.42));
    float sunInScatter = pow(max(dot(-V, L), 0.0), 4.0);
    vec3 hazeCol = mix(uFogColor, uSunColor * 1.04, sunInScatter * 0.32);
    vec3 col = mix(lit, hazeCol, clamp(fogFactor, 0.0, 0.64));

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Drifting translucent layered sea-mist veils (inspired by RIDGE's atmospheric valley fog!)
const MIST_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const MIST_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform vec3 uSunDir;
  uniform sampler2D uFoamMap;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  void main() {
    vec2 uv1 = vec2(vUv.x * 2.2 + uTime * 0.015, vUv.y * 1.1);
    vec2 uv2 = vec2(vUv.x * 4.5 - uTime * 0.022, vUv.y * 1.8 + 0.3);
    float m1 = texture2D(uFoamMap, uv1).g;
    float m2 = texture2D(uFoamMap, uv2).g;
    float density = smoothstep(0.32, 0.78, m1 * 0.62 + m2 * 0.38);

    // Smooth vertical & horizontal edge feathering so mist sheets never show hard edges
    float edgeX = sin(vUv.x * 3.14159265);
    float edgeY = pow(sin(vUv.y * 3.14159265), 1.6);
    float alpha = density * edgeX * edgeY * 0.24;
    if (alpha < 0.005) discard;

    vec3 V = normalize(cameraPosition - vWorldPos);
    float sunScatter = pow(max(dot(-V, normalize(uSunDir)), 0.0), 3.0);
    vec3 col = mix(uFogColor * 1.02, uSunColor * 1.18, 0.25 + 0.55 * sunScatter);
    gl_FragColor = vec4(col, alpha);
  }
`;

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

function ridgedFbm(x: number, y: number, octaves = 4): number {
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
  public readonly sunLight: THREE.DirectionalLight;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly coastMaterial: THREE.ShaderMaterial;
  private readonly mistMaterial: THREE.ShaderMaterial;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly bounceLight: THREE.DirectionalLight;
  private readonly coastGroup = new THREE.Group();
  private readonly channelPropsGroup = new THREE.Group();
  private readonly mistGroup = new THREE.Group();
  private readonly boats: FloatingBoat[] = [];
  private readonly sunDirVec = new THREE.Vector3(0.5, 0.3, 0.8);
  private currentEnv: SpotConfig['environment'] | null = null;
  private pmremEnvTarget: THREE.WebGLRenderTarget | null = null;

  constructor(spot: SpotConfig, textures: ProceduralTexturePack) {
    const skyGeo = new THREE.SphereGeometry(720, 48, 32);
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
        uRockColor: { value: new THREE.Color('#3b4843') },
        uRockDark: { value: new THREE.Color('#131c1a') },
        uFoliageColor: { value: new THREE.Color('#0b301b') },
        uFoliageLight: { value: new THREE.Color('#235c2e') },
        uSandColor: { value: new THREE.Color('#b8a986') },
        uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.8) },
        uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
        uSkyZenith: { value: new THREE.Color(spot.palette.skyZenith) },
        uSkyHorizon: { value: new THREE.Color(spot.palette.skyHorizon) },
        uFogColor: { value: new THREE.Color(spot.palette.fogColor) },
        uFogDensity: { value: 0.0017 },
        uIsTahiti: { value: 1.0 },
        uTime: { value: 0 },
        uTerrainNormalMap: { value: textures.terrainNormal },
      },
    });

    this.mistMaterial = new THREE.ShaderMaterial({
      vertexShader: MIST_VERTEX_SHADER,
      fragmentShader: MIST_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
        uFogColor: { value: new THREE.Color(spot.palette.fogColor) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.8) },
        uFoamMap: { value: textures.foamLace },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Crisp shadow-casting Dawn Patrol directional sunlight!
    this.sunLight = new THREE.DirectionalLight(spot.palette.sunColor, 3.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.camera.left = -12;
    this.sunLight.shadow.camera.right = 12;
    this.sunLight.shadow.camera.top = 12;
    this.sunLight.shadow.camera.bottom = -12;
    this.sunLight.shadow.bias = -0.0005;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(
      spot.palette.skyHorizon,
      spot.palette.shallowGlow,
      1.25
    );
    this.group.add(this.hemiLight);

    // Upward reef-turquoise water bounce light
    this.bounceLight = new THREE.DirectionalLight(spot.palette.shallowGlow, 0.88);
    this.bounceLight.position.set(-15, -45, -25);
    this.group.add(this.bounceLight);

    this.buildSeaMistLayers();
    this.group.add(this.coastGroup);
    this.group.add(this.channelPropsGroup);
    this.group.add(this.mistGroup);
    this.applySpot(spot);
  }

  private buildSeaMistLayers(): void {
    // Layered drifting translucent sea-mist veils creating deep atmospheric separation!
    const specs: [number, number, number, number, number][] = [
      [45, 16, -135, 360, 32],
      [65, 24, -225, 520, 48],
      [-25, 12, -95, 220, 22],
    ];
    for (const [mx, my, mz, mw, mh] of specs) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(mw, mh), this.mistMaterial);
      plane.position.set(mx, my, mz);
      plane.renderOrder = 4;
      this.mistGroup.add(plane);
    }
  }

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
    this.sunDirVec.set(
      Math.cos(elev) * Math.sin(azim),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(azim)
    ).normalize();

    this.skyMaterial.uniforms.uZenith.value.set(spot.palette.skyZenith);
    this.skyMaterial.uniforms.uHorizon.value.set(spot.palette.skyHorizon);
    this.skyMaterial.uniforms.uSunDir.value.copy(this.sunDirVec);
    this.skyMaterial.uniforms.uSunColor.value.set(spot.palette.sunColor);

    this.coastMaterial.uniforms.uSunDir.value.copy(this.sunDirVec);
    this.coastMaterial.uniforms.uSunColor.value.set(spot.palette.sunColor);
    this.coastMaterial.uniforms.uSkyZenith.value.set(spot.palette.skyZenith);
    this.coastMaterial.uniforms.uSkyHorizon.value.set(spot.palette.skyHorizon);
    this.coastMaterial.uniforms.uFogColor.value.set(spot.palette.fogColor);
    this.coastMaterial.uniforms.uIsTahiti.value = spot.environment === 'teahupoo' ? 1.0 : 0.0;

    this.mistMaterial.uniforms.uSunDir.value.copy(this.sunDirVec);
    this.mistMaterial.uniforms.uSunColor.value.set(spot.palette.sunColor);
    this.mistMaterial.uniforms.uFogColor.value.set(spot.palette.fogColor);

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
      this.coastMaterial.uniforms.uRockColor.value.set('#37453f');
      this.coastMaterial.uniforms.uRockDark.value.set('#141e1b');
      this.coastMaterial.uniforms.uFoliageColor.value.set('#0b331b');
      this.coastMaterial.uniforms.uFoliageLight.value.set('#225c2d');
      this.coastMaterial.uniforms.uSandColor.value.set('#b8a986');
    }

    this.sunLight.position.copy(this.sunDirVec).multiplyScalar(32);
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

  private rebuildCoastline(env: SpotConfig['environment']): void {
    this.clearGroup(this.coastGroup);

    // Higher-resolution volcanic terrain silhouette (zero jagged mountain polygons!)
    const width = 1280;
    const depth = 300;
    const segX = 220;
    const segZ = 56;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const ridgeAttr = new Float32Array(pos.count);

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const inland = THREE.MathUtils.clamp((depth * 0.5 - vz) / depth, 0, 1);

      const endFade =
        THREE.MathUtils.smoothstep(vx, -width * 0.49, -width * 0.34) *
        (1 - THREE.MathUtils.smoothstep(vx, width * 0.34, width * 0.49));

      const r1 = ridgedFbm(vx * 0.0068 + 2.4, vz * 0.009 + 1.1, 4);
      const r2 = ridgedFbm(vx * 0.018 - 1.5, vz * 0.022 + 3.8, 3);
      ridgeAttr[i] = THREE.MathUtils.clamp(r1 * 0.72 + r2 * 0.28, 0, 1);

      let h = 0;
      if (env === 'teahupoo') {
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
   * Sculpted curved-hull Teahupo'o channel spectator boats & WSL stilt judging tower
   * (zero blocky boxes — tapered beveled boat hulls with subtle waterline shading!)
   */
  private rebuildChannelProps(env: SpotConfig['environment']): void {
    this.clearGroup(this.channelPropsGroup);
    this.boats.length = 0;

    if (env !== 'teahupoo') return;

    const hullOffWhite = new THREE.MeshPhysicalMaterial({
      color: '#cfd6dc',
      roughness: 0.30,
      metalness: 0.04,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
    });
    const hullNavy = new THREE.MeshStandardMaterial({ color: '#0f2b47', roughness: 0.38 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#0a1520',
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
    });
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#9eb0be', roughness: 0.78 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#8a98a3', metalness: 0.7, roughness: 0.3 });

    // Sculpted curved boat hull planform
    const hullShape = new THREE.Shape();
    hullShape.moveTo(4.6, 0);
    hullShape.quadraticCurveTo(2.4, 1.15, -3.2, 1.1);
    hullShape.lineTo(-3.4, -1.1);
    hullShape.quadraticCurveTo(2.4, -1.15, 4.6, 0);
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 1.05,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.12,
      bevelSegments: 3,
      curveSegments: 16,
    });
    hullGeo.rotateX(Math.PI / 2);

    const createChannelBoat = (scale: number): THREE.Group => {
      const boat = new THREE.Group();

      const hull = new THREE.Mesh(hullGeo, hullOffWhite);
      hull.position.y = 0.85;
      boat.add(hull);

      const stripe = new THREE.Mesh(hullGeo, hullNavy);
      stripe.scale.set(1.01, 0.35, 1.01);
      stripe.position.y = 0.22;
      boat.add(stripe);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.1, 1.65), hullOffWhite);
      cabin.position.set(0.15, 1.38, 0);
      boat.add(cabin);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.72, 1.58), glassMat);
      windshield.position.set(1.22, 1.5, 0);
      windshield.rotation.z = -0.35;
      boat.add(windshield);

      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.09, 1.9), canopyMat);
      canopy.position.set(-0.2, 2.35, 0);
      boat.add(canopy);

      const postGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.25, 6);
      for (const [px, pz] of [
        [-1.5, 0.82],
        [-1.5, -0.82],
        [1.1, 0.82],
        [1.1, -0.82],
      ]) {
        const post = new THREE.Mesh(postGeo, railMat);
        post.position.set(px, 1.7, pz);
        boat.add(post);
      }

      boat.scale.setScalar(scale);
      return boat;
    };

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

  public update(reefDistance: number, time: number, focusPos?: THREE.Vector3): void {
    this.skyMaterial.uniforms.uTime.value = time;
    this.coastMaterial.uniforms.uTime.value = time;
    this.mistMaterial.uniforms.uTime.value = time;

    // Keep tight directional shadow frustum centered on the surfer & board!
    if (focusPos) {
      this.sunLight.target.position.copy(focusPos);
      this.sunLight.position.copy(focusPos).addScaledVector(this.sunDirVec, 32);
    }

    const coastWrap = 420;
    const coastOffset = -((reefDistance * 0.16) % coastWrap) + coastWrap * 0.38;
    this.coastGroup.position.x = coastOffset;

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
