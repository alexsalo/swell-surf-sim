import * as THREE from 'three';
import { SPOTS, WAVE_SIZES } from '../config/spots';
import type {
  CameraModeId,
  GameModeId,
  HudSnapshot,
  InputState,
  SpotId,
  WaveSizeId,
} from '../types';
import { SurfAudio } from './audio';
import { CameraRig } from './cameraRig';
import { SurfEnvironment } from './environment';
import { OceanSystem } from './oceanSystem';
import { SprayParticles } from './particles';
import { isSoftwareRenderer, SurfPostProcessing } from './postProcessing';
import { createProceduralTexturePack, type ProceduralTexturePack } from './proceduralTextures';
import { ScoringSystem } from './scoring';
import { SurferModel } from './surferModel';
import { SurferPhysics } from './surferPhysics';
import { WaveField } from './waveMath';

const CAMERA_ORDER: CameraModeId[] = ['pov', 'chase', 'water', 'drone'];

export class SurfGame {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly textures: ProceduralTexturePack;
  private readonly cameraRig: CameraRig;
  private readonly waveField: WaveField;
  private readonly ocean: OceanSystem;
  private readonly environment: SurfEnvironment;
  private readonly surferModel: SurferModel;
  private readonly physics: SurferPhysics;
  private readonly particles: SprayParticles;
  private readonly postFx: SurfPostProcessing;
  private readonly audio: SurfAudio;
  private readonly scoring: ScoringSystem;

  private spotId: SpotId;
  private waveSize: WaveSizeId;
  private gameMode: GameModeId;
  private started = false;
  private paused = false;
  private disposed = false;

  private rafId = 0;
  private lastTimestamp = 0;
  private simTime = 0;
  private hudThrottle = 0;
  private summaryDismissTimer = 0;
  private surferBpm = 98;

  // Keyboard + touch input buffers
  private readonly keys = new Set<string>();
  private touchSteer = 0;
  private touchTrim = 0;
  private touchPump = false;
  private touchPumpQueued = false;
  private keyPumpQueued = false;

  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly tailWorldVec = new THREE.Vector3();
  private readonly normalVec = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    initial: {
      spot: SpotId;
      size: WaveSizeId;
      mode: GameModeId;
      cam: CameraModeId;
    },
    onHudUpdate: (snapshot: HudSnapshot) => void
  ) {
    this.container = container;
    this.spotId = initial.spot;
    this.waveSize = initial.size;
    this.gameMode = initial.mode;
    this.onHudUpdate = onHudUpdate;

    const initW = container.clientWidth || window.innerWidth;
    const initH = Math.max(1, container.clientHeight || window.innerHeight);

    // Linear HDR WebGL2 renderer with soft shadows (MSAA + Retina DPR + ACES handled in SurfPostProcessing!)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(initW, initH);
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    const isSw = isSoftwareRenderer(this.renderer);
    this.renderer.shadowMap.enabled = !isSw;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Build hardware-mipmapped 16x anisotropic spectral ocean, foam & terrain normal maps once at boot
    this.textures = createProceduralTexturePack(this.renderer, isSw);

    const spot = SPOTS[this.spotId];
    const sizeCfg = WAVE_SIZES[this.waveSize];

    this.cameraRig = new CameraRig(initW / initH);
    this.cameraRig.mode = initial.cam;

    this.waveField = new WaveField(spot, sizeCfg);
    this.ocean = new OceanSystem(spot, this.textures);
    this.environment = new SurfEnvironment(spot, this.textures);
    this.surferModel = new SurferModel();
    this.surferModel.riderGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    this.physics = new SurferPhysics();
    this.particles = new SprayParticles(spot);
    this.audio = new SurfAudio();
    this.scoring = new ScoringSystem();

    this.scene.add(this.environment.group);
    this.scene.add(this.ocean.group);
    this.scene.add(this.surferModel.root);
    this.scene.add(this.surferModel.wakeMesh);
    this.scene.add(this.particles.mesh);

    this.environment.buildEnvironmentMap(this.renderer, this.scene);

    this.postFx = new SurfPostProcessing(this.renderer, this.scene, this.cameraRig.camera, initW, initH);
    this.postFx.setExposure(spot.palette.exposure, spot.palette.sunColor);

    this.physics.resetWave(this.waveField, 0);
    this.surferModel.root.visible = false;
    this.surferModel.wakeMesh.visible = false;

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.emitHud();
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public startSession(opts?: {
    spot?: SpotId;
    size?: WaveSizeId;
    mode?: GameModeId;
    cam?: CameraModeId;
  }): void {
    if (opts?.spot) this.spotId = opts.spot;
    if (opts?.size) this.waveSize = opts.size;
    if (opts?.mode) this.gameMode = opts.mode;
    if (opts?.cam) this.cameraRig.mode = opts.cam;

    // Barrel challenge automatically ensures hollow overhead+ surf
    if (this.gameMode === 'barrel' && this.spotId === 'trestles') {
      this.spotId = 'teahupoo';
    }
    if (this.gameMode === 'barrel' && this.waveSize === 'fun') {
      this.waveSize = 'heavy';
    }

    this.applySpotAndSize();
    this.audio.unlock();
    this.scoring.startSession(this.gameMode);

    this.started = true;
    this.paused = false;
    this.surferModel.root.visible = true;
    this.surferModel.wakeMesh.visible = true;
    this.surferModel.setPovMode(this.cameraRig.mode === 'pov');

    this.physics.resetWave(this.waveField, this.simTime);
    this.surferModel.root.position.copy(this.physics.worldPos);
    this.surferModel.root.quaternion.copy(this.physics.worldQuat);
    this.surferModel.resetWake(this.physics.worldPos);
    this.cameraRig.snapTo(this.physics, this.surferModel, this.waveField, this.simTime);

    this.syncUrlParams();
    this.emitHud();
  }

  public setSpot(spotId: SpotId): void {
    this.spotId = spotId;
    this.applySpotAndSize();
    if (this.started) {
      this.nextWave('next');
    }
    this.syncUrlParams();
    this.emitHud();
  }

  public setWaveSize(size: WaveSizeId): void {
    this.waveSize = size;
    this.applySpotAndSize();
    this.syncUrlParams();
    this.emitHud();
  }

  public setGameMode(mode: GameModeId): void {
    this.gameMode = mode;
    if (this.started) {
      this.startSession({ mode });
    } else {
      this.syncUrlParams();
      this.emitHud();
    }
  }

  public setCameraMode(mode: CameraModeId): void {
    this.cameraRig.mode = mode;
    // Hide rider body & show peripheral barrel-trailing hand in POV mode!
    this.surferModel.setPovMode(mode === 'pov');
    this.syncUrlParams();
    this.emitHud();
  }

  public cycleCamera(): void {
    const idx = CAMERA_ORDER.indexOf(this.cameraRig.mode);
    const next = CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    this.setCameraMode(next);
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.emitHud();
  }

  public togglePause(): void {
    if (!this.started) return;
    this.paused = !this.paused;
    this.emitHud();
  }

  public returnToMenu(): void {
    this.started = false;
    this.paused = false;
    this.surferModel.root.visible = false;
    this.surferModel.wakeMesh.visible = false;
    this.emitHud();
  }

  public nextWave(reason: 'wipeout' | 'kickout' | 'next' = 'next'): void {
    this.scoring.completeWave({
      reason,
      longestBarrel: this.physics.longestBarrelThisWave,
      topSpeedKt: this.physics.topSpeedKnots,
    });
    if (this.scoring.lastWaveSummary) {
      this.summaryDismissTimer = 4.2;
    }

    // Jump slightly further along the reef so every wave has fresh section energy
    this.waveField.reefDistance += 38 + Math.random() * 26;
    this.physics.resetWave(this.waveField, this.simTime);
    this.surferModel.root.position.copy(this.physics.worldPos);
    this.surferModel.root.quaternion.copy(this.physics.worldQuat);
    this.surferModel.resetWake(this.physics.worldPos);
    this.surferModel.setPovMode(this.cameraRig.mode === 'pov');
    this.cameraRig.snapTo(this.physics, this.surferModel, this.waveField, this.simTime);
    this.emitHud();
  }

  public setTouchInput(steer: number, trim: number): void {
    this.touchSteer = steer;
    this.touchTrim = trim;
  }

  public triggerTouchPump(pressed: boolean): void {
    if (pressed && !this.touchPump) {
      this.touchPumpQueued = true;
    }
    this.touchPump = pressed;
  }

  private applySpotAndSize(): void {
    const spot = SPOTS[this.spotId];
    const sizeCfg = WAVE_SIZES[this.waveSize];
    this.waveField.configure(spot, sizeCfg);
    this.ocean.applySpot(spot);
    this.environment.applySpot(spot);
    this.environment.buildEnvironmentMap(this.renderer, this.scene);
    this.particles.applySpot(spot);
    this.postFx.setExposure(spot.palette.exposure, spot.palette.sunColor);
  }

  private syncUrlParams(): void {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('spot', this.spotId);
      url.searchParams.set('size', this.waveSize);
      url.searchParams.set('mode', this.gameMode);
      url.searchParams.set('cam', this.cameraRig.mode);
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore
    }
  }

  private buildInputState(): InputState {
    let steer = this.touchSteer;
    let trim = this.touchTrim;

    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) steer += 1;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) steer -= 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) trim += 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) trim -= 1;

    const pumpPressed = this.keys.has('Space') || this.touchPump;
    const pumpJustPressed = this.keyPumpQueued || this.touchPumpQueued;
    this.keyPumpQueued = false;
    this.touchPumpQueued = false;

    const grabPressed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || pumpPressed;

    return {
      steer: Math.max(-1, Math.min(1, steer)),
      trim: Math.max(-1, Math.min(1, trim)),
      pumpPressed,
      pumpJustPressed,
      grabPressed,
    };
  }

  private readonly loop = (timestamp: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTimestamp) / 1000));
    this.lastTimestamp = timestamp;

    if (!this.paused) {
      this.simTime += dt;

      if (this.started) {
        const input = this.buildInputState();

        // Update WSL heat timer if active
        this.scoring.updateHeatTimer(dt);

        if (!this.scoring.heat.finished) {
          this.physics.step(dt, this.simTime, this.waveField, input, {
            onManeuver: (name, pts, quality, detail) => {
              this.scoring.recordManeuver(name, pts, quality, detail);
              this.audio.playManeuverChime(quality);
              this.cameraRig.addShake(quality === 'epic' ? 0.35 : 0.16);
              this.emitHud();
            },
            onCarveSpray: (origin, normal, lean, intensity) => {
              this.particles.emitCarveSpray(origin, normal, lean, intensity);
              if (intensity > 0.65) this.postFx.addLensSplash(0.08 * intensity);
            },
            onBarrelSpit: (x, y, z) => {
              this.particles.emitBarrelSpit(x, y, z);
              this.audio.playBarrelSpit();
              this.cameraRig.addShake(0.45);
              this.postFx.addLensSplash(0.68);
            },
            onSplash: (origin, count) => {
              this.particles.emitSplashBurst(origin, count);
              if ((count ?? 0) >= 30) {
                this.audio.playWipeoutSplash();
                this.cameraRig.addShake(0.65);
                this.postFx.addLensSplash(0.9);
              }
            },
            onWaveEnded: (reason) => {
              this.nextWave(reason);
            },
          });

          // Continuous flow & barrel scoring reward while riding cleanly
          if (this.physics.phase === 'riding') {
            const flowPts =
              (0.14 + this.physics.pocketProximity * 0.22 + (this.physics.inBarrel ? 0.85 : 0)) * dt;
            this.scoring.addFlowPoints(flowPts);
          }
        }

        // Sync 3D surfer transform, pose & wake ribbon
        this.surferModel.root.position.copy(this.physics.worldPos);
        this.surferModel.root.quaternion.copy(this.physics.worldQuat);
        this.surferModel.updatePose(this.physics.getAnimState(input), dt);

        this.tailWorldVec.set(-0.86, 0.02, 0).applyQuaternion(this.physics.worldQuat).add(this.physics.worldPos);
        this.normalVec.set(
          this.physics.surfaceSample.nx,
          this.physics.surfaceSample.ny,
          this.physics.surfaceSample.nz
        );
        this.surferModel.updateWake(
          this.tailWorldVec,
          this.normalVec,
          this.waveField.getPeelSpeed() * dt,
          this.physics.phase === 'riding' || this.physics.phase === 'dropin',
          Math.abs(this.physics.railLean),
          this.simTime
        );

        // Update camera & audio
        this.cameraRig.update(dt, this.simTime, this.physics, this.surferModel, this.waveField);
        this.audio.update({
          speedNorm: Math.min(1, Math.max(0, (this.physics.speed - 6) / 14)),
          carvePower: Math.abs(this.physics.railLean) * Math.min(1, this.physics.speed / 13),
          barrelIntensity: this.physics.barrelIntensity,
          pocketProximity: this.physics.pocketProximity,
          airborne: this.physics.phase === 'airborne',
        });
      } else {
        // Live animated ocean on the title screen!
        this.waveField.reefDistance += this.waveField.getPeelSpeed() * 0.65 * dt;
        this.cameraRig.updateAttract(this.simTime, this.waveField);
      }

      // Always update ocean wave geometry, environment scroll & ambient lip spray
      this.ocean.update(this.waveField, this.simTime);
      this.environment.update(
        this.waveField.reefDistance,
        this.simTime,
        this.started ? this.physics.worldPos : undefined
      );
      this.particles.emitLipCurtain(this.waveField, this.simTime);
      this.particles.update(dt, this.waveField.getPeelSpeed());

      // Dynamic Surfer Heart Rate / Adrenaline BPM (spikes deep inside 20ft barrels & huge carves!)
      const targetBpm = this.started
        ? 96 +
          Math.min(1, Math.max(0, (this.physics.speed - 7) / 14)) * 28 +
          this.physics.pocketProximity * 18 +
          this.physics.barrelIntensity * 34 +
          (this.physics.phase === 'airborne' ? 18 : 0) +
          (this.physics.phase === 'wipeout' ? 22 : 0)
        : 88;
      this.surferBpm = THREE.MathUtils.lerp(this.surferBpm, targetBpm, Math.min(1, dt * 2.4));

      if (this.summaryDismissTimer > 0) {
        this.summaryDismissTimer -= dt;
        if (this.summaryDismissTimer <= 0) {
          this.scoring.lastWaveSummary = null;
        }
      }
    }

    const speedNorm = this.started ? Math.min(1, Math.max(0, (this.physics.speed - 7) / 14)) : 0;
    const isPovOrWater = this.started && (this.cameraRig.mode === 'pov' || this.cameraRig.mode === 'water');
    this.postFx.render({
      dt,
      time: this.simTime,
      isPovOrWater,
      barrelIntensity: this.started ? this.physics.barrelIntensity : 0,
      speedNorm,
    });

    // Push smooth HUD state ~15Hz so React UI stays ultra-lightweight
    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.065) {
      this.hudThrottle = 0;
      this.emitHud();
    }
  };

  private emitHud(): void {
    const profile = this.waveField.getProfileAtX(this.physics.x, this.simTime);
    const waveHeightFt = Math.round(profile.height * 3.28084 * 10) / 10;

    this.onHudUpdate({
      started: this.started,
      paused: this.paused,
      spotId: this.spotId,
      waveSize: this.waveSize,
      gameMode: this.gameMode,
      cameraMode: this.cameraRig.mode,
      muted: this.audio.muted,
      phase: this.physics.phase,
      speedKnots: Math.round(this.physics.speed * 1.94384),
      waveHeightFt,
      sectionHint: profile.sectionLabel,
      inBarrel: this.physics.inBarrel,
      barrelTime: this.physics.barrelTime,
      barrelIntensity: this.physics.barrelIntensity,
      pocketProximity: this.physics.pocketProximity,
      pumpMomentum: this.physics.pumpMomentum,
      bpm: Math.round(this.surferBpm),
      radarX: Math.max(-1, Math.min(1, (this.physics.x - 8) / 28)),
      radarU: Math.max(0, Math.min(1, (this.physics.u - 0.14) / 0.60)),
      radarHeading: this.physics.heading,
      currentWaveScore: this.scoring.currentWaveScore,
      bestWaveScore: this.scoring.bestWaveScore,
      waveCount: this.scoring.waveCount,
      maneuvers: this.scoring.maneuvers,
      heat: { ...this.scoring.heat },
      lastWaveSummary: this.scoring.lastWaveSummary,
    });
  }

  private readonly handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.cameraRig.resize(w / h);
    this.postFx.resize(w, h);
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (!this.keys.has(e.code) && e.code === 'Space') {
      this.keyPumpQueued = true;
    }
    this.keys.add(e.code);

    if (this.started) {
      if (e.code === 'KeyC') this.cycleCamera();
      if (e.code === 'KeyR') this.nextWave('next');
      if (e.code === 'KeyP' || e.code === 'Escape') this.togglePause();
      if (e.code === 'KeyM') this.toggleMute();
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.postFx.dispose();
    this.environment.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
