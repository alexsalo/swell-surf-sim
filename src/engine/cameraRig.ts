import * as THREE from 'three';
import type { CameraModeId } from '../types';
import type { SurferPhysics } from './surferPhysics';
import type { SurferModel } from './surferModel';
import type { WaveField } from './waveMath';

/**
 * 4 cinematic, unobstructed surf camera angles + live attract-mode sweep:
 * - chase: responsive 3rd-person follow that drops into the tube opening during barrels
 * - pov: GoPro mouth-mount first-person view with your surfboard nose visible at the bottom!
 * - water: WSL telephoto water-housing angle floating in the open channel looking into the pocket
 * - drone: elevated cinematic coastal aerial view
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraModeId = 'chase';

  private readonly currentPos = new THREE.Vector3(-4, 4.2, -13);
  private readonly currentLook = new THREE.Vector3(12, 2.2, 0);
  private readonly targetPos = new THREE.Vector3();
  private readonly targetLook = new THREE.Vector3();
  private readonly povVec = new THREE.Vector3();
  private currentFov = 58;
  private shakeIntensity = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.1, 950);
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
    const orbit = Math.sin(time * 0.22);
    // Hero framing: positioned slightly down the line looking back into the hollow breaking barrel!
    this.targetPos.set(18 + orbit * 8, 2.2 + H * 0.52, -13.5 - Math.cos(time * 0.18) * 2.5);
    this.targetLook.set(2 + orbit * 2.5, H * 0.52, -0.5);

    this.currentPos.lerp(this.targetPos, 0.045);
    this.currentLook.lerp(this.targetLook, 0.045);
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, 50, 0.05);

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

    const posLerp = this.mode === 'pov' ? 1 - Math.exp(-dt * 26) : 1 - Math.exp(-dt * 6.8);
    const lookLerp = this.mode === 'pov' ? 1 - Math.exp(-dt * 22) : 1 - Math.exp(-dt * 8.2);

    this.currentPos.lerp(this.targetPos, posLerp);
    this.currentLook.lerp(this.targetLook, lookLerp);

    let desiredFov = 58;
    if (this.mode === 'pov') {
      desiredFov = 82 + (physics.speed - 10) * 0.7 + physics.barrelIntensity * 7;
    } else if (this.mode === 'water') {
      desiredFov = 44;
    } else if (this.mode === 'drone') {
      desiredFov = 50;
    } else {
      desiredFov = 58 + Math.max(0, physics.speed - 12) * 0.5 + physics.barrelIntensity * 6;
    }
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, desiredFov, Math.min(1, dt * 5));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.2);
    const totalShake = this.shakeIntensity + physics.barrelIntensity * 0.14;
    let sx = 0;
    let sy = 0;
    if (totalShake > 0.01) {
      sx = (Math.sin(time * 43.1) * 0.07 + Math.cos(time * 67.3) * 0.04) * totalShake;
      sy = (Math.cos(time * 51.7) * 0.07 + Math.sin(time * 79.2) * 0.04) * totalShake;
    }

    this.camera.position.set(this.currentPos.x + sx, Math.max(0.4, this.currentPos.y + sy), this.currentPos.z);
    this.camera.lookAt(this.currentLook);

    if (this.mode === 'pov') {
      this.camera.rotation.z += physics.railLean * 0.22;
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
      // Positioned cleanly at surfer's mouth-mount height, angled slightly down so surfboard nose frames the bottom!
      model.getPovWorldPosition(this.povVec);
      this.targetPos.copy(this.povVec);
      const lookAheadX = p.x + Math.cos(physics.heading) * 6.8;
      const lookAheadY = Math.max(0.05, p.y - 0.12 + Math.sin(physics.heading) * 1.1);
      const lookAheadZ = p.z + Math.sin(physics.heading) * 2.6 - 0.25;
      this.targetLook.set(lookAheadX, lookAheadY, lookAheadZ);
      return;
    }

    if (this.mode === 'water') {
      // WSL channel water-housing angle: elevated cleanly above the trough looking right into the surfer & barrel!
      const bob = Math.sin(time * 2.0) * 0.16;
      this.targetPos.set(
        p.x + 12.5,
        Math.max(2.1, p.y + 0.65) + bob,
        p.z - 8.2 - H * 0.65
      );
      this.targetLook.set(p.x - 1.0, p.y + 0.85, p.z + 0.4);
      return;
    }

    if (this.mode === 'drone') {
      this.targetPos.set(p.x - 8, 9.2 + H * 1.4, p.z - 16.0 - H * 1.1);
      this.targetLook.set(p.x + 6, p.y + 0.6, p.z + 1.2);
      return;
    }

    // CHASE cam: behind & shoreward so the surfer's carving body AND the hollow wave ahead read clearly
    const barrelMix = physics.barrelIntensity;
    const backDist = THREE.MathUtils.lerp(7.2, 4.4, barrelMix);
    const sideDist = THREE.MathUtils.lerp(4.6, 1.5, barrelMix);
    const heightOffset = THREE.MathUtils.lerp(2.45, 1.3, barrelMix);

    this.targetPos.set(p.x - backDist, Math.max(0.7, p.y + heightOffset), p.z - sideDist);
    this.targetLook.set(
      p.x + THREE.MathUtils.lerp(8.5, 13.0, barrelMix),
      p.y + THREE.MathUtils.lerp(0.85, 1.0, barrelMix),
      p.z + THREE.MathUtils.lerp(1.0, 0.2, barrelMix)
    );
  }
}
