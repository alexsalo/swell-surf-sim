import * as THREE from 'three';
import type { SpotConfig, WaveSizeConfig } from '../types';

export interface WaveSurfaceSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  tx: number;
  ty: number;
  tz: number;
  ux: number;
  uy: number;
  uz: number;
  height: number;
  curl: number;
  foam: number;
  thinness: number;
}

export interface BarrelEnvelope {
  height: number;
  curl: number;
  lipY: number;
  lipZ: number;
  ceilingY: number;
  isUnderLip: boolean;
  clearance: number;
  tubeDepth: number;
  inWhitewater: boolean;
  sectionLabel: string;
}

export interface LipArchSample {
  x: number;
  y: number;
  z: number;
  foam: number;
  thinness: number;
  visible: number;
  thickness: number;
  v: number;
  impactFactor: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * High-realism analytic breaking reef-wave solver tuned so the surfer genuinely rides
 * INSIDE a towering, steeply scooped Teahupo'o emerald glass barrel tunnel!
 *
 * Cross-section geometry (at heavy Teahupo'o H ≈ 5.7m):
 *   - Steep concave face width: faceSpanZ ≈ 11.2m (sweet mid-face riding line at z ≈ -2.6m, y ≈ 1.3m)
 *   - Massive overhanging barrel arch: springs from crest (z = 0, y = 5.7m), crowns at y ≈ 6.3m
 *     directly overhead, and pitches far forward to z ≈ -7.4m, plunging down to y ≈ 0.05m
 *     to enclose a TRUE 360° oval liquid-glass barrel tunnel framing the sunny channel exit!
 */
export class WaveField {
  public spot: SpotConfig;
  public waveSize: WaveSizeConfig;
  public reefDistance = 0;

  constructor(spot: SpotConfig, waveSize: WaveSizeConfig) {
    this.spot = spot;
    this.waveSize = waveSize;
  }

  public configure(spot: SpotConfig, waveSize: WaveSizeConfig): void {
    this.spot = spot;
    this.waveSize = waveSize;
  }

  public getPeelSpeed(): number {
    return this.spot.peelSpeed * this.waveSize.speedMult;
  }

  public getNominalHeightMeters(): number {
    return this.spot.baseHeight * this.waveSize.heightMult;
  }

  public getSectionPulse(x: number, time: number): {
    heightMod: number;
    curlMod: number;
    sectionLabel: string;
  } {
    const drama = this.spot.sectionDrama;
    const reefPhase = (this.reefDistance + x * 0.34) * 0.025 + time * 0.1;
    const primary = Math.sin(reefPhase);
    const secondary = Math.sin(reefPhase * 1.85 + 1.1) * 0.35;
    const combined = (primary + secondary) / 1.35;

    const heightMod = 1 + combined * 0.11 * drama;
    const curlMod = 1 + combined * 0.18 * drama;
    const effectiveCurl = this.spot.baseHollowness * this.waveSize.curlMult * curlMod;

    let sectionLabel = 'OPEN CARVE WALL';
    if (effectiveCurl > 0.96) {
      sectionLabel = 'HOLLOW BARREL SECTION';
    } else if (effectiveCurl > 0.72 && combined > 0.05) {
      sectionLabel = 'PITCHING POCKET';
    } else if (combined < -0.22) {
      sectionLabel = 'WIDE CARVE SHOULDER';
    } else if (this.spot.id === 'trestles' && combined > 0.05) {
      sectionLabel = 'STEEP LIP / AIR RAMP';
    }

    return { heightMod, curlMod, sectionLabel };
  }

  public getProfileAtX(x: number, time: number): {
    height: number;
    curl: number;
    broken: number;
    steepness: number;
    sectionLabel: string;
  } {
    const baseH = this.getNominalHeightMeters();
    const shoulderLen = this.spot.shoulderLength;
    const { heightMod, curlMod, sectionLabel } = this.getSectionPulse(x, time);

    const edgeFadeLeft = smoothstep(-54, -26, x);
    const edgeFadeRight = 1 - smoothstep(shoulderLen + 6, 90, x);
    const edgeEnvelope = edgeFadeLeft * edgeFadeRight;

    const behindDrop = 1 - 0.25 * smoothstep(-3, -22, x);
    const shoulderTaper = 1 - 0.55 * smoothstep(18, shoulderLen + 16, x);
    const height = Math.max(0, baseH * heightMod * behindDrop * shoulderTaper * edgeEnvelope);

    // Long, dramatic hollow barrel tunnel running from x = -18 through x = +26!
    const pocketBell = smoothstep(-18, -3, x) * (1 - smoothstep(18, shoulderLen * 0.8, x));
    const shoulderLip = 0.25 * (1 - smoothstep(20, shoulderLen, x)) * smoothstep(-6, 6, x);
    const rawCurl =
      (pocketBell + shoulderLip) *
      this.spot.baseHollowness *
      this.waveSize.curlMult *
      curlMod *
      edgeEnvelope;
    const curl = clamp(rawCurl, 0, 1.55);

    const broken = smoothstep(1.2, -6.5, x) * smoothstep(-53, -30, x);

    const steepness = clamp(
      (0.56 + 0.44 * (1 - smoothstep(8, shoulderLen * 0.85, x))) * edgeEnvelope,
      0.24,
      1.0
    );

    return { height, curl, broken, steepness, sectionLabel };
  }

  /**
   * Main non-self-intersecting TRUE DEEP-CONCAVE wave wall + turquoise reef trough + back.
   */
  public evaluatePoint(
    x: number,
    u: number,
    time: number
  ): { x: number; y: number; z: number; foam: number; thinness: number; curl: number; height: number } {
    const { height: H, curl, broken, steepness } = this.getProfileAtX(x, time);

    const uEdgeFade = smoothstep(0.0, 0.08, u) * (1 - smoothstep(0.92, 1.0, u));
    const ripplePhase = (x + this.reefDistance) * 0.14;
    const microRipple =
      (Math.sin(ripplePhase + u * 11.0 - time * 1.75) * 0.032 +
        Math.cos(ripplePhase * 0.52 - u * 7.0 + time * 1.15) * 0.02) *
      uEdgeFade *
      smoothstep(0.08, 0.9, H);

    // Steep, tightly scooped reef wave width so the rider sits squarely INSIDE the overhanging tube!
    const faceSpanZ = 2.6 + H * 1.52;

    let y = 0;
    let z = 0;
    let foam = 0;
    let thinness = 0;

    if (u <= 0.24) {
      const t = u / 0.24;
      z = -42.0 * (1 - t) + -faceSpanZ * t;
      // Signature Teahupo'o below-sea-level reef suction draw-down in trough
      const drawDown = -H * 0.09 * clamp(curl, 0, 1.35) * Math.pow(t, 2.8);
      y = drawDown + microRipple;

      // Crisp frothy wash strictly where the lip impacts out at z ≈ -lipThrow (-6..-8m) & behind pocket!
      const washNoise =
        0.5 +
        0.35 * Math.sin((x + this.reefDistance) * 0.55 + t * 8.0 - time * 3.4) +
        0.15 * Math.cos((x + this.reefDistance) * 1.2 - time * 4.8);
      foam = clamp(broken * smoothstep(0.35, 0.96, t) * (0.72 + 0.28 * washNoise), 0, 1);
      thinness = 0.02;
    } else if (u <= 0.72) {
      const s = (u - 0.24) / 0.48; // 0 (bottom trough) .. 1 (vertical crest at z = 0, y = H)

      // Deep C-shaped quarter-pipe bowl curving smoothly from horizontal trough to vertical wall!
      const zExp = 1.38 + 0.28 * steepness;
      z = -faceSpanZ * Math.pow(1 - s, zExp);

      const yExp = 1.78 + 0.32 * steepness;
      const drawDownBase = -H * 0.09 * clamp(curl, 0, 1.35) * Math.pow(1 - s, 3.0);
      const yFace = drawDownBase + H * Math.pow(s, yExp);

      const boil =
        Math.sin((x + this.reefDistance) * 0.85 + s * 9.5 - time * 5.8) * 0.22 +
        Math.cos((x + this.reefDistance) * 1.55 - s * 6.5 + time * 4.3) * 0.14;
      const boreY = H * (0.24 + 0.7 * Math.pow(s, 0.82)) + boil * H * 0.18;

      y = yFace * (1 - broken * 0.62) + boreY * (broken * 0.62) + microRipple * (1 - s * 0.45);
      z -= broken * 1.35 * Math.sin(s * Math.PI * 0.72);

      // Keep the glassy concave face CRYSTAL CLEAR emerald — zero seam line where lip arches off crest!
      const crestEdge = smoothstep(0.95, 1.0, s) * clamp(curl * 0.45, 0, 0.45) * (1 - smoothstep(0.42, 0.72, curl));
      const boreFoam = broken * smoothstep(0.05, 0.30, s) * (0.86 + 0.14 * boil);
      foam = clamp(Math.max(crestEdge, boreFoam), 0, 1);

      // Jewel-emerald backlit thinness climbs smoothly across upper wall
      thinness = Math.pow(smoothstep(0.36, 1.0, s), 1.55) * (1 - broken * 0.9);
    } else {
      const b = (u - 0.72) / 0.28;
      z = 42.0 * Math.pow(b, 1.22);

      const primaryBack = H * Math.pow(1 - b, 2.05);
      const swell2 =
        H *
        0.24 *
        Math.pow(Math.sin(clamp((b - 0.42) / 0.58, 0, 1) * Math.PI), 2.0) *
        smoothstep(0.2, 1.0, H);
      y = primaryBack + swell2 + microRipple * (1 - b);
      foam = broken * Math.pow(1 - b, 2.8) * 0.82;
      thinness = Math.pow(1 - b, 2.8) * 0.55 * (1 - broken * 0.85);
    }

    return { x, y, z, foam, thinness, curl, height: H };
  }

  /**
   * Volumetric Thick Overhanging Teahupo'o Barrel Lip Arch!
   * Progressively plunges from right next to the surfer (x <= 4: full vertical curtain)
   * to wide-open pitching arch down the line (x = 8..24) — framing an iconic oval
   * "keyhole" window looking out onto the sunlit Tahiti channel, boats, and mountains!
   */
  public evaluateLipArch(x: number, v: number, time: number): LipArchSample {
    const { height: H, curl, broken } = this.getProfileAtX(x, time);

    const lipPower = smoothstep(0.14, 0.44, curl) * smoothstep(0.28, 1.0, H);

    const edgeScallop =
      Math.sin((x + this.reefDistance) * 0.42 - time * 3.4) * 0.10 +
      Math.cos((x + this.reefDistance) * 0.95 + time * 2.1) * 0.05;

    // Progressive peel plunge: deep curtain behind/beside surfer, opening into a glorious oval keyhole ahead!
    const plungeProgress = smoothstep(26, 2.5, x);

    // Wide generous barrel arch throwing cleanly over the surfer's riding line!
    const throwZ = H * (0.36 + curl * (0.58 + 0.24 * plungeProgress)) * lipPower;
    const dropFrac = clamp((0.18 + Math.max(0, curl - 0.2) * 0.78) * (0.36 + 0.64 * plungeProgress), 0, 0.98);
    const dropY = H * dropFrac * lipPower;

    // Overlap v=0 root seamlessly down into the upper concave crest so ZERO sky slit ever appears!
    const z = 0.12 * (1 - v) - throwZ * Math.pow(v, 0.84) + edgeScallop * v * 0.28;
    const archLift = H * (0.19 + 0.05 * clamp(curl - 0.8, 0, 0.6)) * Math.sin(v * Math.PI * 0.78) * lipPower;
    const ballisticDrop = dropY * Math.pow(v, 2.05);
    const rootTuck = 0.28 * Math.pow(1 - v, 4.0);
    const y = Math.max(0.02, H - rootTuck + archLift - ballisticDrop + edgeScallop * v * 0.14);

    // Signature heavy Teahupo'o rounded slab thickness
    const slabWeight = this.spot.id === 'teahupoo' ? 1.2 : this.spot.id === 'uluwatu' ? 0.88 : 0.62;
    const thicknessProfile = 0.42 + 0.58 * Math.sin(v * Math.PI * 0.86) + 0.2 * smoothstep(0.8, 1.0, v);
    const thickness = H * 0.075 * slabWeight * thicknessProfile * lipPower;

    // Keep the arching barrel ceiling CRYSTAL GLASS! Frothy foam only right at the plunging edge & broken bore
    const impactFactor = smoothstep(0.82, 1.0, v) * smoothstep(0.65, 1.15, curl) * plungeProgress;
    const tipFoam = smoothstep(0.86, 1.0, v) * (0.48 + 0.42 * plungeProgress) * clamp(curl, 0, 1);
    const foam = clamp(Math.max(tipFoam, broken * 0.92), 0, 1);

    const thinness = clamp((0.46 + 0.54 * Math.sin(v * Math.PI * 0.92)) * (1 - broken * 0.82), 0, 1);

    return { x, y, z, foam, thinness, visible: lipPower, thickness, v, impactFactor };
  }

  public sampleSurface(x: number, u: number, time: number): WaveSurfaceSample {
    const epsX = 0.16;
    const epsU = 0.004;

    const p = this.evaluatePoint(x, u, time);
    const px = this.evaluatePoint(x + epsX, u, time);
    const pu = this.evaluatePoint(x, clamp(u + epsU, 0, 1), time);

    let tx = px.x - p.x;
    let ty = px.y - p.y;
    let tz = px.z - p.z;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;

    let ux = pu.x - p.x;
    let uy = pu.y - p.y;
    let uz = pu.z - p.z;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;

    let nx = ty * uz - tz * uy;
    let ny = tz * ux - tx * uz;
    let nz = tx * uy - ty * ux;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }

    return {
      x: p.x,
      y: p.y,
      z: p.z,
      nx,
      ny,
      nz,
      tx,
      ty,
      tz,
      ux,
      uy,
      uz,
      height: p.height,
      curl: p.curl,
      foam: p.foam,
      thinness: p.thinness,
    };
  }

  public getBarrelEnvelope(x: number, u: number, time: number): BarrelEnvelope {
    const profile = this.getProfileAtX(x, time);
    const surferPt = this.evaluatePoint(x, u, time);
    const lipTip = this.evaluateLipArch(x, 0.95, time);
    const roofMid = this.evaluateLipArch(x, 0.45, time);

    const inWhitewater = x < -4.5;
    const hasBarrelRoof = profile.curl >= 0.68 && !inWhitewater;
    const zBehindLip = surferPt.z > lipTip.z + 0.15;
    const onRideableLine = u >= 0.24 && u <= 0.64;
    const clearance = roofMid.y - (surferPt.y + 1.05);

    const isUnderLip = hasBarrelRoof && zBehindLip && onRideableLine && clearance > -0.35;

    const depthX = smoothstep(24, 2.0, x) * smoothstep(-4.8, -1.2, x);
    const depthCurl = smoothstep(0.68, 1.15, profile.curl);
    const tubeDepth = isUnderLip ? clamp(depthX * depthCurl, 0, 1) : 0;

    return {
      height: profile.height,
      curl: profile.curl,
      lipY: lipTip.y,
      lipZ: lipTip.z,
      ceilingY: roofMid.y,
      isUnderLip,
      clearance,
      tubeDepth,
      inWhitewater,
      sectionLabel: profile.sectionLabel,
    };
  }

  public static buildSurfaceBasis(sample: WaveSurfaceSample, outMat: THREE.Matrix4): THREE.Matrix4 {
    const right = new THREE.Vector3(sample.tx, sample.ty, sample.tz).normalize();
    const up = new THREE.Vector3(sample.nx, sample.ny, sample.nz).normalize();
    const forward = new THREE.Vector3().crossVectors(up, right).normalize();
    right.crossVectors(forward, up).normalize();
    outMat.makeBasis(right, up, forward);
    return outMat;
  }
}
