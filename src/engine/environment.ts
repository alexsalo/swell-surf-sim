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

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, 0.0, 1.0);

    vec3 sky = mix(uHorizon, uZenith, pow(elev, 0.52));

    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunHalo = pow(sunDot, 6.0) * 0.44 + pow(sunDot, 42.0) * 0.58;
    float sunDisc = smoothstep(0.9988, 0.9997, sunDot) * 2.4;
    sky += uSunColor * (sunHalo + sunDisc);

    if (dir.y > 0.02) {
      vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.45 + vec2(uTime * 0.006, 0.0);
      float c = fbm(cloudUv);
      float cloudMask = smoothstep(0.50, 0.80, c) * smoothstep(0.02, 0.24, dir.y) * (1.0 - smoothstep(0.55, 0.92, dir.y));
      vec3 cloudCol = mix(uHorizon * 1.08, uSunColor * 1.15, pow(sunDot, 2.0));
      sky = mix(sky, cloudCol, cloudMask * 0.46);
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

/**
 * Custom procedural coastal terrain shader:
 * Blends layered striated cliff rock on steep walls with lush tropical/coastal
 * vegetation on flatter ridges, plus seamless atmospheric horizon mist!
 */
const COAST_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  void main() {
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
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying vec3 vNormal;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    float NdotL = max(dot(N, L), 0.0);

    // Organic weathered cliff rock noise (no repetitive stripes!)
    float warp = noise(vWorldPos.xz * 0.035) * 6.0;
    float strata = sin((vWorldPos.y + warp) * 0.35) * 0.35 + 0.5;
    float crag = noise(vec2(vWorldPos.x * 0.09, vWorldPos.y * 0.16));
    float fine = noise(vec2(vWorldPos.x * 0.28, vWorldPos.y * 0.42));
    vec3 rock = mix(uRockDark, uRockColor, clamp(strata * 0.35 + crag * 0.45 + fine * 0.20, 0.0, 1.0));

    // Lush jungle / chaparral foliage grows naturally on upward-facing slopes and cliff tops
    float slopeUp = smoothstep(0.42, 0.76, N.y + (crag - 0.5) * 0.18);
    float aboveSurf = smoothstep(2.5, 11.0, vWorldPos.y);
    float foliageMask = slopeUp * aboveSurf;

    vec3 foliage = uFoliageColor * (0.78 + 0.38 * noise(vWorldPos.xz * 0.18));
    vec3 albedo = mix(rock, foliage, foliageMask);

    // Warm sun + cool sky ambient lighting
    vec3 ambient = uFogColor * 0.42;
    vec3 lit = albedo * (ambient + uSunColor * NdotL * 0.88);

    // Smooth atmospheric aerial perspective blending mountains into horizon haze
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * (uFogDensity * 1.35), 1.45));
    vec3 col = mix(lit, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class SurfEnvironment {
  public readonly group = new THREE.Group();
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly coastMaterial: THREE.ShaderMaterial;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly coastGroup = new THREE.Group();
  private currentEnv: SpotConfig['environment'] | null = null;

  constructor(spot: SpotConfig) {
    const skyGeo = new THREE.SphereGeometry(560, 32, 24);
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
        uRockColor: { value: new THREE.Color('#c2a988') },
        uRockDark: { value: new THREE.Color('#6a5b4a') },
        uFoliageColor: { value: new THREE.Color('#274c2b') },
        uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.8) },
        uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
        uFogColor: { value: new THREE.Color(spot.palette.fogColor) },
        uFogDensity: { value: 0.0021 },
      },
    });

    this.sunLight = new THREE.DirectionalLight(spot.palette.sunColor, 2.4);
    this.group.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(
      spot.palette.skyHorizon,
      spot.palette.midWater,
      1.15
    );
    this.group.add(this.hemiLight);

    this.group.add(this.coastGroup);
    this.applySpot(spot);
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
    this.coastMaterial.uniforms.uFogColor.value.set(spot.palette.fogColor);

    if (spot.environment === 'uluwatu') {
      this.coastMaterial.uniforms.uRockColor.value.set('#cab291');
      this.coastMaterial.uniforms.uRockDark.value.set('#6d5a46');
      this.coastMaterial.uniforms.uFoliageColor.value.set('#284e2a');
    } else if (spot.environment === 'trestles') {
      this.coastMaterial.uniforms.uRockColor.value.set('#bfa786');
      this.coastMaterial.uniforms.uRockDark.value.set('#7a6852');
      this.coastMaterial.uniforms.uFoliageColor.value.set('#4c633b');
    } else {
      this.coastMaterial.uniforms.uRockColor.value.set('#465851');
      this.coastMaterial.uniforms.uRockDark.value.set('#222e2b');
      this.coastMaterial.uniforms.uFoliageColor.value.set('#1b492f');
    }

    this.sunLight.position.copy(sunDir).multiplyScalar(120);
    this.sunLight.color.set(spot.palette.sunColor);
    this.hemiLight.color.set(spot.palette.skyHorizon);
    this.hemiLight.groundColor.set(spot.palette.midWater);

    if (this.currentEnv !== spot.environment) {
      this.currentEnv = spot.environment;
      this.rebuildCoastline(spot.environment);
    }
  }

  private clearCoast(): void {
    while (this.coastGroup.children.length > 0) {
      this.coastGroup.remove(this.coastGroup.children[0]);
    }
  }

  /**
   * Builds a continuous high-resolution displaced coastal cliff/mountain range
   * with zero blocky primitives!
   */
  private rebuildCoastline(env: SpotConfig['environment']): void {
    this.clearCoast();

    const width = 920;
    const depth = 170;
    const geo = new THREE.PlaneGeometry(width, depth, 140, 32);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i); // -depth/2 (inland) .. +depth/2 (waterfront edge)
      const inland = THREE.MathUtils.clamp((depth * 0.5 - vz) / depth, 0, 1);

      // Smooth coastline curves along x
      const headland =
        Math.sin(vx * 0.011) * 0.45 +
        Math.sin(vx * 0.027 + 1.4) * 0.32 +
        Math.cos(vx * 0.063 + 0.6) * 0.16;
      const fineCrag = Math.sin(vx * 0.17 + vz * 0.11) * 1.8 + Math.cos(vx * 0.31 - vz * 0.19) * 0.9;

      let h = 0;
      if (env === 'uluwatu') {
        // Sheer dramatic Bali limestone cliff walls rising straight from the sea!
        const cliffWall = THREE.MathUtils.smoothstep(inland, 0.06, 0.24);
        const plateauHeight = 42 + headland * 20;
        h = cliffWall * plateauHeight + fineCrag * cliffWall;
      } else if (env === 'trestles') {
        // Gentle golden California bluffs & cobblestone shoreline
        const bluffRise = THREE.MathUtils.smoothstep(inland, 0.16, 0.72);
        h = bluffRise * (24 + headland * 12) + fineCrag * 0.5 * bluffRise;
      } else {
        // Dramatic jagged Tahitian emerald cathedral spires!
        const spireRise = Math.pow(THREE.MathUtils.smoothstep(inland, 0.08, 0.82), 0.9);
        const peaks = Math.abs(Math.sin(vx * 0.022 + 0.5)) * 128 + Math.abs(Math.cos(vx * 0.052)) * 42;
        h = spireRise * (35 + peaks) + fineCrag * 2.2 * spireRise;
      }

      // Gently taper far ends of coastline into the distant sea
      const endFade =
        THREE.MathUtils.smoothstep(vx, -width * 0.48, -width * 0.34) *
        (1 - THREE.MathUtils.smoothstep(vx, width * 0.34, width * 0.48));
      pos.setY(i, Math.max(-2, h * endFade - 1.5));
    }

    geo.computeVertexNormals();
    const terrain = new THREE.Mesh(geo, this.coastMaterial);
    terrain.position.set(20, 0, env === 'teahupoo' ? -245 : -215);
    this.coastGroup.add(terrain);

    // Add iconic Pura Luhur Uluwatu tiered Balinese temple silhouette seated snugly on the cliff headland
    if (env === 'uluwatu') {
      const templeGroup = new THREE.Group();
      const templeMat = new THREE.MeshStandardMaterial({ color: '#241c17', roughness: 0.9 });
      templeGroup.position.set(-28, 39, -184);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 6), templeMat);
      plinth.position.y = -1.5;
      templeGroup.add(plinth);
      for (let tier = 0; tier < 3; tier++) {
        const size = 4.6 - tier * 1.05;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(size, 2.3, 4), templeMat);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = tier * 2.0 + 0.8;
        templeGroup.add(roof);
      }
      this.coastGroup.add(templeGroup);
    }
  }

  public update(reefDistance: number, time: number): void {
    this.skyMaterial.uniforms.uTime.value = time;
    // Smooth subtle parallax drift along the distant headland
    const coastWrap = 360;
    const coastOffset = -((reefDistance * 0.22) % coastWrap) + coastWrap * 0.4;
    this.coastGroup.position.x = coastOffset;
  }
}
