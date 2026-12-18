import * as T from 'three';
import type { CameraModeId, HudSnapshot, SpotId, WaveSizeId } from '../types';
import { Reef, Ride, damp } from './reef';
import { Sea } from './sea';
import { Rider } from './rider';

export class SurfGame {
  scene = new T.Scene();
  camera = new T.PerspectiveCamera(54, 1, 0.035, 600);
  renderer = new T.WebGLRenderer({ antialias: true });
  reef = new Reef();
  ride = new Ride();
  sea = new Sea(this.scene);
  rider = new Rider(this.scene);
  keys = new Set<string>();
  cam: CameraModeId;
  started = false;
  paused = false;
  muted = false;
  stick = 0;
  trim = 0;
  pump = false;
  tap = false;
  tuck = 0;
  orbit = 0;
  last = performance.now();
  hudAt = 0;
  frame = 0;
  cut = true;
  audio?: AudioContext;
  gain?: GainNode;
  filter?: BiquadFilterNode;
  constructor(
    private host: HTMLElement,
    opts: { spot: SpotId; size: WaveSizeId; cam: CameraModeId },
    private emit: (s: HudSnapshot) => void,
  ) {
    this.reef.tahiti = opts.spot === 'teahupoo';
    this.reef.size = opts.size;
    this.cam = opts.cam;
    host.append(this.renderer.domElement);
    const sun = new T.DirectionalLight(0xffd6a4, 3);
    sun.position.set(4, 6, -3);
    this.scene.add(sun, new T.HemisphereLight(0xfff6ea, 0x78cace, 1.9));
    this.resize();
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.key);
    window.addEventListener('keyup', this.release);
    window.addEventListener('blur', this.blur);
    this.frame = requestAnimationFrame(this.loop);
  }
  resize = () => {
    const w = this.host.clientWidth,
      h = this.host.clientHeight;
    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, 2, Math.sqrt(3900000 / (w * h))),
    );
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };
  key = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (!this.started) {
      if (e.code === 'Enter' && e.target === document.body) this.startSession();
      return;
    }
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.code);
    if (this.audio?.state === 'suspended') void this.audio.resume();
    if (e.code === 'Space') this.tap = true;
    if (e.code === 'KeyC') this.cycleCamera();
    if (e.code === 'KeyR') this.nextWave();
    if (e.code === 'KeyM') this.toggleMute();
    if (['KeyP', 'Escape'].includes(e.code)) this.togglePause();
  };
  release = (e: KeyboardEvent) => this.keys.delete(e.code);
  blur = () => {
    this.keys.clear();
    this.stick = this.trim = 0;
    this.tap = this.pump = false;
  };
  setTouchInput(a: number, b: number) {
    this.stick = a;
    this.trim = b;
  }
  triggerTouchPump(v: boolean) {
    this.pump = v;
    if (v) this.tap = true;
  }
  setSpot(s: SpotId) {
    this.reef.tahiti = s === 'teahupoo';
    this.sync();
  }
  setWaveSize(s: WaveSizeId) {
    this.reef.size = s;
    this.sync();
  }
  setCameraMode(c: CameraModeId) {
    this.cam = c;
    this.cut = true;
    this.sync();
  }
  cycleCamera() {
    this.setCameraMode(this.cam === 'pov' ? 'drone' : 'pov');
  }
  togglePause() {
    this.paused = !this.paused;
    this.blur();
    this.sync();
  }
  toggleMute() {
    this.muted = !this.muted;
    if (!this.muted) this.sound();
    this.sync();
  }
  returnToMenu() {
    this.started = this.paused = false;
    this.cut = true;
    this.sync();
  }
  nextWave() {
    this.reef.newSet();
    this.ride.reset(this.reef);
    this.rider.trail.fill(-100);
    this.cut = true;
  }
  startSession() {
    this.started = true;
    this.paused = false;
    this.sound();
    this.rider.trail.fill(-100);
    this.reef.newSet();
    this.ride.reset(this.reef);
    this.cut = true;
    this.sync();
  }
  sync() {
    const q = new URLSearchParams({
      spot: this.reef.tahiti ? 'teahupoo' : 'uluwatu',
      size: this.reef.size,
      cam: this.cam,
      mode: 'freesurf',
    });
    if (this.started) q.set('autostart', '1');
    history.replaceState(null, '', '?' + q);
    this.hudAt = 0;
  }
  sound() {
    if (!this.audio) {
      const a = (this.audio = new AudioContext());
      const buffer = a.createBuffer(1, a.sampleRate * 4, a.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++)
        samples[i] = Math.random() * 2 - 1;
      const source = a.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      this.gain = a.createGain();
      this.gain.gain.value = 0;
      this.filter = a.createBiquadFilter();
      source.connect(this.filter).connect(this.gain).connect(a.destination);
      source.start();
    }
    void this.audio.resume();
  }
  loop = (now: number) => {
    const dt = Math.min(0.067, (now - this.last) / 1000);
    this.last = now;
    const b = this.ride,
      r = this.reef,
      c = this.camera,
      p = b.position;
    const pov = this.started && this.cam === 'pov';
    if (!this.paused) {
      if (this.started) {
        const held = (a: string, key: string) =>
          Number(this.keys.has('Arrow' + a) || this.keys.has('Key' + key));
        const steer = this.stick || held('Right', 'D') - held('Left', 'A');
        const trim = this.trim || held('Up', 'W') - held('Down', 'S');
        const steps = Math.max(1, Math.ceil(dt * 90));
        for (let i = 0; i < steps; i++)
          b.step(
            r,
            dt / steps,
            steer,
            trim,
            this.pump || this.keys.has('Space'),
            this.tap && i === 0,
            pov,
          );
        if (b.wipe) {
          this.cut = true;
          this.rider.trail.fill(-100);
        }
        this.tap = false;
        this.rider.update(r, b, dt, pov);
      } else r.distance += dt * 2;
      if (this.started) this.sea.uniforms.rider.value.copy(p);
      else this.sea.uniforms.rider.value.y = -100;
      this.sea.update(r);
      this.sea.reflect(this.renderer, this.scene);
    }
    this.rider.root.visible = this.started;
    this.rider.drops.visible = this.started;

    const target = new T.Vector3(),
      eye = new T.Vector3(),
      h = r.height;
    if (!this.started) {
      eye.set(21 + 1.4 * Math.sin(now * 0.00022), h * 0.48 + 0.38, 3.35);
      target.set(5, h * 0.42, 1.9);
    } else if (pov) {
      this.tuck = damp(this.tuck, b.tube ? 1 : 0, 6, dt);
      eye
        .copy(p)
        .add(
          new T.Vector3(
            -0.23,
            0.95 - 0.16 * Math.abs(b.lean) - this.tuck * 0.29,
            0.18 + b.normal.z * 0.34,
          ),
        );
      target
        .copy(p)
        .add(
          new T.Vector3(
            4,
            0.02 + b.angle * 0.85 + this.tuck * 1.04,
            -1.8 * b.angle + 0.16 + this.tuck * 0.21,
          ),
        );
    } else {
      const desired = T.MathUtils.smoothstep(r.profile(b.x).curl, 0.05, 0.4);
      this.orbit = this.cut ? desired : damp(this.orbit, desired, 6.2, dt);
      const hollow = this.orbit;
      eye
        .copy(p)
        .add(
          new T.Vector3(
            -4.1 + 9.4 * hollow,
            0.91 + (1 - hollow) * (1.15 + h * 0.3),
            0.14 + (5 + h * 0.39) * (1 - hollow),
          ),
        );
      target
        .copy(p)
        .add(
          new T.Vector3(Math.min(c.aspect, 1.7) * (1 - hollow), 0.71, -0.28),
        );
    }
    c.position.lerp(eye, this.cut || pov ? 1 : 1 - Math.exp(-dt * 8));
    if (this.started) {
      c.position.y = Math.max(c.position.y, 0.54);
      if (pov) this.sea.clearView(c.position, p);
      else {
        const range = this.sea.clearView(c.position, p);
        if (range < 2.8) {
          // The outside orbit is blocked. Frame the rider from down the line.
          c.position.copy(p).add(new T.Vector3(4.6, 0.79, 0.22));
          this.sea.clearView(c.position, p);
          target.copy(p).add(new T.Vector3(0, 0.54, 0.12));
          this.orbit = 1;
        }
      }
    }
    c.lookAt(target);
    if (pov) c.rotateZ(-b.lean * 0.16);
    c.fov = pov ? 88 + b.speed * 0.52 + this.tuck * 13 : this.started ? 52 : 48;
    c.updateProjectionMatrix();
    this.cut = false;
    if (this.audio) {
      this.gain!.gain.setTargetAtTime(
        this.muted || this.paused || !this.started ? 0 : 0.16 + b.speed * 0.012,
        this.audio.currentTime,
        0.12,
      );
      this.filter!.frequency.setTargetAtTime(
        b.tube ? 410 : 650 + b.speed * 89 + 650 * Math.abs(b.lean),
        this.audio.currentTime,
        0.11,
      );
    }
    if (!this.paused) this.renderer.render(this.scene, c);
    if (now >= this.hudAt) {
      this.hudAt = now + 70;
      const profile = r.profile(b.x);
      this.emit({
        started: this.started,
        paused: this.paused,
        spotId: r.tahiti ? 'teahupoo' : 'uluwatu',
        cameraMode: this.cam,
        waveSize: r.size,
        muted: this.muted,
        phase: b.wipe ? 'wipeout' : 'ride',
        warning: b.warning && pov,
        speedKnots: b.speed * 1.94384,
        waveHeightFt: profile.h * 3.28,
        sectionHint:
          b.timer > 0
            ? b.action
            : profile.curl > 0.76
              ? 'Hollow'
              : b.x > 14
                ? 'Shoulder'
                : 'Open face',
        inBarrel: b.tube > 0,
        barrelTime: b.tube,
        bpm: Math.round(b.beat),
        downLine: b.x,
        face: b.u,
      });
    }
    this.frame = requestAnimationFrame(this.loop);
  };
  dispose() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('keydown', this.key);
    window.removeEventListener('keyup', this.release);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('blur', this.blur);
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points) {
        o.geometry.dispose();
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    this.sea.environment.dispose();
    this.sea.profiles.dispose();
    this.sea.uniforms.panorama.value.dispose();
    this.rider.skin?.skeleton.dispose();
    this.rider.root.removeFromParent();
    this.sea.uniforms.noiseMap.value.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    void this.audio?.close();
  }
}
