import { SPOTS } from '../config/spots.ts';
import type { SpotId } from '../types';
import { Vector3, MathUtils } from 'three';

export const { clamp, smoothstep, damp } = MathUtils;
const { sin, cos, PI } = Math;
// The breaking point is the origin. The reef moves beneath it at peel speed.
// u measures travel across the face. Above 1 the sheet rolls over the rider.
export class Reef {
  distance = 0;
  spot: SpotId = 'uluwatu';
  skip = false;
  get config() {
    return SPOTS[this.spot];
  }
  nextHeight() {
    return this.config.min + Math.random() * this.config.range;
  }
  select(spot: SpotId) {
    this.spot = spot;
    this.swell = [this.nextHeight(), this.nextHeight()];
    this.height = this.config.min + this.config.range * 0.52;
    this.distance = this.shift = 0;
    this.seed = 0;
  }
  height = 6.5;
  shift = 0;
  seed = 0;
  swell = [5, 7];
  get peel() {
    return this.config.peel + this.height * 0.7;
  }
  newSet() {
    this.seed = Math.random() * 200;
    this.distance = 0;
    this.height = this.swell.shift()!;
    this.swell.push(this.nextHeight());
    this.shift = this.skip ? 0 : -48;
  }
  profile(x: number) {
    const d = x + this.distance;
    const c = this.config;
    const peak = sin(0.07 * d + this.seed);
    const pulse = 0.082 * peak + 0.04 * cos(0.124 * d);
    const broken = 1 - smoothstep(x, -7, 3 + 1.15 * peak);
    const h =
      this.height *
      (0.38 + 0.62 * smoothstep(this.shift, -42, -9)) *
      (1 + pulse) *
      (1 - 0.64 * smoothstep(x, c.shoulder, 52)) *
      (1 - broken * 0.32);
    const curl =
      c.curl + c.throw * (1 - smoothstep(x, -1, c.reach + peak * 2.4));
    return { x, h, broken, curl, width: h * (c.width - 0.69 * curl) };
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
  x = 10;
  u = 0.86;
  angle = -1.16;
  speed = 0;
  lean = 0;
  turnRate = 0;
  spin = 0;
  air = 0;
  boost = 0;
  rebound = 0;
  position = new Vector3();
  normal = new Vector3(0, 1, 0);
  age = 0;
  beat = 92;
  timer = 0;
  action = '';
  approach = 5.3;
  stroke = 0;
  paddles = 0;
  popup = 0;
  wipe = 0;
  miss = false;
  float = 0;
  flight = 0;
  airtime = 0;
  launchSpeed = 0;
  launchAngle = 0;
  rotation = 0;
  turn = 0;
  cutbackHeld = false;
  danger = 0;
  get ready() {
    return this.approach > 0 && this.approach < 1.85;
  }
  get paddling() {
    return this.approach > 0;
  }
  reset(r: Reef) {
    r.newSet();
    Object.assign(this, new Ride(), { position: this.position });
    if (r.skip) {
      this.approach = 0;
      this.age = 0.65;
      this.u = 0.59;
      this.angle = -0.42;
      this.speed = r.peel + 1.8;
      this.move('Free surf');
    } else this.u = (r.shift + r.profile(this.x).width) / 6;
    this.place(r);
  }
  move(name: string) {
    this.action = name;
    this.timer = 1.2;
  }
  fall(missed = false) {
    this.miss = missed;
    this.wipe = missed ? 1.2 : 2.1;
    this.move(missed ? 'Missed wave' : 'Wipeout');
  }
  place(r: Reef) {
    const p = r.profile(this.x);
    r.point(p, this.u, this.position);
    this.position.z += r.shift;
    r.normal(this.x, clamp(this.u, 0, 0.985), this.normal);
    this.position.addScaledVector(this.normal, 0.075);
    this.position.y += this.air + (this.paddling ? 0.12 : this.popup * 0.22);
  }
  step(
    r: Reef,
    dt: number,
    steer: number,
    trim: number,
    pump: boolean,
    tap: boolean,
  ) {
    this.timer -= dt;
    if (this.wipe) {
      this.wipe = Math.max(0, this.wipe - dt);
      if (!this.miss) {
        this.u = damp(this.u, 0.05, 3, dt);
        this.air = Math.max(0, this.air - 6 * dt);
        this.place(r);
      }
      if (!this.wipe) this.reset(r);
      return;
    }
    if (this.paddling) {
      this.approach = Math.max(0, this.approach - dt);
      this.stroke = Math.max(0, this.stroke - dt);
      if (tap && this.stroke < 0.19) {
        this.stroke = 0.36;
        if (this.ready) this.paddles = Math.min(3, this.paddles + 1);
        else this.move('Too early');
      }
      const t = 1 - this.approach / 5.3;
      r.shift = -48 * (1 - t);
      const width = r.profile(this.x).width;
      const gap = -r.shift - width;
      this.u = gap > 0 ? -gap / 6 : 0.85 * smoothstep(-gap / width, 0, 1);
      this.place(r);
      if (!this.approach) {
        if (this.paddles < 3) this.fall(true);
        else {
          this.popup = 0.54;
          this.speed = r.peel + 2;
          this.move('Takeoff');
        }
      }
      return;
    }
    this.age += dt;
    if (trim > -0.4 || steer < 0.4) this.cutbackHeld = false;
    this.popup = Math.max(0, this.popup - dt);
    r.distance += dt * r.peel;
    const { h, width, curl } = r.profile(this.x);
    // Inclination and curvature of the rideable elliptical cross-section.
    const a = this.u * PI * 0.5;
    const rise = h * (1 - 0.32 * curl);
    const tangent = Math.hypot(rise * sin(a), width * cos(a));
    const slope = (rise * sin(a)) / tangent;
    const curvature = (rise * width) / tangent ** 3;

    this.boost = Math.max(0, this.boost - dt);
    this.rebound = Math.max(0, this.rebound - dt);
    // Pressure takes time to build. Unweighting and switching rails are faster.
    const loading =
      Math.abs(steer) > Math.abs(this.lean) && steer * this.lean >= 0;
    this.lean = damp(this.lean, steer, loading ? 5.2 : 10, dt);
    if (this.flight || this.float || this.turn || this.rebound)
      this.turnRate = 0;

    if (this.flight > 0) {
      this.flight = Math.max(0, this.flight - dt);
      const t = this.airtime - this.flight;
      const f = t / this.airtime;
      this.air = Math.max(0, t * (this.launchSpeed - 4.905 * t));

      this.u = 0.95 - 0.21 * f * f;
      this.angle = this.launchAngle * (1 - f) - 0.7 * f;
      this.rotation = clamp(this.rotation + steer * dt * 1.22, -1, 1);
      this.spin = this.rotation * 2 * PI;
      if (!this.flight) {
        this.air = 0;
        if (Math.abs(this.rotation) > 0.36 && Math.abs(this.rotation) < 0.64)
          this.fall();
        else this.move(Math.abs(this.rotation) >= 0.64 ? 'Air 360' : 'Air');
        this.spin = 0;
      }
    } else if (this.float > 0) {
      this.float = Math.max(0, this.float - dt);
      this.u = damp(this.u, 0.986, 8, dt);
      this.angle = damp(this.angle, 0, 10, dt);
      if (!this.float || steer < -0.4) {
        this.float = 0;
        this.angle = -0.65;
        this.rebound = 0.38;
      }
    } else if (this.turn > 0) {
      // Staying on the rail tightens the arc. A release opens it out.
      const rate = 0.92 + 0.34 * this.lean;
      this.turn = Math.max(0, this.turn - dt * rate);
      const t = 1 - this.turn / 1.38;
      this.angle = 2.78 * sin(t * PI);
      this.u = clamp(this.u + dt * rate * sin(t * PI * 2) * 0.49, 0.12, 0.91);
      if (!this.turn) this.move('Cutback');
    } else {
      if (tap && this.boost === 0 && this.u < 0.66) {
        this.boost = 0.48;
        this.speed += 1.85;
      }
      const prev = this.angle;
      if (this.rebound > 0) this.angle = damp(this.angle, -0.94, 8, dt);
      else if (this.age > 0.33) {
        // Bank changes the rate of turn. Pressure in the curved trough
        // adds grip, while gravity draws the nose down on a steep face.
        const load = clamp(
          (curvature * this.speed ** 2 * sin(prev) ** 2) / 9.81,
          0,
          1.6,
        );
        const grip = 0.84 + 0.26 * load + 0.34 * (1 - slope);
        const bank = this.lean * (0.62 + 0.38 * Math.abs(this.lean));
        const carve = bank * 3.9 * grip * clamp(12 / this.speed, 0.72, 1.32);
        const gravity = (9.81 * slope * cos(prev)) / this.speed;
        const lift = 0.68 * (1 - smoothstep(this.u, 0.1, 0.48));
        this.turnRate = damp(this.turnRate, carve + lift - gravity, 12, dt);
        const drag = 0.95 + 1.5 * (1 - Math.abs(this.lean));
        this.angle = clamp(
          prev + dt * (this.turnRate - drag * prev),
          -1.44,
          1.44,
        );
      }
      const target = r.peel + trim * 4.9 - 0.16 * (this.x - 11);
      this.speed = clamp(
        this.speed +
          dt *
            ((target - this.speed) * 1.44 -
              5.1 * slope * sin(this.angle) -
              0.63 * this.lean ** 2),
        4,
        21,
      );
      this.u += (dt * this.speed * sin(this.angle)) / (h * 1.79);
      if (this.u >= 0.95) {
        this.u = 0.95;
        if (pump && this.speed > 7.5) {
          // Resolve the speed directed up the ramp into vertical takeoff
          // and remaining down-line speed. Flight is relative to the moving face.
          this.launchAngle = this.angle;
          this.launchSpeed =
            this.speed * slope * (0.19 + 0.29 * Math.max(0, sin(this.angle)));
          this.airtime = this.flight = (2 * this.launchSpeed) / 9.81;
          this.speed = Math.sqrt(this.speed ** 2 - this.launchSpeed ** 2);

          this.rotation = 0;
          this.move('Launch');
        } else if (trim > 0.5) {
          this.float = 1.05;
          this.move('Floater');
        } else {
          this.rebound = 0.42;
          this.move('Snap');
        }
      }
      if (this.u < 0.055) {
        this.u = 0.055;
        if (steer < -0.9) {
          this.danger += dt;
          this.angle = damp(this.angle, 0, 14, dt);
          if (this.danger > 1.15) this.move('Turn up the face');
        } else {
          this.danger = 0;
          this.angle = damp(this.angle, 0.24, 7, dt);
        }
      } else this.danger = 0;
      if (prev < 0 && this.angle >= 0 && steer > 0.25 && this.u < 0.42)
        this.move('Bottom turn');
      if (
        trim < -0.55 &&
        this.lean > 0.55 &&
        steer > 0.4 &&
        this.u > 0.29 &&
        this.u < 0.72 &&
        this.x > 8 &&
        !this.rebound &&
        !this.cutbackHeld
      ) {
        this.cutbackHeld = true;
        this.turn = 1.38;
        this.move('Cutback');
      }
    }
    const along = this.flight || this.float ? 1 : cos(this.angle);
    const loss = this.speed * along - r.peel;
    const assisted = loss < 0 && trim > -0.5 && this.danger === 0;
    this.x +=
      dt * (this.turn > 0 ? 3.7 * along : assisted ? loss * 0.39 : loss);
    // Protect ordinary turns near the foam and slow the board on the flats.
    // Only a deliberate prolonged stall, dive or sideways landing loses the wave.
    if (
      this.x < 7 &&
      (trim > -0.8 ||
        this.u < 0.18 ||
        this.u > 0.72 ||
        this.turn > 0 ||
        this.rebound > 0 ||
        this.flight > 0 ||
        this.float > 0)
    ) {
      this.x += dt * (7 - this.x) * 2.9;
      this.x = Math.max(4.2, this.x);
    }
    if (this.x > 25) {
      this.x -= dt * (this.x - 25) * 2.4;
      this.speed = damp(this.speed, r.peel, 3, dt);
    }
    if (this.x < 2.4 || this.danger > 2.15) this.fall();
    this.x = clamp(this.x, 2.4, 29);
    this.place(r);
    this.beat = damp(
      this.beat,
      100 + this.speed * 2.7 + Math.abs(this.lean) * 18,
      0.55,
      dt,
    );
  }
}
