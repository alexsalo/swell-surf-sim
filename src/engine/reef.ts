import { Vector3, MathUtils } from 'three';
import type { WaveSizeId } from '../types';
export const { clamp, smoothstep, damp } = MathUtils;
const { sin, cos, PI } = Math;
// The breaking point is the origin. The reef moves beneath it at peel speed.
// u measures travel across the face. Above 1 the sheet rolls over the rider.
export class Reef {
  distance = 0;
  seed = 0;
  newSet() {
    this.seed = Math.floor(Math.random() * 65536);
    this.distance = this.tahiti ? -10 : -54;
  }
  // Fixed reef coordinates: a pinch seen ahead arrives at the board later.
  section(d: number) {
    d += this.tahiti ? 10 : 54;
    const index = Math.floor(d / 82);
    const rand = (a: number) => {
      const v = sin((index + this.seed) * 127.1 + a) * 43758.545;
      return v - Math.floor(v);
    };
    const offset = d - index * 82 - (46 + rand(1) * 14);
    const pinch =
      (1 - smoothstep(Math.abs(offset), 2, 13 + rand(2) * 8)) *
      (rand(3) < 0.3 ? 0.12 : 0.76 + rand(3) * 0.3);
    return {
      pinch,
      bend:
        sin(0.094 * d + this.seed) * 0.13 +
        sin(0.158 * d + this.seed * 0.71) * 0.09,
    };
  }
  tahiti = false;
  size: WaveSizeId = 'overhead';
  get height() {
    return (
      { fun: 1.7, overhead: 2.75, heavy: 4.35 }[this.size] *
      (this.tahiti ? 1.09 : 1)
    );
  }
  get peel() {
    return 6 + this.height * 0.91;
  }
  profile(x: number) {
    const d = this.distance + x;
    const { pinch, bend } = this.section(d);
    const pulse = bend + 0.68 * sin(0.057 * d) + 0.32 * sin(0.107 * d + 0.8);
    const h =
      this.height *
      (1 + 0.14 * pulse + 0.044 * sin(0.32 * d)) *
      (1 - 0.87 * smoothstep(x, 12, 52)) *
      (0.5 + 0.5 * smoothstep(x, -12, 1));
    const hollow = smoothstep(
      pulse +
        pinch * 1.52 +
        (this.tahiti ? 0.58 : 0) +
        (this.size === 'heavy' ? 0.32 : this.size === 'fun' ? -0.72 : 0),
      -0.14,
      0.78,
    );
    const broken = 1 - smoothstep(x, -6, 1);
    const curl =
      (1 - smoothstep(x, 3 + hollow * 4.9, 9 + hollow * 11)) *
      (0.08 + 0.92 * hollow * smoothstep(h, 1.65, 2.48));
    const closing = smoothstep(curl, 0.58, 0.98) * pinch;
    return { h, curl, closing, broken, width: h * (1.75 - 0.69 * curl), x };
  }
  // Keep a corridor between the trough, the pitching curtain and the lip.
  // Use the same profile for assisted steering and hard travel limits.
  limits(x: number) {
    const p = this.profile(x);
    const tube = smoothstep(p.curl, 0.36, 0.88);
    return { low: 0.105 + 0.19 * tube, high: 0.91 - 0.36 * tube, tube };
  }
  normal(x: number, u: number, out: Vector3) {
    const p = this.profile(x);
    const across = this.point(p, u + 0.012, new Vector3()).sub(
      this.point(p, u - 0.012, new Vector3()),
    );
    const along = this.point(this.profile(x + 0.21), u, new Vector3()).sub(
      this.point(this.profile(x - 0.21), u, new Vector3()),
    );
    return out.crossVectors(along, across).normalize();
  }
  point(p: ReturnType<Reef['profile']>, u: number, out: Vector3) {
    const { x, h, curl, broken, width } = p;
    const a = clamp(u, 0, 1) * PI * 0.5;
    const t = Math.max(0, u - 1) * (0.32 + 0.68 * curl * curl);
    const arc = t * 3.54;
    let y = h * (1 - cos(a)) * (1 - 0.32 * curl);
    let z = width * (1 - sin(a));
    if (u < 0) z -= u * 6;
    if (t > 0) {
      y +=
        h *
        (0.32 * curl * sin(arc) -
          0.55 * t * t * (1 - curl) -
          0.81 * curl * t ** 4);
      z += h * (0.54 * curl * (1 - cos(arc)) - 0.78 * t * (1 - curl) ** 2);
    }
    // A pinching section drives the ceiling down and the lip inward.
    if (t > 0) {
      y -= p.closing * h * smoothstep(t, 0, 0.43) * 0.81;
      z -= p.closing * h * smoothstep(t, 0, 0.75) * 0.45;
    }
    const d = x + this.distance;
    const noise =
      sin(d * 1.7 + z * 2.3) +
      0.48 * sin(d * 3.8 - z * 4.6) +
      0.24 * cos(d * 7.8 + z * 9);
    const foam = broken * smoothstep(u, -0.35, 0.64);
    z += foam * h * (0.65 + 0.105 * noise) + 0.035 * sin(d * 0.62);
    y +=
      noise * (0.015 + 0.12 * foam + 0.066 * t * t) +
      (0.12 * sin(0.56 * z + this.distance * 0.47 + x * 0.16) +
        0.06 * sin(z * 1.44 - d * 0.32)) *
        (1 - smoothstep(u, -1, 0.15));
    // The thrown lip frays into fingers. Keep noise off the rideable face.
    if (u > 1.52) {
      const fall = smoothstep(u, 1.52, 1.9) * curl;
      const finger =
        0.5 * sin(d * 4.4) + 0.32 * cos(d * 8.2) + 0.18 * sin(13.7 * d);
      y -= fall * h * (0.205 + 0.015 * finger);
      z += fall * (0.012 * finger + 0.012 * noise);
    }
    return out.set(x, y, z);
  }
}
export class Ride {
  wipe = 0;
  warning = false;
  x = 7;
  u = 0.76;
  angle = -0.48;
  lean = 0;
  speed = 9;
  air = 0;
  vertical = 0;
  spin = 0;
  normal = new Vector3(0, 1, 0);
  age = 0;
  tube = 0;
  beat = 96;
  boost = 0;
  rebound = 0;
  action = 'Drop in';
  timer = 1;
  position = new Vector3();
  contact(r: Reef) {
    this.x = clamp(this.x, 2.15, 27);
    const { low, high } = r.limits(this.x);
    this.u = clamp(this.u, low, high);
    r.normal(this.x, this.u, this.normal);
    r.point(r.profile(this.x), this.u, this.position);
    // Check the rails fore and aft against the concave face. A board held
    // tangent at the centre alone can bury its nose on a short, steep wave.
    let lift = 0.058 + 0.028 * Math.abs(this.lean);
    if (this.air < 0.2) {
      const forward = new Vector3(1, 0, 0)
        .projectOnPlane(this.normal)
        .normalize()
        .applyAxisAngle(this.normal, this.angle);
      const sample = new Vector3();
      for (const offset of [-0.91, -0.57, 0.57, 0.91]) {
        const p = r.profile(this.x + offset * forward.x);
        const y = this.position.y + offset * forward.y;
        const z = this.position.z + offset * forward.z;
        const a = Math.atan2(
          1 - z / p.width,
          1 - y / (p.h * (1 - 0.32 * p.curl)),
        );
        r.point(p, clamp((a * 2) / PI, 0, 1), sample);
        const gap =
          (sample.y - y) * this.normal.y + (sample.z - z) * this.normal.z;
        lift = Math.max(lift, gap - 0.175 * offset ** 4 + 0.027);
      }
    }
    this.position.addScaledVector(this.normal, Math.min(lift, 0.235));
    this.position.y += this.air;
  }
  reset(reef: Reef) {
    const beat = this.beat;
    Object.assign(this, new Ride(), {
      position: this.position,
      beat,
      speed: reef.peel + 1,
    });
    this.contact(reef);
  }
  move(name: string) {
    this.action = name;
    this.timer = 1.1;
  }
  step(
    r: Reef,
    dt: number,
    steer: number,
    trim: number,
    pump: boolean,
    tap: boolean,
    pov = false,
  ) {
    r.distance += r.peel * dt;
    if (this.wipe > 0) {
      this.wipe = Math.max(0, this.wipe - dt);
      if (!this.wipe) {
        r.newSet();
        this.reset(r);
      }
      return;
    }
    this.age += dt;
    this.timer -= dt;
    const { low, high, tube } = r.limits(this.x);
    const behind = pov ? 0 : 1 - smoothstep(this.x, 2.15, 5);
    const ahead = smoothstep(this.x, 20, 27);
    if (this.u > high - 0.08 && steer > 0 && tube > 0.2) steer *= 0.24;
    if (this.u < low + 0.085 && steer < 0) steer *= 0.18;
    const p = r.profile(this.x);
    this.rebound -= dt;
    this.lean = damp(this.lean, this.rebound > 0 ? -1 : steer, 9, dt);
    this.boost = Math.max(0, this.boost - dt);
    if (tap && this.boost === 0 && this.u < 0.83 && this.air === 0) {
      this.speed += this.u > 0.18 ? 1.55 : 0.65;
      this.boost = 0.48;
    }
    if (this.air > 0) {
      this.vertical -= 9.81 * dt;
      this.air = Math.max(0, this.air + this.vertical * dt);
      this.spin += steer * dt * 6.5;
      this.u -= dt * 0.42;
      this.angle = damp(this.angle, -0.64, 6, dt);
      if (!this.air) {
        if (cos(this.spin) < -0.45) {
          this.speed *= 0.87;
          this.move('Recovery');
        } else this.move(Math.abs(this.spin) > 4.7 ? 'Air reverse' : 'Air');
        this.spin = 0;
      }
    } else {
      const old = this.angle;
      this.angle += this.lean * (2.3 + 0.07 * this.speed + this.u) * dt;
      if (Math.abs(steer) < 0.05 && this.rebound <= 0)
        this.angle = damp(
          this.angle,
          this.age < 0.58 ? -0.34 : clamp((0.38 - this.u) * 0.82, -0.24, 0.24),
          3.6,
          dt,
        );
      // A loaded rail on the shoulder can turn the nose back toward the foam.
      const wrap = smoothstep(this.x, 10, 17);
      this.angle = clamp(this.angle, -1.39, 1.48 + wrap * 1.15);
      if (old < 1.62 && this.angle >= 1.62) this.move('Cutback');
      if (old < 0 && this.angle >= 0 && this.u < 0.32 && steer > 0.25)
        this.move('Bottom turn');
      const gravity = -5.3 * sin(this.angle) * sin(this.u * 1.57);
      const target = r.peel + trim * 5.6 - 0.036 * (this.x - 8);
      this.speed = clamp(
        this.speed +
          dt * (gravity + (target - this.speed) * 1.72 - 0.68 * this.lean ** 2),
        3,
        17,
      );
      this.u += (dt * this.speed * sin(this.angle)) / (p.h * 2.1 + 1);
      if (
        pov &&
        this.age > 0.85 &&
        tube > 0.83 &&
        (this.u > high || this.u < low) &&
        Math.abs(steer) > 0.3
      ) {
        this.wipe = 1.35;
      }
      if (this.u > high) {
        this.u = high;
        if (this.angle > 1.65) {
          this.angle = -0.52;
          this.rebound = 0.32;
          this.move('Cutback');
        } else if (
          pump &&
          tube < 0.08 &&
          this.speed > 5.4 &&
          this.angle > 0.32
        ) {
          this.air = 0.01;
          this.vertical = clamp(this.speed * 0.48, 3, 5.3);
          this.move('Launch');
        } else {
          this.angle = -0.25;
          this.rebound = 0.29;
          this.move(tube > 0.5 ? 'High line' : 'Lip snap');
        }
      }
      if (this.u < low) {
        this.u = low;
        this.angle = 0.36;
      }
    }
    const drift = this.speed * (this.air ? 1 : cos(this.angle)) - r.peel;
    // Release the rail at either end of the ride and ease back into the pocket.
    this.x +=
      dt *
      (drift * (1 - (drift < 0 ? behind : ahead)) + behind * 1.7 - ahead * 2);
    if (!this.air && behind > 0) {
      this.angle = damp(this.angle, 0, behind * 11, dt);
      this.speed = damp(this.speed, r.peel + 1.3, behind * 5, dt);
    }
    if (pov && this.x < 2.16) this.wipe = 1.35;
    this.contact(r);
    const profile = r.profile(this.x);

    const covered =
      profile.curl > 0.72 &&
      this.u < 0.68 &&
      this.position.z + 0.15 < profile.h * (1.75 * profile.curl - 0.9) &&
      profile.h > 1.85 &&
      !this.air;
    this.warning = false;
    if (pov && this.x < 14 && r.height > 1.95) {
      for (let m = 4; m <= 24; m += 3) {
        if (r.section(r.distance + this.x + m).pinch > 0.52)
          this.warning = true;
      }
      // Test the lip arc against the rider's head and shoulders.
      if (this.age > 1.75 && profile.curl > 0.65 && !this.air) {
        const lip = new Vector3();
        for (let j = 1; j <= 32; j++) {
          r.point(profile, 1 + j * 0.0279, lip);
          if (
            lip.z > this.position.z - 0.11 &&
            lip.z < this.position.z + 0.43 &&
            lip.y < this.position.y + 0.79 &&
            lip.y > this.position.y - 0.1
          ) {
            this.wipe = 1.35;
            break;
          }
        }
        if (profile.closing > 0.59) this.wipe = 1.35;
      }
    }
    this.tube = covered ? this.tube + dt : 0;

    this.beat = damp(
      this.beat,
      94 +
        this.speed * 2.8 +
        Math.abs(this.lean) * 25 +
        this.boost * 30 +
        (covered ? 23 : 0),
      0.45,
      dt,
    );
  }
}
