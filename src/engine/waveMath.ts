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

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Analytic breaking peeling ocean wave solver with TWO cleanly separated surfaces:
 *
 * 1) Main Wave Surface (evaluatePoint):
 *    Single-valued, non-self-intersecting concave bowl rising from flat trough (-z)
 *    to the sharp crest (z = 0, y = H) and sloping smoothly down the back (+z)
 *    to exact y = 0 at outer boundaries. Zero fold-back artifacts, seamless with ocean!
 *
 * 2) Dedicated Overhanging Pitching Lip / Barrel Arch (evaluateLipArch):
 *    Springs seamlessly from the wave crest (z = 0, y = H) and arcs FORWARD (-z)
 *    and DOWNWARD (-y) cleanly OVER the concave bowl — creating a genuine, wide-open
 *    hollow 3D barrel tunnel with real headroom and translucent emerald ceiling!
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
    const reefPhase = (this.reefDistance + x * 0.4) * 0.028 + time * 0.12;
    const primary = Math.sin(reefPhase);
    const secondary = Math.sin(reefPhase * 1.85 + 1.2) * 0.4;
    const combined = (primary + secondary) / 1.4;

    const heightMod = 1 + combined * 0.14 * drama;
    const curlMod = 1 + combined * 0.26 * drama;
    const effectiveCurl = this.spot.baseHollowness * this.waveSize.curlMult * curlMod;

    let sectionLabel = 'OPEN CARVE WALL';
    if (effectiveCurl > 0.96) {
      sectionLabel = 'HOLLOW BARREL SECTION';
    } else if (effectiveCurl > 0.72 && combined > 0.1) {
      sectionLabel = 'PITCHING POCKET';
    } else if (combined < -0.2) {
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

    // Smooth zero-height taper well before outer mesh boundaries (-58, +96)
    const edgeFadeLeft = smoothstep(-54, -26, x);
    const edgeFadeRight = 1 - smoothstep(shoulderLen + 4, 90, x);
    const edgeEnvelope = edgeFadeLeft * edgeFadeRight;

    const behindDrop = 1 - 0.3 * smoothstep(-2, -20, x);
    const shoulderTaper = 1 - 0.58 * smoothstep(10, shoulderLen + 10, x);
    const height = Math.max(0, baseH * heightMod * behindDrop * shoulderTaper * edgeEnvelope);

    // Strong curling barrel arch through the pocket (-10..+16), tapering smoothly onto the open shoulder
    const pocketBell = smoothstep(-18, -3, x) * (1 - smoothstep(7, shoulderLen * 0.58, x));
    const shoulderLip = 0.2 * (1 - smoothstep(12, shoulderLen, x)) * smoothstep(-6, 4, x);
    const rawCurl =
      (pocketBell + shoulderLip) *
      this.spot.baseHollowness *
      this.waveSize.curlMult *
      curlMod *
      edgeEnvelope;
    const curl = clamp(rawCurl, 0, 1.45);

    // Churning whitewater bore behind the pocket (x < -1)
    const broken = smoothstep(2.0, -5.5, x) * smoothstep(-53, -30, x);

    const steepness = clamp(
      (0.46 + 0.54 * (1 - smoothstep(4, shoulderLen * 0.85, x))) * edgeEnvelope,
      0.2,
      1.0
    );

    return { height, curl, broken, steepness, sectionLabel };
  }

  /**
   * Main non-self-intersecting concave wave face + sloping back.
   * u in [0, 1]:
   *   0.00..0.24 -> flat ocean trough (-42m .. -faceSpanZ)
   *   0.24..0.72 -> smooth concave surfable wave face (-faceSpanZ .. z = 0, y = H)
   *   0.72..1.00 -> sloping rear of wave (z = 0 .. +42m, y = 0)
   */
  public evaluatePoint(
    x: number,
    u: number,
    time: number
  ): { x: number; y: number; z: number; foam: number; thinness: number; curl: number; height: number } {
    const { height: H, curl, broken, steepness } = this.getProfileAtX(x, time);

    const uEdgeFade = smoothstep(0.0, 0.08, u) * (1 - smoothstep(0.92, 1.0, u));
    const ripplePhase = (x + this.reefDistance) * 0.13;
    const microRipple =
      (Math.sin(ripplePhase + u * 14.0 - time * 1.9) * 0.04 +
        Math.cos(ripplePhase * 0.55 - u * 8.0 + time * 1.3) * 0.025) *
      uEdgeFade *
      smoothstep(0.05, 0.8, H);

    // Width of the concave face scales cleanly with wave height
    const faceSpanZ = 3.8 + H * 2.55;

    let y = 0;
    let z = 0;
    let foam = 0;
    let thinness = 0;

    if (u <= 0.24) {
      const t = u / 0.24;
      z = -42.0 * (1 - t) + -faceSpanZ * t;
      // Subtle reef suction draw-down right at the base of hollow slabs
      const drawDown = -H * 0.08 * curl * Math.pow(t, 3);
      y = drawDown + microRipple;
      const washNoise = 0.5 + 0.5 * Math.sin((x + this.reefDistance) * 0.5 + t * 7.0 - time * 3.0);
      foam = broken * smoothstep(0.32, 0.98, t) * (0.72 + 0.28 * washNoise);
      thinness = 0.02;
    } else if (u <= 0.72) {
      // Main concave surfable wave wall!
      const s = (u - 0.24) / 0.48; // 0 (bottom trough) .. 1 (crest at z = 0, y = H)

      // Smooth concave bowl: gentle slope in trough turning steeply vertical near top crest
      const zCurve = Math.pow(s, 1.35 + 0.45 * steepness);
      z = -faceSpanZ * (1 - zCurve);

      // Height rises in a lush concave quarter-arc so there is generous barrel room!
      const yArc = Math.sin(s * Math.PI * 0.5);
      const yConcave = Math.pow(s, 1.55 + 0.35 * steepness);
      const yFace = H * (yConcave * 0.62 + yArc * 0.38);

      // Churning broken whitewater bore behind x < -2
      const boil =
        Math.sin((x + this.reefDistance) * 0.9 + s * 10.0 - time * 5.6) * 0.2 +
        Math.cos((x + this.reefDistance) * 1.6 - s * 7.0 + time * 4.2) * 0.14;
      const boreY = H * (0.28 + 0.66 * Math.pow(s, 0.72)) + boil * H * 0.2;

      y = yFace * (1 - broken * 0.6) + boreY * (broken * 0.6) + microRipple * (1 - s * 0.5);
      z -= broken * 1.4 * Math.sin(s * Math.PI * 0.7);

      // Foam at the very crest + heavy whitewater bore behind pocket
      const crestEdge = smoothstep(0.88, 1.0, s) * clamp(curl * 0.95, 0, 1);
      const boreFoam = broken * smoothstep(0.04, 0.32, s) * (0.86 + 0.14 * boil);
      foam = clamp(Math.max(crestEdge, boreFoam), 0, 1);

      // Thin backlit emerald ONLY near the upper third of the wall!
      thinness = Math.pow(smoothstep(0.45, 1.0, s), 1.8) * (1 - broken * 0.92);
    } else {
      // Smooth wave back sloping down into trailing sea + subtle secondary swell behind!
      const b = (u - 0.72) / 0.28; // 0 (crest at z=0) .. 1 (flat sea at z=+42)
      z = 42.0 * Math.pow(b, 1.25);

      const primaryBack = H * Math.pow(1 - b, 2.15);
      // Secondary ocean swell rolling in behind the main wave for realistic depth!
      const swell2 =
        H * 0.22 * Math.pow(Math.sin(clamp((b - 0.45) / 0.55, 0, 1) * Math.PI), 2.0) * smoothstep(0.2, 1.0, H);
      y = primaryBack + swell2 + microRipple * (1 - b);
      foam = broken * Math.pow(1 - b, 3.0) * 0.85;
      thinness = Math.pow(1 - b, 3.2) * 0.55 * (1 - broken * 0.85);
    }

    return { x, y, z, foam, thinness, curl, height: H };
  }

  /**
   * Dedicated Overhanging Pitching Lip / Barrel Arch Mesh!
   * Springs seamlessly from the wave crest (z = 0, y = H) and arcs FORWARD (-z)
   * and DOWNWARD (-y) cleanly ABOVE the concave face, leaving a wide-open
   * hollow tunnel with zero self-intersection!
   *
   * v in [0, 1]:
   *   0.0 -> attached seamlessly at crest (z = +0.25, y = H - 0.04)
   *   0.5 -> overhead barrel ceiling apex (projected forward & still high above surfer!)
   *   1.0 -> leading pitching lip tip curving downward into mist & falling curtain!
   */
  public evaluateLipArch(
    x: number,
    v: number,
    time: number
  ): { x: number; y: number; z: number; foam: number; thinness: number; visible: number } {
    const { height: H, curl, broken } = this.getProfileAtX(x, time);

    // Lip arch extends smoothly wherever curl > 0.18
    const lipPower = smoothstep(0.16, 0.52, curl) * smoothstep(0.3, 1.2, H);
    // Natural scalloped lip edge organic motion
    const edgeScallop =
      Math.sin((x + this.reefDistance) * 0.55 - time * 3.8) * 0.14 +
      Math.cos((x + this.reefDistance) * 1.15 + time * 2.4) * 0.08;

    // Throw radius scales naturally with wave height & hollowness:
    //  - Trestles (curl ~0.48): crisp 1.1m lip pitch right at the top (open carve wall!)
    //  - Uluwatu (curl ~1.0): generous 3.2m hollow barrel arch!
    //  - Teahupo'o (curl ~1.35): massive cavernous 5.2m reef slab tube!
    const throwZ = H * (0.25 + curl * 0.88) * lipPower;
    const dropY = H * (0.14 + Math.max(0, curl - 0.25) * 0.56) * lipPower;

    // True ballistic water-jet trajectory from the crest:
    // Forward velocity is steady (-z), vertical drops parabolically (-y = 0.5 g t^2)
    // with a slight upward crest lift at v = 0.15 so the ceiling arches HIGH overhead!
    const z = 0.22 * (1 - v) - throwZ * Math.pow(v, 0.92) + edgeScallop * v * 0.45;
    const archLift = H * 0.11 * Math.sin(v * Math.PI * 0.85) * lipPower;
    const ballisticDrop = dropY * Math.pow(v, 1.88);
    const y = Math.max(0.05, H - 0.03 * (1 - v) + archLift - ballisticDrop + edgeScallop * v * 0.25);

    // Bright frothy aerated foam right along the leading lip edge (v -> 1) + behind break
    const tipFoam = smoothstep(0.62, 0.98, v) * (0.75 + 0.25 * clamp(curl, 0, 1));
    const foam = clamp(Math.max(tipFoam, broken * 0.96), 0, 1);

    // Gorgeous glowing backlit emerald translucency right through the arching ceiling!
    const thinness = clamp((0.55 + 0.45 * Math.sin(v * Math.PI)) * (1 - broken * 0.82), 0, 1);

    return { x, y, z, foam, thinness, visible: lipPower };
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

    // Right-handed outward normal: T_x × T_u points UP (+Y) on flat water and OUT (-Z, +Y) on face!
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
    const lipTip = this.evaluateLipArch(x, 0.96, time);
    const roofMid = this.evaluateLipArch(x, 0.52, time);

    const inWhitewater = x < -4.2;
    const hasBarrelRoof = profile.curl >= 0.72 && !inWhitewater;
    // Surfer is tucked inside the barrel when their z is behind the pitching lip tip!
    const zBehindLip = surferPt.z > lipTip.z + 0.25;
    const onRideableLine = u >= 0.26 && u <= 0.62;
    const clearance = roofMid.y - (surferPt.y + 1.1);

    const isUnderLip = hasBarrelRoof && zBehindLip && onRideableLine && clearance > -0.35;

    const depthX = smoothstep(16, 1.5, x) * smoothstep(-4.6, -1.5, x);
    const depthCurl = smoothstep(0.7, 1.15, profile.curl);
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
