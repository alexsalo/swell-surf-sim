import * as THREE from 'three';
import type { SpotConfig } from '../types';
import { WaveField } from './waveMath';

const WAVE_SEGMENTS_X = 164;
const WAVE_SEGMENTS_U = 72;
const LIP_SEGMENTS_X = 140;
const LIP_SEGMENTS_V = 22;
const X_MIN = -58;
const X_MAX = 96;

function mapIndexToU(j: number, count: number): number {
  const t = j / count;
  if (t < 0.16) return (t / 0.16) * 0.24;
  if (t < 0.74) return 0.24 + ((t - 0.16) / 0.58) * 0.48;
  return 0.72 + ((t - 0.74) / 0.26) * 0.28;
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

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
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

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.04;
      a *= 0.5;
    }
    return v;
  }

  vec3 computeWaterNormal(vec3 baseNormal, vec3 wp, float foamAmt) {
    vec2 p = vec2(wp.x + uReefDist, wp.z + uTime * 3.0);
    float eps = 0.2;

    float h0 =
      vnoise(p * 0.22 + vec2(0.0, -uTime * 0.5)) * 0.55 +
      vnoise(p * 0.68 + vec2(uTime * 0.32, -uTime * 0.95)) * 0.30 +
      vnoise(p * 1.85 - vec2(uTime * 0.55, uTime * 1.4)) * 0.15;

    float hx =
      vnoise((p + vec2(eps, 0.0)) * 0.22 + vec2(0.0, -uTime * 0.5)) * 0.55 +
      vnoise((p + vec2(eps, 0.0)) * 0.68 + vec2(uTime * 0.32, -uTime * 0.95)) * 0.30 +
      vnoise((p + vec2(eps, 0.0)) * 1.85 - vec2(uTime * 0.55, uTime * 1.4)) * 0.15;

    float hz =
      vnoise((p + vec2(0.0, eps)) * 0.22 + vec2(0.0, -uTime * 0.5)) * 0.55 +
      vnoise((p + vec2(0.0, eps)) * 0.68 + vec2(uTime * 0.32, -uTime * 0.95)) * 0.30 +
      vnoise((p + vec2(0.0, eps)) * 1.85 - vec2(uTime * 0.55, uTime * 1.4)) * 0.15;

    float drawLine = vnoise(vec2((wp.x + uReefDist) * 1.35, wp.y * 0.48 - uTime * 1.7));
    float strength = 0.34 * (1.0 - foamAmt * 0.72);
    vec3 grad = vec3((hx - h0) / eps, 0.0, (hz - h0) / eps + (drawLine - 0.5) * 0.18);

    return normalize(baseNormal - grad * strength);
  }

  vec3 shadeOcean(vec3 wp, vec3 geomNormal, float foamAmt, float thinness, bool isBackFace) {
    vec3 N = normalize(geomNormal);
    if (isBackFace) N = -N;
    N = computeWaterNormal(N, wp, foamAmt);

    vec3 V = normalize(cameraPosition - wp);
    vec3 L = normalize(uSunDir);

    float NdotV = max(dot(N, V), 0.0);
    float NdotL = max(dot(N, L), 0.0);

    float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 4.5);

    float elevBlend = smoothstep(-0.2, 3.8, wp.y);
    vec3 waterBody = mix(uDeepColor, uMidColor, clamp(elevBlend * 0.88 + thinness * 0.28, 0.0, 1.0));
    // Natural reef water ambient light bounce so the steep concave face reads richly even when backlit
    waterBody += uShallowGlow * elevBlend * 0.22;

    // Backlit subsurface emerald glow localized to the thin upper crest & curling barrel ceiling!
    float thinPow = pow(clamp(thinness, 0.0, 1.0), 1.85);
    vec3 backLight = normalize(L + N * 0.38);
    float sssAngle = pow(clamp(dot(V, -backLight), 0.0, 1.0), 1.9);
    float barrelUnderGlow = isBackFace ? 0.72 : 0.0;
    vec3 sss = mix(uShallowGlow, uLipSubsurface, thinPow) * thinPow * (0.34 + 0.78 * sssAngle + barrelUnderGlow);

    vec3 R = reflect(-V, N);
    float skyElev = smoothstep(-0.06, 0.52, R.y);
    vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, skyElev);
    skyRefl += uSunColor * pow(max(dot(R, L), 0.0), 14.0) * 0.36;

    vec3 H = normalize(L + V);
    float specWide = pow(max(dot(N, H), 0.0), 85.0) * 0.52;
    float specPin = pow(max(dot(N, H), 0.0), 580.0) * 3.2;
    vec3 specular = uSunColor * (specWide + specPin) * (1.0 - foamAmt * 0.88);

    vec3 color = mix(waterBody + sss + waterBody * NdotL * 0.26, skyRefl, fresnel * (isBackFace ? 0.28 : 0.84));
    color += specular;

    // Multi-octave lacy seafoam & tumbling whitewater
    vec2 foamUv = vec2(wp.x + uReefDist, wp.z + uTime * 4.0);
    float f1 = fbm(foamUv * 0.44 + vec2(0.0, uTime * 0.65));
    float f2 = fbm(foamUv * 1.7 - vec2(uTime * 0.45, uTime * 1.35));
    float laceWeb = smoothstep(0.40, 0.72, f1 * 0.65 + f2 * 0.35 + foamAmt * 0.74 - 0.28);
    float solidWhite = smoothstep(0.26, 0.68, foamAmt + (f1 - 0.45) * 0.36);
    float foamMask = clamp(max(solidWhite, laceWeb * smoothstep(0.05, 0.32, foamAmt)), 0.0, 1.0);

    vec3 foamShadow = mix(uMidColor * 1.32, uSkyHorizon * 0.82, 0.55);
    vec3 foamLit = mix(foamShadow, uFoamColor * (0.88 + 0.2 * NdotL), 0.48 + 0.52 * NdotL);
    color = mix(color, foamLit, foamMask);

    float dist = length(cameraPosition - wp);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.55));
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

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
    vec3 col = shadeOcean(vWorldPos, vNormal, vFoam, vThinness, !gl_FrontFacing);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const LIP_VERTEX_SHADER = /* glsl */ `
  attribute float aFoam;
  attribute float aThinness;
  attribute float aAlpha;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vFoam;
  varying float vThinness;
  varying float vAlpha;

  void main() {
    vFoam = aFoam;
    vThinness = aThinness;
    vAlpha = aAlpha;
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
  ${SHARED_OCEAN_FRAGMENT}
  void main() {
    if (vAlpha <= 0.01) discard;
    vec3 col = shadeOcean(vWorldPos, vNormal, vFoam, vThinness, !gl_FrontFacing);
    // Feathered airy lace dissolution right at the leading pitching edge!
    vec2 uv = vec2(vWorldPos.x + uReefDist, vWorldPos.z + uTime * 5.0);
    float edgeNoise = fbm(uv * 1.15);
    float alpha = clamp(vAlpha * smoothstep(0.05, 0.45, vAlpha + edgeNoise * 0.45), 0.0, 1.0);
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
    float seamFade = smoothstep(0.0, 18.0, distFromWave);
    float sx = wp.x + uReefDist;
    float wave = (sin(wp.z * 0.12 + uTime * 1.3 + sx * 0.02) * 0.14 +
                  cos(sx * 0.08 - wp.z * 0.06 + uTime * 0.9) * 0.08) * seamFade;
    wp.y += wave;
    vNormal = vec3(0.0, 1.0, 0.0);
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
    vec3 col = shadeOcean(vWorldPos, vNormal, 0.0, 0.0, false);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class OceanSystem {
  public readonly group = new THREE.Group();
  private readonly waveGeometry: THREE.BufferGeometry;
  private readonly lipGeometry: THREE.BufferGeometry;
  private readonly waveMaterial: THREE.ShaderMaterial;

  private readonly posAttr: THREE.BufferAttribute;
  private readonly foamAttr: THREE.BufferAttribute;
  private readonly thinAttr: THREE.BufferAttribute;
  private readonly uTable: Float32Array;
  private readonly xTable: Float32Array;

  private readonly lipPosAttr: THREE.BufferAttribute;
  private readonly lipFoamAttr: THREE.BufferAttribute;
  private readonly lipThinAttr: THREE.BufferAttribute;
  private readonly lipAlphaAttr: THREE.BufferAttribute;
  private readonly lipXTable: Float32Array;

  constructor(spot: SpotConfig) {
    // 1. Main concave wave surface mesh (FIXED CCW WINDING so normals point strictly +Y / outward!)
    const vertsX = WAVE_SEGMENTS_X + 1;
    const vertsU = WAVE_SEGMENTS_U + 1;
    const totalVerts = vertsX * vertsU;

    this.xTable = new Float32Array(vertsX);
    for (let i = 0; i < vertsX; i++) {
      this.xTable[i] = X_MIN + (i / WAVE_SEGMENTS_X) * (X_MAX - X_MIN);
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
        // (c - a) = +Z, (b - a) = +X -> (+Z) x (+X) = +Y (UPWARD outward normal!)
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

    const commonUniforms = {
      uTime: { value: 0 },
      uReefDist: { value: 0 },
      uSunDir: { value: this.computeSunDir(spot) },
      uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
      uDeepColor: { value: new THREE.Color(spot.palette.deepWater) },
      uMidColor: { value: new THREE.Color(spot.palette.midWater) },
      uShallowGlow: { value: new THREE.Color(spot.palette.shallowGlow) },
      uLipSubsurface: { value: new THREE.Color(spot.palette.lipSubsurface) },
      uFoamColor: { value: new THREE.Color(spot.palette.foamColor) },
      uSkyHorizon: { value: new THREE.Color(spot.palette.skyHorizon) },
      uSkyZenith: { value: new THREE.Color(spot.palette.skyZenith) },
      uFogColor: { value: new THREE.Color(spot.palette.fogColor) },
      uFogDensity: { value: 0.002 },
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

    // 2. Dedicated Overhanging Curling Lip / Hollow Barrel Roof Arch Mesh!
    const lX = LIP_SEGMENTS_X + 1;
    const lV = LIP_SEGMENTS_V + 1;
    const lipVerts = lX * lV;
    this.lipXTable = new Float32Array(lX);
    for (let i = 0; i < lX; i++) {
      this.lipXTable[i] = -36 + (i / LIP_SEGMENTS_X) * 98;
    }

    const lipIndices = new Uint32Array(LIP_SEGMENTS_X * LIP_SEGMENTS_V * 6);
    let lPtr = 0;
    for (let j = 0; j < LIP_SEGMENTS_V; j++) {
      for (let i = 0; i < LIP_SEGMENTS_X; i++) {
        const a = j * lX + i;
        const b = a + 1;
        const c = (j + 1) * lX + i;
        const d = c + 1;
        // Outward top normal points +Y / -Z; underside renders translucent jade via DoubleSide!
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
    this.lipGeometry.setAttribute('position', this.lipPosAttr);
    this.lipGeometry.setAttribute('aFoam', this.lipFoamAttr);
    this.lipGeometry.setAttribute('aThinness', this.lipThinAttr);
    this.lipGeometry.setAttribute('aAlpha', this.lipAlphaAttr);
    this.lipGeometry.setIndex(new THREE.BufferAttribute(lipIndices, 1));

    const lipMaterial = new THREE.ShaderMaterial({
      vertexShader: LIP_VERTEX_SHADER,
      fragmentShader: LIP_FRAGMENT_SHADER,
      uniforms: commonUniforms,
      side: THREE.DoubleSide,
      transparent: true,
    });
    const lipMesh = new THREE.Mesh(this.lipGeometry, lipMaterial);
    lipMesh.frustumCulled = false;
    this.group.add(lipMesh);

    // 3. Endless surrounding ocean skirt (100% identical shading & normals = ZERO seam!)
    const skirtGeo = new THREE.PlaneGeometry(1300, 1300, 96, 96);
    skirtGeo.rotateX(-Math.PI / 2);
    const skirtMaterial = new THREE.ShaderMaterial({
      vertexShader: SKIRT_VERTEX_SHADER,
      fragmentShader: SKIRT_FRAGMENT_SHADER,
      uniforms: commonUniforms,
    });
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMaterial);
    skirtMesh.position.set(19, 0, 0);
    skirtMesh.frustumCulled = false;
    this.group.add(skirtMesh);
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
    const u = this.waveMaterial.uniforms;
    u.uSunDir.value.copy(this.computeSunDir(spot));
    u.uSunColor.value.set(spot.palette.sunColor);
    u.uDeepColor.value.set(spot.palette.deepWater);
    u.uMidColor.value.set(spot.palette.midWater);
    u.uShallowGlow.value.set(spot.palette.shallowGlow);
    u.uLipSubsurface.value.set(spot.palette.lipSubsurface);
    u.uFoamColor.value.set(spot.palette.foamColor);
    u.uSkyHorizon.value.set(spot.palette.skyHorizon);
    u.uSkyZenith.value.set(spot.palette.skyZenith);
    u.uFogColor.value.set(spot.palette.fogColor);
  }

  public update(waveField: WaveField, time: number): void {
    // Update main concave wave mesh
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

    // Update overhanging barrel lip arch mesh
    const lX = LIP_SEGMENTS_X + 1;
    const lV = LIP_SEGMENTS_V + 1;
    const lPos = this.lipPosAttr.array as Float32Array;
    const lFoam = this.lipFoamAttr.array as Float32Array;
    const lThin = this.lipThinAttr.array as Float32Array;
    const lAlpha = this.lipAlphaAttr.array as Float32Array;

    for (let j = 0; j < lV; j++) {
      const vVal = j / LIP_SEGMENTS_V;
      // Gently feather the very tip of the falling lip curtain into spray!
      const tipFeather = 1 - Math.max(0, (vVal - 0.86) / 0.14) * 0.72;
      for (let i = 0; i < lX; i++) {
        const xVal = this.lipXTable[i];
        const lip = waveField.evaluateLipArch(xVal, vVal, time);
        const idx = j * lX + i;
        lPos[idx * 3] = lip.x;
        lPos[idx * 3 + 1] = lip.y;
        lPos[idx * 3 + 2] = lip.z;
        lFoam[idx] = lip.foam;
        lThin[idx] = lip.thinness;
        lAlpha[idx] = lip.visible * tipFeather;
      }
    }

    this.lipPosAttr.needsUpdate = true;
    this.lipFoamAttr.needsUpdate = true;
    this.lipThinAttr.needsUpdate = true;
    this.lipAlphaAttr.needsUpdate = true;
    this.lipGeometry.computeVertexNormals();

    this.waveMaterial.uniforms.uTime.value = time;
    this.waveMaterial.uniforms.uReefDist.value = waveField.reefDistance;
  }
}
