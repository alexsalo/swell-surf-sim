import { axes, resolution, type Quality, type Layout } from '../config/input';
import * as T from 'three';
import type { HudSnapshot, SpotId } from '../types';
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
  sun = new T.DirectionalLight(0xffffff, 3);
  keys = new Set<string>();

  layout: Layout = 'directional';
  quality: Quality = 'native';
  started = false;
  paused = false;
  muted = false;
  stick = 0;
  trim = 0;
  pump = false;
  tap = false;
  zoom = 24;
  focus = new T.Vector3();
  last = performance.now();
  hudAt = 0;
  frame = 0;
  cut = true;
  audio?: AudioContext;
  gain?: GainNode;
  filter?: BiquadFilterNode;
  constructor(
    private host: HTMLElement,
    opts: { spot: SpotId; skip: boolean },
    private emit: (s: HudSnapshot) => void,
  ) {
    this.reef.select(opts.spot);
    this.reef.skip = opts.skip;
    host.append(this.renderer.domElement);
    this.sun.position.set(4, 6, -3);
    const skyLight = new T.HemisphereLight(0xe4efff, 0x73bfc8, 1.82);
    this.sun.layers.enable(1);
    skyLight.layers.enable(1);
    this.scene.add(this.sun, skyLight);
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
      Math.min(
        this.quality === 'ultra'
          ? Math.max(1.5, devicePixelRatio * 1.25)
          : devicePixelRatio,
        Math.sqrt(resolution[this.quality] / Math.max(1, w * h)),
      ),
    );
    this.renderer.setSize(w, h);
    this.sea.uniforms.pixelScale.value = this.renderer.domElement.height / 720;
    this.rider.pixelScale.value = this.sea.uniforms.pixelScale.value;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.paused) this.renderer.render(this.scene, this.camera);
  };
  key = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (!this.started) {
      if (e.code === 'Enter' && e.target === document.body) this.startSession();
      return;
    }
    if (this.paused && e.code !== 'KeyP' && e.code !== 'Escape') return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    this.keys.add(e.code);
    if (this.audio?.state === 'suspended') void this.audio.resume();
    if (e.code === 'Space') this.tap = true;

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
    this.reef.select(s);
    this.cut = true;
    this.sync();
  }
  toggleSkip() {
    this.reef.skip = !this.reef.skip;
    try {
      localStorage.setItem('swell-skip', this.reef.skip ? '1' : '0');
    } catch {}
    if (this.reef.skip && this.started && this.ride.paddling) this.nextWave();
    this.sync();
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
    this.reef.select(this.reef.spot);
    this.blur();
    this.cut = true;
    this.sync();
  }
  nextWave() {
    this.ride.reset(this.reef);
    this.rider.trail.fill(-100);
    this.cut = true;
  }
  startSession() {
    this.started = true;
    this.paused = false;
    this.sound();
    this.rider.trail.fill(-100);

    this.ride.reset(this.reef);
    this.cut = true;
    this.sync();
  }
  sync() {
    const q = new URLSearchParams({
      spot: this.reef.spot,
      skip: this.reef.skip ? '1' : '0',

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

    if (!this.paused) {
      if (this.started) {
        const [steer, trim] = axes(
          this.layout,
          this.keys,
          this.stick,
          this.trim,
        );
        const steps = Math.max(1, Math.ceil(dt * 120));
        const wasWiped = b.wipe > 0;
        for (let i = 0; i < steps; i++)
          b.step(
            r,
            dt / steps,
            steer,
            trim,
            this.pump || this.keys.has('Space'),
            this.tap && i === 0,
          );
        if (wasWiped && !b.wipe) this.cut = true;
        this.tap = false;
        this.rider.update(r, b, dt, this.cut);
      } else r.distance += dt * 2;
      if (this.started) {
        this.sea.uniforms.rider.value.copy(this.rider.root.position);
        this.sea.uniforms.boardAxis.value
          .set(1, 0, 0)
          .applyQuaternion(this.rider.root.quaternion);
      } else this.sea.uniforms.rider.value.y = -100;
      this.sun.color.set(r.config.sun);
      if (r.spot === 'jaws') this.sun.position.set(-6.1, 6.8, -4.7);
      else if (r.spot === 'teahupoo') this.sun.position.set(8.7, 3.6, -4.2);
      else this.sun.position.set(4.1, 1.6, -9.2);
      this.sea.update(r, dt);
      this.sea.reflect(this.renderer, this.scene);
    }
    this.rider.root.visible = this.started;
    this.rider.drops.visible = this.started;
    if (this.started && !this.paused)
      this.sea.reflectRider(this.renderer, this.scene);

    // Shore-mounted long lens: pan across the wall with a constant azimuth.
    const h = r.height;
    const frame = new T.Vector3(
      this.started ? p.x + Math.min(0.25, c.aspect * 0.2) - p.z * 0.15 : 6,
      this.started ? Math.max(2.25, h * 0.425 + p.y * 0.33) : h * 0.565,
      this.started ? p.z * 0.48 : 3,
    );
    if (!this.paused)
      this.focus.lerp(frame, this.cut ? 1 : 1 - Math.exp(-dt * 4.6));
    c.position.copy(this.focus).add(new T.Vector3(11, 3.1, 34));
    c.lookAt(this.focus);
    this.zoom = damp(
      this.zoom,
      this.started
        ? b.paddling
          ? 22 + (h - 6) * 0.85
          : 12.8 + h * 1.28
        : 22 + h * 0.68,
      2.5,
      dt,
    );
    c.fov = this.zoom + Math.max(0, 1 - c.aspect) * 13;
    c.updateProjectionMatrix();
    if (!this.paused) this.cut = false;
    if (this.audio) {
      this.gain!.gain.setTargetAtTime(
        this.muted || this.paused || !this.started
          ? 0
          : b.wipe && !b.miss
            ? 0.72
            : 0.16 + b.speed * 0.012,
        this.audio.currentTime,
        0.12,
      );
      this.filter!.frequency.setTargetAtTime(
        b.wipe ? 390 : 650 + b.speed * 89 + 650 * Math.abs(b.lean),
        this.audio.currentTime,
        0.11,
      );
    }
    if (!this.paused) this.renderer.render(this.scene, c);
    if (now >= this.hudAt) {
      this.hudAt = now + 70;

      this.emit({
        started: this.started,
        paused: this.paused,
        spotId: r.spot,
        skip: r.skip,
        muted: this.muted,
        phase: b.wipe
          ? b.miss
            ? 'miss'
            : 'wipeout'
          : b.paddling
            ? 'paddle'
            : 'ride',
        approach: b.approach,
        paddles: b.paddles,
        speedKnots: b.speed * 1.94384,
        waveHeightFt: r.height * 3.28,
        sectionHint: b.timer > 0 ? b.action : 'Free surf',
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
    this.sea.disposeTextures();
    this.sea.uniforms.panorama.value.dispose();
    this.rider.skin?.skeleton.dispose();
    this.rider.root.removeFromParent();
    this.sea.uniforms.noiseMap.value.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    void this.audio?.close();
  }
}
