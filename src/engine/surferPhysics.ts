import * as THREE from 'three';
import type { InputState, SurferPhase } from '../types';
import { WaveField, type BarrelEnvelope, type WaveSurfaceSample } from './waveMath';
import type { SurferAnimState } from './surferModel';

export interface PhysicsCallbacks {
  onManeuver: (name: string, rawPoints: number, quality: 'good' | 'great' | 'epic', detail?: string) => void;
  onCarveSpray: (origin: THREE.Vector3, normal: THREE.Vector3, railLean: number, intensity: number) => void;
  onBarrelSpit: (x: number, y: number, z: number) => void;
  onSplash: (origin: THREE.Vector3, count?: number) => void;
  onWaveEnded: (reason: 'wipeout' | 'kickout') => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

/**
 * Authentic wave-face surfing physics & WSL maneuver recognition.
 *
 * State on the wave:
 *   x: position down-the-line relative to the breaking pocket (x = 0)
 *   u: position up the concave face (0.14 = flat trough, 0.50 = sweet mid-wall, 0.72 = lip)
 *   heading: angle on the wave face (0 = straight down the line +X, +PI/3 = climbing up face +u, -PI/3 = diving into trough -u)
 *   speed: board speed over water (m/s), typically 7..21 m/s (~14..41 knots)
 */
export class SurferPhysics {
  public phase: SurferPhase = 'dropin';
  public x = 10;
  public u = 0.62;
  public heading = -0.35; // radians: + climbs up face, - drops toward trough
  public speed = 10.5;
  public railLean = 0; // -1..+1
  public turnRate = 0;
  public crouch = 0.25;
  public pumpMomentum = 0;
  public pumpCooldown = 0;
  public dropInTimer = 0;
  public wipeoutTimer = 0;
  public worldPos = new THREE.Vector3();
  public worldQuat = new THREE.Quaternion();
  public surfaceSample!: WaveSurfaceSample;
  public barrel!: BarrelEnvelope;

  // Air physics state
  public airPos = new THREE.Vector3();
  public airVel = new THREE.Vector3();
  public airTime = 0;
  public airSpinAccum = 0;
  public airPeakHeight = 0;

  // Barrel & maneuver trackers
  public inBarrel = false;
  public barrelTime = 0;
  public longestBarrelThisWave = 0;
  public barrelIntensity = 0;
  public topSpeedKnots = 0;
  public pocketProximity = 0.5;

  private lastManeuverTime = -10;
  private hadDeepBottomTurn = false;
  private bottomTurnExpiry = 0;
  private wasOutOnShoulder = false;
  private floaterTime = 0;
  private waveElapsed = 0;
  private barrelSpitTriggered = false;
  private wipeoutSpinAngle = 0;

  private readonly basisMat = new THREE.Matrix4();
  private readonly yawQuat = new THREE.Quaternion();
  private readonly rollQuat = new THREE.Quaternion();
  private readonly pitchQuat = new THREE.Quaternion();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly forwardAxis = new THREE.Vector3(1, 0, 0);
  private readonly rightAxis = new THREE.Vector3(0, 0, 1);

  public resetWave(waveField: WaveField, time: number): void {
    this.phase = 'dropin';
    this.x = 12.0;
    this.u = 0.48;
    this.heading = -0.28; // Dropping cleanly down the open concave face!
    this.speed = waveField.getPeelSpeed() * 0.94;
    this.railLean = -0.25;
    this.turnRate = 0;
    this.crouch = 0.35;
    this.pumpMomentum = 0.2;
    this.pumpCooldown = 0;
    this.dropInTimer = 1.05;
    this.wipeoutTimer = 0;
    this.airTime = 0;
    this.airSpinAccum = 0;
    this.inBarrel = false;
    this.barrelTime = 0;
    this.longestBarrelThisWave = 0;
    this.barrelIntensity = 0;
    this.topSpeedKnots = 0;
    this.hadDeepBottomTurn = false;
    this.wasOutOnShoulder = false;
    this.floaterTime = 0;
    this.waveElapsed = 0;
    this.barrelSpitTriggered = false;
    this.lastManeuverTime = -5;

    this.surfaceSample = waveField.sampleSurface(this.x, this.u, time);
    this.barrel = waveField.getBarrelEnvelope(this.x, this.u, time);
    this.worldPos.set(this.surfaceSample.x, this.surfaceSample.y, this.surfaceSample.z);
    this.syncTransform();
  }

  public getAnimState(input: InputState): SurferAnimState {
    return {
      railLean: this.railLean,
      crouch: this.crouch,
      turnRate: this.turnRate,
      speedNorm: clamp((this.speed - 6) / 14, 0, 1),
      inBarrel: this.inBarrel,
      airborne: this.phase === 'airborne',
      grabbing: this.phase === 'airborne' && input.grabPressed,
      wipeoutSpin: this.wipeoutSpinAngle,
    };
  }

  public step(
    dt: number,
    time: number,
    waveField: WaveField,
    input: InputState,
    callbacks: PhysicsCallbacks
  ): void {
    this.waveElapsed += dt;
    this.pumpCooldown = Math.max(0, this.pumpCooldown - dt);
    this.bottomTurnExpiry = Math.max(0, this.bottomTurnExpiry - dt);
    if (this.bottomTurnExpiry <= 0) this.hadDeepBottomTurn = false;

    const peelSpeed = waveField.getPeelSpeed();

    // Advance the reef scroll so ocean, cliffs, and buoys fly past smoothly
    waveField.reefDistance += peelSpeed * dt;

    if (this.phase === 'wipeout') {
      this.stepWipeout(dt, time, waveField, callbacks);
      return;
    }

    if (this.phase === 'airborne') {
      this.stepAirborne(dt, time, waveField, input, peelSpeed, callbacks);
      return;
    }

    // Drop-in transition (smooth 1s automated pop-up into full control)
    let steer = input.steer;
    let trim = input.trim;
    if (this.phase === 'dropin') {
      this.dropInTimer -= dt;
      // Allow player to steer immediately during drop-in, gently assisting the bottom sweep
      steer = steer * 0.85 + (this.dropInTimer > 0.45 ? -0.22 : 0.25);
      if (this.dropInTimer <= 0) {
        this.phase = 'riding';
      }
    }

    // 1. Rail Lean & Turning Physics (carving rail-to-rail!)
    const targetRail = clamp(steer, -1, 1);
    const railResponse = 8.5;
    this.railLean = THREE.MathUtils.lerp(this.railLean, targetRail, Math.min(1, dt * railResponse));

    // Higher speed & steeper wave face give crisper carving turn authority
    const speedFactor = clamp(this.speed / 13.5, 0.55, 1.35);
    const maxTurnRate = 2.65 * speedFactor;
    const prevHeading = this.heading;
    this.turnRate = this.railLean * maxTurnRate;
    this.heading = clamp(this.heading + this.turnRate * dt, -1.22, 1.28);

    // Gentle self-centering drift toward down-the-line when neutral on steep wall
    if (Math.abs(targetRail) < 0.05) {
      this.heading = THREE.MathUtils.lerp(this.heading, 0, Math.min(1, dt * 1.05));
    }

    // 2. Speed Dynamics: Gravity on slope + Pocket energy + Pumping + Stall/Drag
    const sample = waveField.sampleSurface(this.x, this.u, time);
    this.surfaceSample = sample;

    // Slope gravity: diving down the face (-heading) generates massive speed!
    // Climbing up (+heading) spends speed to launch toward the lip.
    const slopeSteepness = 1 - clamp(sample.ny, 0, 1); // 0 = flat, ~0.85 = near vertical
    const gravityAccel = -Math.sin(this.heading) * (8.8 + slopeSteepness * 14.5);

    // Wave pocket energy boost (strongest in the critical zone x in [-1, 16])
    const pocketZone =
      Math.exp(-Math.pow((this.x - 6.5) / 13.0, 2)) *
      (this.u > 0.26 && this.u < 0.72 ? 1.0 : 0.45);
    this.pocketProximity = clamp(pocketZone, 0, 1);
    const pocketPush = (2.8 + pocketZone * 5.4) * waveField.waveSize.speedMult;

    // Forward trim (accelerate) vs. Stall (brake cleanly into the barrel!)
    const trimForce = trim > 0 ? trim * 4.2 : trim * 7.8;

    // Rhythmic pumping (`Space` on the mid/upper face)
    if (input.pumpJustPressed && this.pumpCooldown <= 0 && this.u > 0.25 && this.u < 0.68) {
      this.pumpMomentum = Math.min(1, this.pumpMomentum + 0.55);
      this.speed += 2.65;
      this.pumpCooldown = 0.46;
      this.crouch = 0.85;
    }
    this.pumpMomentum = Math.max(0, this.pumpMomentum - dt * 0.32);

    // Hydrodynamic drag + carving rail drag (hard snaps scrub speed while throwing huge spray!)
    const carveDrag = Math.abs(this.railLean) * Math.abs(this.turnRate) * 0.58;
    const shoulderDrag = this.x > 34 ? (this.x - 34) * 0.14 : 0;
    const baseDrag = 0.022 * this.speed * this.speed;

    this.speed = clamp(
      this.speed + (gravityAccel + pocketPush + trimForce - carveDrag - shoulderDrag - baseDrag) * dt,
      5.2,
      23.5
    );

    const knots = this.speed * 1.94384;
    if (knots > this.topSpeedKnots) this.topSpeedKnots = knots;

    // 3. Advance (x, u) along the wave surface!
    // Down-the-line velocity relative to the breaking curl (x = 0):
    // When board forward speed cos(heading)*speed > peelSpeed, you race ahead toward shoulder (+x).
    // When you stall or carve steeply up/down, you drift back toward the pocket (-x)!
    const vDownLine = Math.cos(this.heading) * this.speed;
    const dx = (vDownLine - peelSpeed * 0.94) * dt;

    // Cross-face velocity (up/down the concave wall)
    const faceArcMeters = Math.max(4.5, sample.height * 2.15 + 3.2);
    const du = ((Math.sin(this.heading) * this.speed) / faceArcMeters) * 0.44 * dt;

    this.x = clamp(this.x + dx, -18, 66);
    this.u = clamp(this.u + du, 0.14, 0.745);

    // Resample exact wave surface & barrel envelope at updated (x, u)
    this.surfaceSample = waveField.sampleSurface(this.x, this.u, time);
    this.barrel = waveField.getBarrelEnvelope(this.x, this.u, time);

    // 4. Lip Launch / Airs!
    // If climbing fast into the upper lip (`u >= 0.70`) and pressing Space (or hitting a steep ramp fast)
    if (
      this.phase === 'riding' &&
      this.u >= 0.695 &&
      this.heading > 0.32 &&
      this.speed > 11.8 &&
      (input.pumpJustPressed || (input.pumpPressed && this.u >= 0.725))
    ) {
      this.launchAir(waveField, callbacks);
      return;
    }

    // Soft top crest boundary: if hitting the top without popping an air, bounce into a lip snap or floater!
    if (this.u >= 0.735 && this.heading > 0.08) {
      this.u = 0.735;
      // Floater over curling lip vs crisp top turn
      if (this.barrel.curl > 0.65 && Math.abs(this.heading) < 0.45) {
        this.floaterTime += dt;
        if (this.floaterTime > 0.45 && this.canScore()) {
          this.registerManeuver('LIP FLOATER', 1.45, 'great', `${Math.round(knots)} kt`, callbacks);
          this.floaterTime = 0;
        }
      }
      this.heading = Math.min(this.heading, 0.04);
    } else {
      this.floaterTime = Math.max(0, this.floaterTime - dt * 2);
    }

    // Soft bottom trough clamp
    if (this.u <= 0.16 && this.heading < 0) {
      this.heading = Math.max(this.heading, -0.05);
    }

    // 5. Dynamic Crouch Animation (deepest in barrel, bottom turns, and pumps)
    const targetCrouch = this.barrel.isUnderLip
      ? 0.92
      : clamp(
          0.24 +
            Math.abs(this.railLean) * 0.42 +
            (this.u < 0.36 ? 0.25 : 0) +
            this.pumpMomentum * 0.25,
          0.18,
          0.95
        );
    this.crouch = THREE.MathUtils.lerp(this.crouch, targetCrouch, Math.min(1, dt * 8));

    // 6. Barrel Riding Detection, Scoring & Spit!
    if (this.barrel.isUnderLip && this.barrel.tubeDepth > 0.12) {
      this.inBarrel = true;
      this.barrelTime += dt;
      this.barrelIntensity = THREE.MathUtils.lerp(
        this.barrelIntensity,
        clamp(this.barrel.tubeDepth * 1.15, 0.25, 1),
        Math.min(1, dt * 6)
      );
      if (this.barrelTime > this.longestBarrelThisWave) {
        this.longestBarrelThisWave = this.barrelTime;
      }
    } else {
      // Clean exit out of a real barrel!
      if (this.inBarrel && this.barrelTime >= 0.75 && !this.barrel.inWhitewater) {
        const secs = this.barrelTime;
        const quality: 'good' | 'great' | 'epic' =
          secs >= 2.6 ? 'epic' : secs >= 1.5 ? 'great' : 'good';
        const pts = clamp(1.35 + secs * 0.95, 1.4, 5.2);
        const label = secs >= 2.5 ? 'DEEP BARREL + SPIT' : 'CLEAN BARREL EXIT';
        this.registerManeuver(label, pts, quality, `${secs.toFixed(1)}s tube`, callbacks);
        if (secs >= 1.4 && !this.barrelSpitTriggered) {
          this.barrelSpitTriggered = true;
          callbacks.onBarrelSpit(
            this.surfaceSample.x,
            this.surfaceSample.y + 1.1,
            this.surfaceSample.z
          );
        }
      }
      this.inBarrel = false;
      this.barrelTime = 0;
      this.barrelSpitTriggered = false;
      this.barrelIntensity = THREE.MathUtils.lerp(this.barrelIntensity, 0, Math.min(1, dt * 5));
    }

    // 7. Wipeout Checks (caught deep behind broken whitewater, or slammed by heavy lip!)
    const crushedByWhitewater = this.x < -6.2;
    const lipSlam =
      this.barrel.curl > 0.95 &&
      this.u > 0.66 &&
      this.x > -2.5 &&
      this.x < 5.5 &&
      this.barrel.clearance < -0.42;

    if (this.phase === 'riding' && (crushedByWhitewater || lipSlam)) {
      this.triggerWipeout(callbacks);
      return;
    }

    // Kick-out if the surfer drifts completely off the flat shoulder far from the wave
    if (this.phase === 'riding' && this.x > 61 && this.speed < 7.2) {
      callbacks.onWaveEnded('kickout');
      return;
    }

    // 8. Maneuver Recognition (WSL Championship Tour moves!)
    this.detectManeuvers(prevHeading, callbacks);

    // 9. Rooster-tail carving spray when leaning hard at speed
    const carvePower = Math.abs(this.railLean) * clamp((this.speed - 7.5) / 10, 0, 1);
    if (carvePower > 0.24) {
      const tailPos = new THREE.Vector3(
        this.surfaceSample.x - 0.65,
        this.surfaceSample.y,
        this.surfaceSample.z
      );
      const nVec = new THREE.Vector3(
        this.surfaceSample.nx,
        this.surfaceSample.ny,
        this.surfaceSample.nz
      );
      callbacks.onCarveSpray(tailPos, nVec, this.railLean, carvePower);
    }

    this.worldPos.set(this.surfaceSample.x, this.surfaceSample.y, this.surfaceSample.z);
    this.syncTransform();
  }

  private launchAir(waveField: WaveField, callbacks: PhysicsCallbacks): void {
    this.phase = 'airborne';
    this.airTime = 0;
    this.airSpinAccum = 0;
    this.airPos.set(this.surfaceSample.x, this.surfaceSample.y + 0.15, this.surfaceSample.z);
    this.airPeakHeight = this.airPos.y;

    const launchSpeed = clamp(this.speed, 11, 21);
    // Project upward & slightly shoreward (-z) off the pitching lip
    const peelSpeed = waveField.getPeelSpeed();
    this.airVel.set(
      Math.cos(this.heading) * launchSpeed - peelSpeed * 0.85 + 2.2,
      5.8 + (launchSpeed - 11) * 0.42 + this.surfaceSample.curl * 1.4,
      -3.8 - Math.sin(this.heading) * 2.4
    );
    callbacks.onSplash(this.airPos, 18);
  }

  private stepAirborne(
    dt: number,
    time: number,
    waveField: WaveField,
    input: InputState,
    peelSpeed: number,
    callbacks: PhysicsCallbacks
  ): void {
    this.airTime += dt;
    this.airVel.y -= 13.2 * dt; // Crisp athletic hang-time gravity
    this.airPos.addScaledVector(this.airVel, dt);
    if (this.airPos.y > this.airPeakHeight) this.airPeakHeight = this.airPos.y;

    // Spin & tweak in mid-air
    const spinRate = input.steer * 5.8;
    this.airSpinAccum += spinRate * dt;
    this.railLean = THREE.MathUtils.lerp(this.railLean, input.steer, Math.min(1, dt * 8));

    // Estimate corresponding wave u under the airborne surfer
    const approxSample = waveField.sampleSurface(this.airPos.x, 0.48, time);
    const surfX = clamp(this.airPos.x, -12, 62);
    // Find best matching u on wave face near airPos.z
    let bestU = 0.45;
    let bestDist = Infinity;
    for (let uTest = 0.18; uTest <= 0.72; uTest += 0.04) {
      const pt = waveField.evaluatePoint(surfX, uTest, time);
      const d = Math.abs(pt.z - this.airPos.z);
      if (d < bestDist) {
        bestDist = d;
        bestU = uTest;
      }
    }
    const landingSample = waveField.sampleSurface(surfX, bestU, time);

    this.worldPos.copy(this.airPos);
    // Orient board cleanly through the air arc + spin
    const pitchAngle = clamp(this.airVel.y * 0.08, -0.55, 0.55);
    this.worldQuat.setFromEuler(
      new THREE.Euler(this.railLean * 0.45, this.airSpinAccum, pitchAngle, 'YXZ')
    );

    // Check landing!
    if (this.airTime > 0.25 && this.airPos.y <= landingSample.y + 0.12) {
      this.x = surfX;
      this.u = bestU;
      this.surfaceSample = landingSample;
      this.barrel = waveField.getBarrelEnvelope(this.x, this.u, time);
      this.phase = 'riding';
      this.heading = -0.35; // Ride out smoothly down the face
      this.speed = clamp(Math.max(this.speed, peelSpeed * 1.05), 10.5, 20);
      this.crouch = 0.85; // Absorb landing in knees!

      const airLift = Math.max(0.4, this.airPeakHeight - approxSample.y);
      const absSpin = Math.abs(this.airSpinAccum);
      const isReverse = absSpin > 2.4;
      const is360 = absSpin > 4.6;
      const label = is360
        ? 'FULL ROTATION AIR'
        : isReverse
          ? 'AIR REVERSE'
          : input.grabPressed
            ? 'STALEFISH AIR'
            : 'LIP LAUNCH AIR';
      const pts = clamp(1.8 + airLift * 0.65 + (is360 ? 1.8 : isReverse ? 1.0 : 0.2), 1.8, 4.8);
      const quality: 'good' | 'great' | 'epic' =
        is360 || pts >= 3.4 ? 'epic' : isReverse || pts >= 2.4 ? 'great' : 'good';

      this.registerManeuver(label, pts, quality, `${airLift.toFixed(1)}m boost`, callbacks);
      callbacks.onSplash(this.airPos, 24);
      this.worldPos.set(landingSample.x, landingSample.y, landingSample.z);
      this.syncTransform();
    }
  }

  private triggerWipeout(callbacks: PhysicsCallbacks): void {
    this.phase = 'wipeout';
    this.wipeoutTimer = 1.65;
    this.inBarrel = false;
    this.barrelIntensity = 0;
    callbacks.onSplash(this.worldPos, 36);
  }

  private stepWipeout(
    dt: number,
    time: number,
    waveField: WaveField,
    callbacks: PhysicsCallbacks
  ): void {
    this.wipeoutTimer -= dt;
    this.wipeoutSpinAngle += dt * 7.5;
    this.x -= dt * 4.2;
    this.u = THREE.MathUtils.lerp(this.u, 0.28, dt * 2.5);
    this.surfaceSample = waveField.sampleSurface(clamp(this.x, -30, 50), this.u, time);
    this.worldPos.set(
      this.surfaceSample.x,
      this.surfaceSample.y - 0.15,
      this.surfaceSample.z
    );
    this.worldQuat.setFromEuler(
      new THREE.Euler(this.wipeoutSpinAngle * 0.7, this.wipeoutSpinAngle, this.wipeoutSpinAngle * 0.5)
    );

    if (this.wipeoutTimer <= 0) {
      callbacks.onWaveEnded('wipeout');
    }
  }

  private canScore(): boolean {
    return this.waveElapsed - this.lastManeuverTime > 1.15;
  }

  private registerManeuver(
    name: string,
    points: number,
    quality: 'good' | 'great' | 'epic',
    detail: string | undefined,
    callbacks: PhysicsCallbacks
  ): void {
    this.lastManeuverTime = this.waveElapsed;
    // Pocket multiplier: critical turns close to the curl score bigger!
    const criticalBonus = 1 + this.pocketProximity * 0.35;
    callbacks.onManeuver(name, points * criticalBonus, quality, detail);
  }

  private detectManeuvers(prevHeading: number, callbacks: PhysicsCallbacks): void {
    if (this.inBarrel || this.phase !== 'riding') return;

    const knots = Math.round(this.speed * 1.94384);

    // Track when surfer goes out onto the open shoulder for a Roundhouse Cutback
    if (this.x > 18) {
      this.wasOutOnShoulder = true;
    }

    // 1. Deep Bottom Turn: low in the trough/bowl turning sharply back up the wall
    if (
      this.u < 0.38 &&
      prevHeading <= 0.12 &&
      this.heading > 0.12 &&
      this.railLean > 0.45 &&
      this.speed > 10.5
    ) {
      this.hadDeepBottomTurn = true;
      this.bottomTurnExpiry = 2.8;
      if (this.canScore()) {
        this.registerManeuver('DEEP BOTTOM TURN', 0.95, 'good', `${knots} kt`, callbacks);
      }
    }

    // 2. Vertical Lip Snap / Power Carve: high on the face snapping hard back down!
    if (
      this.u > 0.57 &&
      prevHeading >= -0.06 &&
      this.heading < -0.06 &&
      this.railLean < -0.52 &&
      this.speed > 9.5
    ) {
      if (this.canScore()) {
        const isCriticalLip = this.u > 0.64 && this.x < 18;
        const combo = this.hadDeepBottomTurn;
        const name = isCriticalLip
          ? combo
            ? 'VERTICAL LIP SNAP'
            : 'CRITICAL TOP TURN'
          : 'POWER CARVE';
        const pts = (isCriticalLip ? 2.15 : 1.45) + (combo ? 0.55 : 0);
        const quality: 'good' | 'great' | 'epic' =
          isCriticalLip && combo ? 'epic' : isCriticalLip ? 'great' : 'good';
        this.registerManeuver(name, pts, quality, `${knots} kt`, callbacks);
        this.hadDeepBottomTurn = false;
      }
    }

    // 3. Roundhouse Cutback: returning from wide shoulder back into the pocket!
    if (
      this.wasOutOnShoulder &&
      this.x < 13 &&
      Math.abs(this.railLean) > 0.5 &&
      this.speed > 9.5 &&
      this.canScore()
    ) {
      this.wasOutOnShoulder = false;
      this.registerManeuver('ROUNDHOUSE CUTBACK', 1.95, 'great', 'Back to pocket', callbacks);
    }
  }

  private syncTransform(): void {
    // Base tangent orientation aligned to the curved wave face
    WaveField.buildSurfaceBasis(this.surfaceSample, this.basisMat);
    this.worldQuat.setFromRotationMatrix(this.basisMat);

    // Yaw board along the surfer's heading on the wave face
    this.yawQuat.setFromAxisAngle(this.upAxis, -this.heading);
    this.worldQuat.multiply(this.yawQuat);

    // Bite the rail into the face according to lean
    this.rollQuat.setFromAxisAngle(this.forwardAxis, this.railLean * 0.42);
    this.worldQuat.multiply(this.rollQuat);

    // Slight nose lift at high speed / during stall
    const pitch = clamp((this.speed - 10) * 0.014, -0.06, 0.14);
    this.pitchQuat.setFromAxisAngle(this.rightAxis, pitch);
    this.worldQuat.multiply(this.pitchQuat);
  }
}
