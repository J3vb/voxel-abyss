/**
 * src/audio.js
 * Zero-dependency Web Audio API procedural sound synthesizer for Voxel Abyss.
 */

export class ProceduralAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.masterVolume = 0.8;
  }

  /**
   * Sets the master volume (0..1). 0.8 matches the original mix level.
   * Safe to call before the AudioContext exists; it is applied when the context is created.
   */
  setMasterVolume(volume = 0.8) {
    const v = Number(volume);
    this.masterVolume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.8;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this._masterGainValue(), this.ctx.currentTime, 0.02);
    }
  }

  _masterGainValue() {
    return 0.45 * this.masterVolume;
  }

  /**
   * Lazily initializes and resumes the AudioContext on first user gesture.
   */
  ensureContext() {
    if (this.muted) return null;

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this._masterGainValue();

      // Subtle master limiter/compressor so rapid fire never clips
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      compressor.knee.setValueAtTime(18, this.ctx.currentTime);
      compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
      compressor.attack.setValueAtTime(0.002, this.ctx.currentTime);
      compressor.release.setValueAtTime(0.12, this.ctx.currentTime);

      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(1.0);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    return this.ctx;
  }

  _createNoiseBuffer(durationSeconds) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSeconds);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _spawnNoise(now, duration, filterType, startFreq, endFreq, peakGain, q = 1.2) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    src.start(now);
    src.stop(now + duration + 0.01);
  }

  /**
   * Weapon firing synthesizer.
   * @param {string} type - 'pulse' | 'scatter' | 'rail' (or weapon ID)
   */
  playShoot(type = 'pulse') {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const key = String(type).toLowerCase();
    const pitchJitter = 1 + (Math.random() - 0.5) * 0.06;

    if (key.includes('scatter')) {
      // Heavy arc shotgun blast: sub punch + crackling wide noise + electric zap
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(165 * pitchJitter, now);
      sub.frequency.exponentialRampToValueAtTime(36, now + 0.22);
      subGain.gain.setValueAtTime(0.65, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      sub.connect(subGain);
      subGain.connect(this.masterGain);
      sub.start(now);
      sub.stop(now + 0.24);

      const zap = ctx.createOscillator();
      const zapGain = ctx.createGain();
      zap.type = 'sawtooth';
      zap.frequency.setValueAtTime(620 * pitchJitter, now);
      zap.frequency.exponentialRampToValueAtTime(95, now + 0.14);
      zapGain.gain.setValueAtTime(0.28, now);
      zapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      zap.connect(zapGain);
      zapGain.connect(this.masterGain);
      zap.start(now);
      zap.stop(now + 0.16);

      this._spawnNoise(now, 0.22, 'bandpass', 2400, 380, 0.55, 0.9);
      return;
    }

    if (key.includes('rail')) {
      // High-energy rail revolver crack + metallic harmonic ring
      const carrier = ctx.createOscillator();
      const carrierGain = ctx.createGain();
      carrier.type = 'sawtooth';
      carrier.frequency.setValueAtTime(1450 * pitchJitter, now);
      carrier.frequency.exponentialRampToValueAtTime(110, now + 0.24);
      carrierGain.gain.setValueAtTime(0.45, now);
      carrierGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      carrier.connect(carrierGain);
      carrierGain.connect(this.masterGain);
      carrier.start(now);
      carrier.stop(now + 0.26);

      // Metallic coil resonance
      const ring = ctx.createOscillator();
      const ringGain = ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(2350 * pitchJitter, now);
      ring.frequency.exponentialRampToValueAtTime(780, now + 0.28);
      ringGain.gain.setValueAtTime(0.22, now);
      ringGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.29);
      ring.connect(ringGain);
      ringGain.connect(this.masterGain);
      ring.start(now);
      ring.stop(now + 0.3);

      this._spawnNoise(now, 0.14, 'highpass', 1800, 600, 0.42, 1.5);
      return;
    }

    // Default: Crisp cyber pulse rifle bolt
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(840 * pitchJitter, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.095);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3600, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.095);

    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);

    // Transient mechanical punch
    this._spawnNoise(now, 0.05, 'bandpass', 2600, 900, 0.26, 1.4);
  }

  /**
   * Impact / spark confirmation sound.
   * @param {boolean} isCrit
   */
  playHit(isCrit = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    if (isCrit) {
      // Crisp crystalline crit chime + punch
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(1320, now);
      osc1.frequency.setValueAtTime(1760, now + 0.035);
      osc2.frequency.setValueAtTime(2640, now);
      osc2.frequency.exponentialRampToValueAtTime(1980, now + 0.14);

      gain.gain.setValueAtTime(0.34, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(this.masterGain);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.16);
      osc2.stop(now + 0.16);
    } else {
      // Tight voxel surface ricochet/spark tick
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      const baseFreq = 920 + Math.random() * 240;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.045);

      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.055);

      this._spawnNoise(now, 0.04, 'highpass', 2800, 1400, 0.14, 1.0);
    }
  }

  /**
   * Directional thruster dash whoosh.
   */
  playDash() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    //Filtered jet whoosh
    this._spawnNoise(now, 0.24, 'bandpass', 420, 2600, 0.44, 1.8);

    // Thruster turbine sweep
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.24);

    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  /**
   * Exo-boot jump impulse.
   */
  playJump() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.11);

    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);

    this._spawnNoise(now, 0.06, 'lowpass', 900, 320, 0.14, 1.0);
  }

  /**
   * Crisp metallic grate footstep.
   */
  playStep() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const pitch = 95 + Math.random() * 22;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.055);

    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.065);

    this._spawnNoise(now, 0.038, 'bandpass', 1500 + Math.random() * 350, 700, 0.09, 1.6);
  }

  /**
   * Cyber terminal interaction confirmation chirp.
   */
  playInteract() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [660, 990];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.22, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.09);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.095);
    });
  }

  /**
   * High-voltage electric arc crackle for Chain Lightning & Overcharged Core.
   */
  playLightning() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.06);
    osc.frequency.setValueAtTime(1180, now + 0.065);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.14);

    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);

    this._spawnNoise(now, 0.12, 'highpass', 3200, 1200, 0.25, 2.2);
  }

  /**
   * Sub-zero crystalline fracture for Cryo Shatter Ice Nova.
   */
  playCryoShatter() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const freqs = [1568, 2093, 2637];
    freqs.forEach((f, idx) => {
      const start = now + idx * 0.024;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, start + 0.18);

      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.19);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.2);
    });

    this._spawnNoise(now, 0.2, 'bandpass', 3800, 1100, 0.3, 1.4);
  }

  /**
   * Seismic sub-bass impact for Sector Boss ground-slam shockwave rings.
   */
  playBossSlam() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const sub = ctx.createOscillator();
    const gain = ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(125, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.42);

    gain.gain.setValueAtTime(0.75, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    sub.connect(gain);
    gain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.46);

    this._spawnNoise(now, 0.34, 'lowpass', 780, 140, 0.52, 1.1);
  }

  /**
   * Pulsing crimson alarm surge when activating an Optional Overclock Pylon.
   */
  playOverclock() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [220, 330, 440].forEach((freq, i) => {
      const t = now + i * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, t + 0.12);

      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  /**
   * Resonant Cyber-Forge anvil harmonic chord on imprinting a Blessing.
   */
  playBlessingPick() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const start = now + idx * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  /**
   * Quantum rift reinforcement chime when Wave 2 warps in from flanking nodes.
   */
  playWaveWarp() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [392.0, 587.33, 880.0].forEach((freq, idx) => {
      const t = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.85, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + 0.14);

      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.26);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.28);
    });

    this._spawnNoise(now, 0.28, 'bandpass', 620, 2200, 0.22, 1.8);
  }
}
