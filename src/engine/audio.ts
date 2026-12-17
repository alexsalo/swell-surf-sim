/**
 * Procedural Web Audio API Surf Soundscape (zero external audio files needed):
 * - Continuous ocean roar & breaking whitewater surf (filtered brown/pink noise)
 * - Dynamic rail-carving spray hiss tied directly to turn G-force & speed
 * - Resonant hollow barrel roar that wraps around you inside the tube
 * - Pressurized barrel spit burst & clean WSL score chimes
 */
export class SurfAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private oceanFilter: BiquadFilterNode | null = null;
  private oceanGain: GainNode | null = null;
  private sprayFilter: BiquadFilterNode | null = null;
  private sprayGain: GainNode | null = null;
  private barrelFilter: BiquadFilterNode | null = null;
  private barrelGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.65;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Generate 3-second seamless pink-ish ocean noise buffer
    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 3;
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }
    this.noiseBuffer = buffer;

    // Layer 1: Continuous ocean & breaking lip rumble
    const oceanSrc = ctx.createBufferSource();
    oceanSrc.buffer = buffer;
    oceanSrc.loop = true;
    const oceanFilter = ctx.createBiquadFilter();
    oceanFilter.type = 'lowpass';
    oceanFilter.frequency.value = 520;
    const oceanGain = ctx.createGain();
    oceanGain.gain.value = 0.34;
    oceanSrc.connect(oceanFilter).connect(oceanGain).connect(master);
    oceanSrc.start();
    this.oceanFilter = oceanFilter;
    this.oceanGain = oceanGain;

    // Layer 2: Crisp rail carving & spray hiss
    const spraySrc = ctx.createBufferSource();
    spraySrc.buffer = buffer;
    spraySrc.loop = true;
    const sprayFilter = ctx.createBiquadFilter();
    sprayFilter.type = 'bandpass';
    sprayFilter.frequency.value = 1800;
    sprayFilter.Q.value = 0.9;
    const sprayGain = ctx.createGain();
    sprayGain.gain.value = 0.0;
    spraySrc.connect(sprayFilter).connect(sprayGain).connect(master);
    spraySrc.start();
    this.sprayFilter = sprayFilter;
    this.sprayGain = sprayGain;

    // Layer 3: Hollow resonant barrel roar (muffled cavernous low-mid resonance!)
    const barrelSrc = ctx.createBufferSource();
    barrelSrc.buffer = buffer;
    barrelSrc.loop = true;
    const barrelFilter = ctx.createBiquadFilter();
    barrelFilter.type = 'bandpass';
    barrelFilter.frequency.value = 210;
    barrelFilter.Q.value = 2.4;
    const barrelGain = ctx.createGain();
    barrelGain.gain.value = 0.0;
    barrelSrc.connect(barrelFilter).connect(barrelGain).connect(master);
    barrelSrc.start();
    this.barrelFilter = barrelFilter;
    this.barrelGain = barrelGain;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.05);
    }
  }

  public update(params: {
    speedNorm: number;
    carvePower: number;
    barrelIntensity: number;
    pocketProximity: number;
    airborne: boolean;
  }): void {
    if (!this.ctx || !this.oceanFilter || !this.oceanGain || !this.sprayFilter || !this.sprayGain || !this.barrelGain) {
      return;
    }
    const now = this.ctx.currentTime;

    // Ocean roar intensifies near the breaking pocket, muffles slightly when deep in barrel
    const oceanFreq = 380 + params.pocketProximity * 340 - params.barrelIntensity * 180;
    const oceanVol = 0.24 + params.pocketProximity * 0.22 + params.speedNorm * 0.08;
    this.oceanFilter.frequency.setTargetAtTime(Math.max(180, oceanFreq), now, 0.08);
    this.oceanGain.gain.setTargetAtTime(oceanVol, now, 0.08);

    // Rail carving spray whoosh (quiet when airborne!)
    const sprayVol = params.airborne ? 0.01 : 0.05 + params.speedNorm * 0.1 + params.carvePower * 0.42;
    const sprayFreq = 1200 + params.speedNorm * 900 + params.carvePower * 1200;
    this.sprayGain.gain.setTargetAtTime(sprayVol, now, 0.05);
    this.sprayFilter.frequency.setTargetAtTime(sprayFreq, now, 0.05);

    // Hollow barrel tube roar
    this.barrelGain.gain.setTargetAtTime(params.barrelIntensity * 0.72, now, 0.1);
  }

  public playBarrelSpit(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + 0.75);
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.9);
  }

  public playManeuverChime(quality: 'good' | 'great' | 'epic'): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs =
      quality === 'epic' ? [523.25, 659.25, 783.99] : quality === 'great' ? [440, 554.37] : [392];

    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.06);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, now + idx * 0.06);
      gain.gain.linearRampToValueAtTime(0.11, now + idx * 0.06 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.34);

      osc.connect(gain).connect(this.masterGain);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.36);
    });
  }

  public playWipeoutSplash(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 1.1);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

    src.connect(filter).connect(gain).connect(this.masterGain);
    src.start(now);
    src.stop(now + 1.25);
  }
}
