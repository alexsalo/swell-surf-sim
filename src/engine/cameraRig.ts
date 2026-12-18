import * as THREE from 'three';
import type { CameraModeId } from '../types';
import type { SurferPhysics } from './surferPhysics';
import type { SurferModel } from './surferModel';
import type { WaveField } from './waveMath';

/**
 * 4 cinematic, immersive surf camera angles + Teahupo'o barrel-framed attract mode:
 * - pov: visceral GoPro mouth-mount first-person view framing waxed board nose, trailing hand, and glowing barrel exit!
 * - chase: responsive 3rd-person follow that dives right into the emerald tube opening during barrels
 * - water: WSL telephoto water-housing angle floating in the turquoise pass looking straight down the barrel
 * - drone: elevated cinematic coastal aerial view showcasing coral reef & Tahitian spires
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraModeId = 'pov';

  private readonly currentPos = new THREE.Vector3(16, 2.2, -7.5);
  private readonly currentLook = new THREE.Vector3(1, 2.1, -1.2);
  private readonly targetPos = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private readonly povVec = new THREE.Vector3();
  private currentFov = 86;
  private shakeIntensity = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(86, aspect, 0.08, 1200);
    this.camera.position.copy(this.currentPos);
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1, this.shakeIntensity + amount);
  }

  public snapTo(physics: SurferPhysics, model: SurferModel, waveField: WaveField, time: number): void {
    this.computeTargets(physics, model, waveField, time);
    this.currentPos.copy(this.targetPos);
    this.currentLook.copy(this.targetLook);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public updateAttract(time: number, waveField: WaveField): void {
    const H = waveField.getNominalHeightMeters();
    const orbit = Math.sin(time * 0.24);
    // Iconic channel water-photographer framing: looking right into the cavernous emerald Teahupo'o barrel!
    this.targetPos.set(17.5 + orbit * 5.5, 1.55 + H * 0.34, -8.8 - Math.cos(time * 0.19) * 2.2);
    this.targetLook.set(0.5 + orbit * 2.0, H * 0.48, -1.6);

    this.currentPos.lerp(this.targetPos, 0.05);
    this.currentLook.lerp(this.targetLook, 0.05);
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, 54, 0.05);

    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public update(
    dt: number,
    time: number,
    physics: SurferPhysics,
    model: SurferModel,
    waveField: WaveField
  ): void {
    this.computeTargets(physics, model, waveField, time);

    const posLerp = this.mode === 'pov' ? 1 - Math.exp(-dt * 28) : 1 - Math.exp(-dt * 7.2);
    const lookLerp = this.mode === 'pov' ? 1 - Math.exp(-dt * 20) : 1 - Math.exp(-dt * 8.5);

    this.currentPos.lerp(this.targetPos, posLerp);
    this.currentLook.lerp(this.targetLook, lookLerp);

    let desiredFov = 58;
    if (this.mode === 'pov') {
      // Wide-angle GoPro SuperView feel: expands dynamically with speed & deep barrel rush!
      desiredFov = 88 + Math.max(0, physics.speed - 9) * 0.72 + physics.barrelIntensity * 7.5;
    } else if (this.mode === 'water') {
      desiredFov = 46;
    } else if (this.mode === 'drone') {
      desiredFov = 52;
    } else {
      desiredFov = 58 + Math.max(0, physics.speed - 11) * 0.55 + physics.barrelIntensity * 7;
    }
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, desiredFov, Math.min(1, dt * 5.5));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.4);
    const speedChop = this.mode === 'pov' ? Math.max(0, (physics.speed - 11) / 14) * 0.065 : 0;
    const totalShake = this.shakeIntensity + physics.barrelIntensity * 0.16 + speedChop;
    let sx = 0;
    let sy = 0;
    if (totalShake > 0.008) {
      sx = (Math.sin(time * 47.3) * 0.065 + Math.cos(time * 73.1) * 0.035) * totalShake;
      sy = (Math.cos(time * 53.9) * 0.065 + Math.sin(time * 83.7) * 0.035) * totalShake;
    }

    this.camera.position.set(this.currentPos.x + sx, Math.max(0.32, this.currentPos.y + sy), this.currentPos.z);
    this.camera.lookAt(this.currentLook);

    if (this.mode === 'pov') {
      // Expressive first-person head/horizon bank into high-G carves & barrel line!
      this.camera.rotation.z += physics.railLean * 0.26 + physics.barrelIntensity * 0.06;
    }
  }

  private computeTargets(
    physics: SurferPhysics,
    model: SurferModel,
    waveField: WaveField,
    time: number
  ): void {
    const p = physics.worldPos;
    const H = waveField.getNominalHeightMeters();

    if (this.mode === 'pov') {
      // GoPro mouth-mount camera: frames sculpted waxed surfboard nose at bottom + trailing hand on right
      // + glowing overhead Teahupo'o barrel arch curving across the top & plunging down on the left!
      model.getPovWorldPosition(this.povVec);
      this.targetPos.copy(this.povVec);

      const lookDist = 8.2;
      const headX = Math.cos(physics.heading * 0.65);
      const headZ = Math.sin(physics.heading * 0.65);
      const lookYOffset = THREE.MathUtils.lerp(0.55, 0.85, physics.barrelIntensity);
      this.targetLook.set(
        p.x + headX * lookDist,
        Math.max(0.45, p.y + lookYOffset + Math.sin(physics.heading) * 0.8),
        p.z + headZ * 2.8 - 0.85
      );
      return;
    }

    if (this.mode === 'water') {
      // WSL channel water-housing angle: floating low in the turquoise pass looking right into the barrel mouth!
      const bob = Math.sin(time * 1.9) * 0.16;
      this.targetPos.set(
        p.x + 12.2,
        Math.max(1.85, p.y + 0.55) + bob,
        p.z - 7.8 - H * 0.62
      );
      this.targetLook.set(p.x - 1.2, p.y + 0.9, p.z + 0.35);
      return;
    }

    if (this.mode === 'drone') {
      this.targetPos.set(p.x - 9, 9.6 + H * 1.45, p.z - 16.5 - H * 1.1);
      this.targetLook.set(p.x + 6.5, p.y + 0.65, p.z + 1.0);
      return;
    }

    // CHASE cam: dynamic cinematic follow behind & slightly shoreward, dropping low right behind the tail in barrels!
    const barrelMix = physics.barrelIntensity;
    const backDist = THREE.MathUtils.lerp(6.8, 3.9, barrelMix);
    const sideDist = THREE.MathUtils.lerp(4.4, 1.35, barrelMix);
    const heightOffset = THREE.MathUtils.lerp(2.3, 1.18, barrelMix);

    this.targetPos.set(p.x - backDist, Math.max(0.65, p.y + heightOffset), p.z - sideDist);
    this.targetLook.set(
      p.x + THREE.MathUtils.lerp(9.0, 14.0, barrelMix),
      p.y + THREE.MathUtils.lerp(0.85, 1.05, barrelMix),
      p.z + THREE.MathUtils.lerp(0.9, -0.15, barrelMix)
    );
  }
}
