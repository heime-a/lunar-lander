/**
 * Authentic 1979 Atari Lunar Lander Discrete Sound Hardware Synthesizer (Web Audio API)
 *
 * Emulates the original cabinet's discrete audio circuits:
 * - Proportional rocket engine roar (15-bit LFSR stepped noise modulated continuously
 *   by throttle level 0..1, matching the original 8-step analog thrust hardware)
 * - Subtle high-pass attitude RCS puff during ship rotation
 * - Urgent low-fuel cabinet warning tone (< 200 fuel units)
 * - Crunchy low-clocked LFSR crash explosion + crater thud
 * - Celebratory landing chime fanfare, abort ignition burst, coin & mission blips
 */
(function (global) {
  'use strict';

  class LunarAudio {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this.muted = false;
      this.initialized = false;

      this.lfsrBuffers = {};

      // Continuous proportional thrust loop
      this.thrustLevel = 0;
      this.thrustSource = null;
      this.thrustFilter = null;
      this.thrustGain = null;
      this.thrustSubOsc = null;
      this.thrustSubGain = null;

      // Subtle RCS rotation puff loop
      this.rcsActive = false;
      this.rcsSource = null;
      this.rcsGain = null;
    }

    unlock() {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;

      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.72;

        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -10;
        this.compressor.knee.value = 12;
        this.compressor.ratio.value = 6;
        this.compressor.attack.value = 0.003;
        this.compressor.release.value = 0.14;

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);

        this._buildLFSRBuffers();
        this._setupThrustLoop();
        this._setupRcsLoop();
        this.initialized = true;
      }

      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(mute) {
      this.muted = !!mute;
      if (this.masterGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.72, now, 0.015);
      }
      if (this.muted) {
        this.stopAllContinuous();
      }
    }

    _createLFSRBuffer(durationSec, clockHz, seed) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * durationSec);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);

      let lfsr = (seed || 0x7fff) & 0x7fff;
      if (lfsr === 0) lfsr = 0x5a5a;

      const stepSamples = Math.max(1, sampleRate / clockHz);
      let acc = 0;
      let bitVal = 1.0;

      for (let i = 0; i < length; i++) {
        acc += 1;
        if (acc >= stepSamples) {
          acc -= stepSamples;
          const feedback = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
          lfsr = (lfsr >> 1) | (feedback << 14);
          bitVal = (lfsr & 1) ? 1.0 : -1.0;
        }
        data[i] = bitVal;
      }
      return buffer;
    }

    _buildLFSRBuffers() {
      this.lfsrBuffers = {
        thrust: this._createLFSRBuffer(2.0, 6200, 0x6b21),
        rcs: this._createLFSRBuffer(1.0, 14000, 0x3d95),
        explosion: this._createLFSRBuffer(1.7, 1650, 0x7a31)
      };
    }

    _setupThrustLoop() {
      const src = this.ctx.createBufferSource();
      src.buffer = this.lfsrBuffers.thrust;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 220;
      filter.Q.value = 1.4;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      // Low rumble oscillator to give heavy rocket engine body at high throttle
      const subOsc = this.ctx.createOscillator();
      subOsc.type = 'sawtooth';
      subOsc.frequency.value = 52;

      const subFilter = this.ctx.createBiquadFilter();
      subFilter.type = 'lowpass';
      subFilter.frequency.value = 135;

      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.0001;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      subOsc.connect(subFilter);
      subFilter.connect(subGain);
      subGain.connect(this.masterGain);

      src.start();
      subOsc.start();

      this.thrustSource = src;
      this.thrustFilter = filter;
      this.thrustGain = gain;
      this.thrustSubOsc = subOsc;
      this.thrustSubGain = subGain;
    }

    _setupRcsLoop() {
      const src = this.ctx.createBufferSource();
      src.buffer = this.lfsrBuffers.rcs;
      src.loop = true;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 3400;
      hp.Q.value = 1.8;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;

      src.connect(hp);
      hp.connect(gain);
      gain.connect(this.masterGain);
      src.start();

      this.rcsSource = src;
      this.rcsGain = gain;
    }

    /**
     * Modulate rocket engine volume and tone continuously with throttle (0.0 .. 1.0).
     */
    setThrust(level) {
      const clamped = this.muted ? 0 : Math.max(0, Math.min(1, level || 0));
      if (Math.abs(clamped - this.thrustLevel) < 0.008) return;
      this.thrustLevel = clamped;
      if (!this.initialized || !this.ctx) return;

      const now = this.ctx.currentTime;
      if (clamped <= 0.01) {
        this.thrustGain.gain.setTargetAtTime(0.0001, now, 0.025);
        this.thrustSubGain.gain.setTargetAtTime(0.0001, now, 0.025);
        this.thrustFilter.frequency.setTargetAtTime(180, now, 0.03);
      } else {
        // Stepped 8-level Atari hardware quantization feel with smooth envelope
        const gainVal = 0.07 + clamped * 0.44;
        const cutoff = 210 + clamped * 1280;
        const subVal = clamped * clamped * 0.16;
        const subFreq = 44 + clamped * 34;

        this.thrustGain.gain.setTargetAtTime(gainVal, now, 0.025);
        this.thrustFilter.frequency.setTargetAtTime(cutoff, now, 0.03);
        this.thrustSubGain.gain.setTargetAtTime(subVal, now, 0.03);
        this.thrustSubOsc.frequency.setTargetAtTime(subFreq, now, 0.04);
      }
    }

    setRotating(active) {
      const next = !this.muted && !!active;
      if (next === this.rcsActive) return;
      this.rcsActive = next;
      if (!this.initialized || !this.ctx || !this.rcsGain) return;
      const now = this.ctx.currentTime;
      this.rcsGain.gain.setTargetAtTime(next ? 0.035 : 0.0001, now, 0.015);
    }

    stopAllContinuous() {
      this.setThrust(0);
      this.setRotating(false);
    }

    /**
     * Authentic 1979 Atari low-fuel alarm beep (< 200 fuel units).
     */
    playLowFuelBeep() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1860, now);
      osc.frequency.setValueAtTime(1520, now + 0.045);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.006);
      gain.gain.setValueAtTime(0.14, now + 0.075);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    /**
     * Crunchy stepped LFSR crash explosion.
     */
    playExplosion() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;

      const src = this.ctx.createBufferSource();
      src.buffer = this.lfsrBuffers.explosion;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1200, now);
      filter.frequency.exponentialRampToValueAtTime(130, now + 1.35);
      filter.Q.value = 1.6;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.65, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now);
      src.stop(now + 1.5);

      // Impact bass thump
      const thump = this.ctx.createOscillator();
      const tGain = this.ctx.createGain();
      thump.type = 'triangle';
      thump.frequency.setValueAtTime(130, now);
      thump.frequency.exponentialRampToValueAtTime(28, now + 0.35);
      tGain.gain.setValueAtTime(0.45, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      thump.connect(tGain);
      tGain.connect(this.masterGain);
      thump.start(now);
      thump.stop(now + 0.4);
    }

    /**
     * Landing result audio: 'perfect' (5-note Atari fanfare) or 'hard' (modest chime).
     */
    playLanding(grade) {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;

      const notes = grade === 'perfect'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : [392.0, 493.88, 587.33];
      const dur = grade === 'perfect' ? 0.095 : 0.11;

      notes.forEach((freq, idx) => {
        const t = now + idx * dur;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.15);

        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + dur * 1.2);
      });
    }

    /**
     * Emergency ABORT thruster ignition punch.
     */
    playAbort() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.16);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.24);
    }

    playCoin() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      const freqs = [987.77, 1318.51];
      freqs.forEach((f, i) => {
        const t = now + i * 0.08;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.16, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.connect(gain);
        gain.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.15);
      });
    }

    playBlip() {
      if (this.muted || !this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = LunarAudio;
  }
  global.LunarAudio = LunarAudio;
})(typeof window !== 'undefined' ? window : globalThis);
