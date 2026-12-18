import * as THREE from 'three';
import type { SpotConfig } from '../types';
import { WaveField } from './waveMath';

const MAX_PARTICLES = 2400;

/**
 * Multi-Layer Realistic Ocean Mist, Offshore Feathering & Glistening Spray System:
 * - Zero blurry uniform bokeh circles: each sprite is procedurally sculpted in GLSL
 *   with rotated multi-octave misty cloud filaments OR crisp glistening water beads!
 * - Mode 0: Soft backlit mist / wind feathering / explosive barrel spit clouds
 * - Mode 1: Crisp high-velocity sunlit water droplets & carving spray fans
 * - Dynamic sun-color scattering so spray glows warm golden/turquoise in sunlight!
 */
export class SprayParticles {
  public readonly mesh: THREE.Points;
  private readonly positions = new Float32Array(MAX_PARTICLES * 3);
  private readonly velocities = new Float32Array(MAX_PARTICLES * 3);
  private readonly sizes = new Float32Array(MAX_PARTICLES);
  private readonly alphas = new Float32Array(MAX_PARTICLES);
  private readonly seeds = new Float32Array(MAX_PARTICLES);
  private readonly kinds = new Float32Array(MAX_PARTICLES); // 0 = mist plume, 1 = crisp droplet
  private readonly ages = new Float32Array(MAX_PARTICLES);
  private readonly lives = new Float32Array(MAX_PARTICLES);
  private readonly baseSizes = new Float32Array(MAX_PARTICLES);
  private readonly active = new Uint8Array(MAX_PARTICLES);
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private cursor = 0;

  constructor(spot: SpotConfig) {
    this.geometry = new THREE.BufferGeometry();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -99;
      this.alphas[i] = 0;
      this.sizes[i] = 0;
      this.seeds[i] = Math.random() * 100;
      this.kinds[i] = 0;
    }

    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1));
    this.geometry.setAttribute('aKind', new THREE.BufferAttribute(this.kinds, 1));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uSunColor: { value: new THREE.Color(spot.palette.sunColor) },
        uSkyHorizon: { value: new THREE.Color(spot.palette.skyHorizon) },
        uWaterTint: { value: new THREE.Color(spot.palette.shallowGlow) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        attribute float aSeed;
        attribute float aKind;
        uniform float uPixelRatio;
        varying float vAlpha;
        varying float vSeed;
        varying float vKind;

        void main() {
          vAlpha = aAlpha;
          vSeed = aSeed;
          vKind = aKind;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          float scale = aKind > 0.5 ? 210.0 : 340.0;
          gl_PointSize = clamp((aSize * uPixelRatio * scale) / max(1.2, -mvPos.z), 1.5, 130.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunColor;
        uniform vec3 uSkyHorizon;
        uniform vec3 uWaterTint;
        varying float vAlpha;
        varying float vSeed;
        varying float vKind;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          if (vKind > 0.5) {
            // Crisp glistening high-speed water droplets & spray beads!
            float core = smoothstep(0.42, 0.04, d);
            float glint = pow(max(0.0, 1.0 - length(uv + vec2(0.08, 0.1)) * 3.8), 2.5);
            vec3 dropCol = mix(uWaterTint * 0.65 + vec3(0.5), uSunColor * 1.35, 0.45 + glint * 0.55);
            gl_FragColor = vec4(dropCol, core * vAlpha * 1.15);
            return;
          }

          // Rotated procedural fBm wispy ocean mist cloud (ZERO flat round dots!)
          float ang = vSeed * 0.6283;
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 ruv = mat2(ca, -sa, sa, ca) * uv;

          float n1 = vnoise(ruv * 5.5 + vec2(vSeed, vSeed * 0.7));
          float n2 = vnoise(ruv * 11.5 - vec2(vSeed * 0.4, vSeed * 1.3));
          float wisp = n1 * 0.65 + n2 * 0.35;

          float radial = 1.0 - smoothstep(0.05, 0.48, d + (0.5 - wisp) * 0.24);
          float alpha = pow(max(0.0, radial), 1.35) * vAlpha;
          if (alpha < 0.008) discard;

          // Sunlit top rim + soft turquoise-horizon mist shadow
          float topLit = clamp(0.55 - uv.y * 1.2 + wisp * 0.25, 0.0, 1.0);
          vec3 shadowMist = mix(uSkyHorizon * 0.85, uWaterTint * 0.7 + vec3(0.42), 0.35);
          vec3 sunlitMist = mix(vec3(0.96, 0.99, 1.0), uSunColor * 1.14, 0.38);
          vec3 mistCol = mix(shadowMist, sunlitMist, topLit);

          gl_FragColor = vec4(mistCol, alpha);
        }
      `,
    });

    this.mesh = new THREE.Points(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  public applySpot(spot: SpotConfig): void {
    this.material.uniforms.uSunColor.value.set(spot.palette.sunColor);
    this.material.uniforms.uSkyHorizon.value.set(spot.palette.skyHorizon);
    this.material.uniforms.uWaterTint.value.set(spot.palette.shallowGlow);
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    kind: 0 | 1
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    this.active[i] = 1;
    this.positions[i * 3] = x;
    this.positions[i * 3 + 1] = y;
    this.positions[i * 3 + 2] = z;
    this.velocities[i * 3] = vx;
    this.velocities[i * 3 + 1] = vy;
    this.velocities[i * 3 + 2] = vz;
    this.ages[i] = 0;
    this.lives[i] = life;
    this.baseSizes[i] = size;
    this.sizes[i] = size * 0.45;
    this.alphas[i] = 0.01;
    this.kinds[i] = kind;
  }

  public emitCarveSpray(
    origin: THREE.Vector3,
    normal: THREE.Vector3,
    railLean: number,
    intensity: number
  ): void {
    const count = Math.min(34, Math.floor(8 + intensity * 24));
    for (let i = 0; i < count; i++) {
      const isDrop = i % 2 === 0 ? 1 : 0;
      const spread = (Math.random() - 0.5) * 2.4;
      const fanHeight = (isDrop ? 2.8 : 1.9) + Math.random() * 5.2 * intensity;
      const vx = -3.8 - Math.random() * 4.2;
      const vy = fanHeight + normal.y * 1.8;
      const vz = -railLean * (2.6 + Math.random() * 3.8) + spread + normal.z * 1.5;
      this.spawn(
        origin.x + (Math.random() - 0.5) * 0.28,
        origin.y + 0.08,
        origin.z + (Math.random() - 0.5) * 0.28,
        vx,
        vy,
        vz,
        (isDrop ? 0.36 : 0.48) + Math.random() * 0.38,
        (isDrop ? 0.18 + Math.random() * 0.24 : 0.58 + Math.random() * 0.92) * (0.65 + 0.5 * intensity),
        isDrop
      );
    }
  }

  public emitBarrelSpit(x: number, y: number, z: number): void {
    // Explosive billowing Teahupo'o barrel spit shooting straight out the keyhole!
    for (let i = 0; i < 140; i++) {
      const isDrop = i % 3 === 0 ? 1 : 0;
      const spreadY = (Math.random() - 0.3) * 3.8;
      const spreadZ = (Math.random() - 0.5) * 4.2;
      this.spawn(
        x - 1.8 + Math.random() * 2.6,
        y + (Math.random() - 0.25) * 1.3,
        z + (Math.random() - 0.5) * 1.4,
        15.0 + Math.random() * 14.0,
        1.5 + spreadY,
        spreadZ,
        0.72 + Math.random() * 0.72,
        isDrop ? 0.22 + Math.random() * 0.3 : 1.5 + Math.random() * 2.2,
        isDrop
      );
    }
  }

  public emitSplashBurst(origin: THREE.Vector3, count = 64): void {
    for (let i = 0; i < count; i++) {
      const isDrop = i % 2 === 0 ? 1 : 0;
      const angle = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 6.0;
      this.spawn(
        origin.x + (Math.random() - 0.5) * 0.5,
        origin.y + 0.15,
        origin.z + (Math.random() - 0.5) * 0.5,
        Math.cos(angle) * spd - 2.0,
        3.2 + Math.random() * 5.8,
        Math.sin(angle) * spd,
        0.5 + Math.random() * 0.55,
        isDrop ? 0.22 + Math.random() * 0.28 : 0.9 + Math.random() * 1.4,
        isDrop
      );
    }
  }

  public emitLipCurtain(waveField: WaveField, time: number): void {
    // 1. Impact cauldron foam mist & glistening droplets exploding where the heavy lip hits the trough!
    for (let i = 0; i < 20; i++) {
      const x = -24 + Math.random() * 44;
      const isBroken = x < -2;
      const pt = isBroken
        ? waveField.evaluatePoint(x, 0.52 + Math.random() * 0.18, time)
        : waveField.evaluateLipArch(x, 0.88 + Math.random() * 0.12, time);
      if (!isBroken && 'visible' in pt && pt.visible < 0.22) continue;

      const isDrop = i % 3 === 0 ? 1 : 0;
      this.spawn(
        pt.x,
        pt.y + (Math.random() - 0.25) * 0.32,
        pt.z,
        -2.2 - Math.random() * 2.6,
        isBroken ? 1.6 + Math.random() * 3.4 : 0.5 + Math.random() * 2.4,
        -2.2 - Math.random() * 2.8,
        0.58 + Math.random() * 0.58,
        isDrop
          ? 0.2 + Math.random() * 0.28
          : (isBroken ? 1.65 : 1.05) + Math.random() * 1.35,
        isDrop
      );
    }

    // 2. Signature offshore trade-wind spray feathering backward over the glowing Teahupo'o crest!
    for (let i = 0; i < 8; i++) {
      const x = -6 + Math.random() * 42;
      const crest = waveField.evaluatePoint(x, 0.72, time);
      if (crest.height < 1.2) continue;
      this.spawn(
        crest.x,
        crest.y + 0.12,
        crest.z + 0.15,
        -1.2 - Math.random() * 1.6,
        1.1 + Math.random() * 1.5,
        2.4 + Math.random() * 3.2, // Blows offshore (+Z) behind the crest!
        0.65 + Math.random() * 0.65,
        0.95 + Math.random() * 1.35,
        0
      );
    }
  }

  public update(dt: number, peelSpeed: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this.active[i]) continue;

      this.ages[i] += dt;
      const life = this.lives[i];
      if (this.ages[i] >= life) {
        this.active[i] = 0;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        this.positions[i * 3 + 1] = -99;
        continue;
      }

      const idx = i * 3;
      const isDrop = this.kinds[i] > 0.5;
      this.velocities[idx + 1] -= (isDrop ? 12.2 : 6.4) * dt;
      const drag = 1 - Math.min(0.55, dt * (isDrop ? 0.55 : 1.15));
      this.velocities[idx] *= drag;
      this.velocities[idx + 1] *= drag;
      this.velocities[idx + 2] *= drag;

      this.positions[idx] += (this.velocities[idx] - peelSpeed * 0.42) * dt;
      this.positions[idx + 1] += this.velocities[idx + 1] * dt;
      this.positions[idx + 2] += this.velocities[idx + 2] * dt;

      const t = this.ages[i] / life;
      if (isDrop) {
        this.sizes[i] = this.baseSizes[i] * (1.0 - t * 0.35);
        this.alphas[i] = Math.sin(t * Math.PI) * 0.82;
      } else {
        this.sizes[i] = this.baseSizes[i] * (0.55 + t * 1.55);
        this.alphas[i] = Math.sin(t * Math.PI) * 0.44 * (1 - t * 0.28);
      }
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aKind as THREE.BufferAttribute).needsUpdate = true;
  }
}
