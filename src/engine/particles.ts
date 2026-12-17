import * as THREE from 'three';
import { WaveField } from './waveMath';

const MAX_PARTICLES = 1400;

/**
 * Soft GPU Point-Sprite Ocean Mist & Spray System (zero clunky polygon balls!):
 * - Fine glistening rail-carving rooster-tail fans
 * - Continuous mist & curling lip curtain cascading down the breaking pocket
 * - Billowing explosive barrel spit clouds!
 */
export class SprayParticles {
  public readonly mesh: THREE.Points;
  private readonly positions = new Float32Array(MAX_PARTICLES * 3);
  private readonly velocities = new Float32Array(MAX_PARTICLES * 3);
  private readonly sizes = new Float32Array(MAX_PARTICLES);
  private readonly alphas = new Float32Array(MAX_PARTICLES);
  private readonly ages = new Float32Array(MAX_PARTICLES);
  private readonly lives = new Float32Array(MAX_PARTICLES);
  private readonly baseSizes = new Float32Array(MAX_PARTICLES);
  private readonly active = new Uint8Array(MAX_PARTICLES);
  private readonly geometry: THREE.BufferGeometry;
  private cursor = 0;

  constructor() {
    this.geometry = new THREE.BufferGeometry();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -99;
      this.alphas[i] = 0;
      this.sizes[i] = 0;
    }

    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying float vAlpha;

        void main() {
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp((aSize * uPixelRatio * 290.0) / max(1.0, -mvPos.z), 1.0, 96.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.005) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;
          // Soft feathery mist falloff with crisp sunlit core
          float soft = pow(1.0 - smoothstep(0.08, 0.5, d), 1.65);
          vec3 mistColor = mix(vec3(0.84, 0.94, 0.96), vec3(0.99, 0.99, 1.0), 1.0 - d * 1.4);
          gl_FragColor = vec4(mistColor, soft * vAlpha);
        }
      `,
    });

    this.mesh = new THREE.Points(this.geometry, material);
    this.mesh.frustumCulled = false;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number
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
    this.sizes[i] = size * 0.5;
    this.alphas[i] = 0.01;
  }

  public emitCarveSpray(
    origin: THREE.Vector3,
    normal: THREE.Vector3,
    railLean: number,
    intensity: number
  ): void {
    const count = Math.min(24, Math.floor(4 + intensity * 18));
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 2.2;
      const fanHeight = 2.0 + Math.random() * 4.5 * intensity;
      const vx = -3.4 - Math.random() * 3.8;
      const vy = fanHeight + normal.y * 1.6;
      const vz = -railLean * (2.2 + Math.random() * 3.2) + spread + normal.z * 1.5;
      this.spawn(
        origin.x + (Math.random() - 0.5) * 0.25,
        origin.y + 0.06,
        origin.z + (Math.random() - 0.5) * 0.25,
        vx,
        vy,
        vz,
        0.42 + Math.random() * 0.42,
        0.42 + Math.random() * 0.78 * intensity
      );
    }
  }

  public emitBarrelSpit(x: number, y: number, z: number): void {
    for (let i = 0; i < 85; i++) {
      const spreadY = (Math.random() - 0.28) * 3.4;
      const spreadZ = (Math.random() - 0.5) * 3.8;
      this.spawn(
        x - 1.6 + Math.random() * 2.2,
        y + (Math.random() - 0.25) * 1.1,
        z + (Math.random() - 0.5) * 1.2,
        13.5 + Math.random() * 12.0,
        1.4 + spreadY,
        spreadZ,
        0.65 + Math.random() * 0.65,
        1.2 + Math.random() * 1.8
      );
    }
  }

  public emitSplashBurst(origin: THREE.Vector3, count = 48): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.8 + Math.random() * 5.2;
      this.spawn(
        origin.x + (Math.random() - 0.5) * 0.5,
        origin.y + 0.15,
        origin.z + (Math.random() - 0.5) * 0.5,
        Math.cos(angle) * spd - 2.0,
        2.8 + Math.random() * 5.4,
        Math.sin(angle) * spd,
        0.5 + Math.random() * 0.55,
        0.75 + Math.random() * 1.15
      );
    }
  }

  public emitLipCurtain(waveField: WaveField, time: number): void {
    // Rich continuous offshore mist & breaking whitewater plumes streaming off the overhanging lip tip!
    for (let i = 0; i < 18; i++) {
      const x = -24 + Math.random() * 40;
      const isBroken = x < -2;
      const pt = isBroken
        ? waveField.evaluatePoint(x, 0.55 + Math.random() * 0.16, time)
        : waveField.evaluateLipArch(x, 0.92 + Math.random() * 0.08, time);
      if (!isBroken && 'visible' in pt && pt.visible < 0.25) continue;

      this.spawn(
        pt.x,
        pt.y + (Math.random() - 0.25) * 0.28,
        pt.z,
        -2.2 - Math.random() * 2.5,
        isBroken ? 1.5 + Math.random() * 3.2 : 0.4 + Math.random() * 1.9,
        -2.0 - (Math.random() * 2.5),
        0.52 + Math.random() * 0.55,
        (isBroken ? 1.4 : 0.75) + Math.random() * 1.15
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
      this.velocities[idx + 1] -= 8.8 * dt;
      const drag = 1 - Math.min(0.55, dt * 0.9);
      this.velocities[idx] *= drag;
      this.velocities[idx + 1] *= drag;
      this.velocities[idx + 2] *= drag;

      this.positions[idx] += (this.velocities[idx] - peelSpeed * 0.42) * dt;
      this.positions[idx + 1] += this.velocities[idx + 1] * dt;
      this.positions[idx + 2] += this.velocities[idx + 2] * dt;

      const t = this.ages[i] / life;
      // Softly bloom into mist and gently dissolve
      this.sizes[i] = this.baseSizes[i] * (0.55 + t * 1.35);
      this.alphas[i] = Math.sin(t * Math.PI) * 0.58 * (1 - t * 0.35);
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }
}
