import { Vector3, MathUtils } from 'three';
import type { WaveSizeId } from '../types';
export const { clamp, smoothstep, damp } = MathUtils;
const { sin, cos, PI } = Math;
// The breaking point is the origin. The reef moves beneath it at peel speed.
// u measures travel across the face. Above 1 the sheet rolls over the rider.
export class Reef {
  distance = 0;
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
    const pulse = 0.68 * sin(0.057 * d) + 0.32 * sin(0.107 * d + 0.8);
    const h =
      this.height *
      (1 + 0.14 * pulse + 0.044 * sin(0.32 * d)) *
      (1 - 0.87 * smoothstep(x, 12, 52)) *
      (0.5 + 0.5 * smoothstep(x, -12, 1));
    const hollow = smoothstep(
      pulse +
        (this.tahiti ? 0.58 : 0) +
        (this.size === 'heavy' ? 0.32 : this.size === 'fun' ? -0.72 : 0),
      -0.14,
      0.78,
    );
    const broken = 1 - smoothstep(x, -6, 1);
    const curl =
      (1 - smoothstep(x, 3 + hollow * 3, 9 + hollow * 10)) *
      (0.08 + 0.92 * hollow);
    return { h, curl, broken, width: h * (1.75 - 0.69 * curl), x };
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
      z += h * (0.44 * curl * (1 - cos(arc)) - 0.78 * t * (1 - curl) ** 2);
    }
    const d = x + this.distance;
    const noise =
      sin(d * 1.7 + z * 2.3) +
      0.48 * sin(d * 3.8 - z * 4.6) +
      0.24 * cos(d * 7.8 + z * 9);
    const foam = broken * smoothstep(u, -0.35, 0.64);
    z += foam * h * (0.65 + 0.105 * noise) + 0.035 * sin(d * 0.62);
    y +=
      noise * (0.015 + 0.12 * foam + 0.095 * t * t) +
      (0.12 * sin(0.56 * z + this.distance * 0.47 + x * 0.16) +
        0.06 * sin(z * 1.44 - d * 0.32)) *
        (1 - smoothstep(u, -1, 0.15));
    return out.set(x, y, z);
  }
}
export class Ride {
  x = 7;
  u = 0.76;
  angle = -0.48;
  lean = 0;
  speed = 9;
  air = 0;
  vertical = 0;
  spin = 0;
  crash = 0;
  age = 0;
  tube = 0;
  beat = 96;
  boost = 0;
  rebound = 0;
  action = 'Drop in';
  timer = 1;
  position = new Vector3();
  reset(reef: Reef) {
    const beat = this.beat;
    Object.assign(this, new Ride(), { beat, speed: reef.peel + 1 });
    reef.point(reef.profile(this.x), this.u, this.position);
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
  ) {
    r.distance += r.peel * dt;
    this.age += dt;
    this.timer -= dt;
    if (this.crash > 0) {
      this.crash -= dt;
      this.position.y = damp(this.position.y, -0.6, 4, dt);
      if (this.crash <= 0) this.reset(r);
      return;
    }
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
        if (cos(this.spin) < -0.45) this.crash = 1.35;
        else this.move(Math.abs(this.spin) > 4.7 ? 'Air reverse' : 'Air');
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
      const target =
        r.peel + 0.13 + trim * 4.2 - 0.19 * (this.x - (r.tahiti ? 5 : 9));
      this.speed = clamp(
        this.speed +
          dt * (gravity + (target - this.speed) * 1.04 - 0.68 * this.lean ** 2),
        3,
        17,
      );
      this.u += (dt * this.speed * sin(this.angle)) / (p.h * 2.1 + 1);
      if (this.u > 0.96) {
        this.u = 0.96;
        if (this.angle > 1.65) {
          this.angle = -0.52;
          this.rebound = 0.32;
          this.move('Cutback');
        } else if (pump && this.speed > 5.4 && this.angle > 0.32) {
          this.air = 0.01;
          this.vertical = clamp(this.speed * 0.48, 3, 5.3);
          this.move('Launch');
        } else {
          this.angle = -0.25;
          this.rebound = 0.29;
          this.move('Lip snap');
        }
      }
      if (this.u < 0.045) {
        this.u = 0.045;
        this.angle = 0.15;
      }
    }
    this.x += dt * (this.speed * (this.air ? 1 : cos(this.angle)) - r.peel);
    const profile = r.profile(this.x);
    r.point(profile, this.u, this.position);
    this.position.y += this.air + 0.022;
    const covered =
      profile.curl > 0.72 &&
      this.u < 0.68 &&
      this.position.z + 0.15 < profile.h * (1.75 * profile.curl - 0.9) &&
      profile.h > 1.85 &&
      !this.air;
    this.tube = covered ? this.tube + dt : 0;
    if (this.x < -2.2 || this.x > 36) this.crash = 1.45;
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
