/**
 * js/audio.js — Web Audio API sound synthesizer for Bhimphedi - Suping Truck Simulator
 * Synthesizes an authentic Nepali dual-tone truck air horn, diesel engine rumble,
 * monsoon rain noise bed, collision thud, checkpoint chime, and arrival fanfare.
 */
(function (global) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.initialized = false;

      // Engine nodes
      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineFilter = null;
      this.engineGain = null;

      // Rain noise nodes
      this.rainGain = null;
      this.rainSource = null;

      // Active horn tracking
      this.hornActive = false;
      this.hornNodes = [];
    }

    unlock() {
      if (this.initialized) {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
        this._setupEngine();
        this._setupRain();
        this.initialized = true;
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      } catch (err) {
        // Audio gracefully disabled if browser blocks Web Audio
        this.initialized = false;
      }
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      if (!this.enabled) {
        if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.05);
        if (this.rainGain) this.rainGain.gain.setTargetAtTime(0, now, 0.08);
        this.stopHorn();
      }
    }

    _setupEngine() {
      const ctx = this.ctx;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'triangle';
      osc1.frequency.value = 46;
      osc2.frequency.value = 23;

      filter.type = 'lowpass';
      filter.frequency.value = 180;
      filter.Q.value = 2.4;

      gain.gain.value = 0;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = filter;
      this.engineGain = gain;
    }

    _setupRain() {
      const ctx = this.ctx;
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1350;
      filter.Q.value = 0.65;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start();

      this.rainSource = noise;
      this.rainGain = gain;
    }

    updateEngine(speedRatio, throttleActive, running) {
      if (!this.initialized || !this.ctx) return;
      const now = this.ctx.currentTime;

      if (!this.enabled || !running) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
        return;
      }

      const clamped = Math.max(0, Math.min(1.2, Math.abs(speedRatio)));
      // Simulate diesel RPM cycling across gears
      const gearMod = (clamped * 3.2) % 1;
      const baseFreq = 42 + clamped * 44 + gearMod * 24 + (throttleActive ? 10 : 0);
      const targetVol = 0.045 + clamped * 0.055 + (throttleActive ? 0.025 : 0);

      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.07);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.07);
      this.engineFilter.frequency.setTargetAtTime(160 + clamped * 320 + (throttleActive ? 120 : 0), now, 0.08);
      this.engineGain.gain.setTargetAtTime(targetVol, now, 0.09);
    }

    setWeatherAudio(weather, running) {
      if (!this.initialized || !this.ctx || !this.rainGain) return;
      const now = this.ctx.currentTime;
      const target = this.enabled && running && weather === 'rain' ? 0.055 : 0;
      this.rainGain.gain.setTargetAtTime(target, now, 0.25);
    }

    startHorn() {
      this.unlock();
      if (!this.enabled || !this.initialized || !this.ctx || this.hornActive) return;
      this.hornActive = true;

      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Iconic dual-tone Nepali mountain truck air horn (major third + slight brassy overtone)
      const freqs = [330, 415, 660];
      const master = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 920;
      filter.Q.value = 1.1;

      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.22, now + 0.035);

      filter.connect(master);
      master.connect(ctx.destination);

      const oscs = freqs.map((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 2 ? 'sawtooth' : 'square';
        osc.frequency.setValueAtTime(f * 0.985, now);
        osc.frequency.linearRampToValueAtTime(f, now + 0.045);

        const g = ctx.createGain();
        g.gain.value = idx === 2 ? 0.25 : 0.45;
        osc.connect(g);
        g.connect(filter);
        osc.start(now);
        return osc;
      });

      this.hornNodes = [{ master, oscs }];
    }

    stopHorn() {
      if (!this.hornActive || !this.ctx) {
        this.hornActive = false;
        return;
      }
      this.hornActive = false;
      const now = this.ctx.currentTime;
      const active = this.hornNodes.splice(0, this.hornNodes.length);
      active.forEach(({ master, oscs }) => {
        try {
          master.gain.cancelScheduledValues(now);
          master.gain.setValueAtTime(Math.max(0.001, master.gain.value), now);
          master.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
          oscs.forEach((o) => {
            o.stop(now + 0.09);
          });
        } catch (err) {
          // Ignore already stopped oscillators
        }
      });
    }

    playShortHorn() {
      this.startHorn();
      setTimeout(() => this.stopHorn(), 260);
    }

    playImpact(intensity = 0.7) {
      if (!this.enabled || !this.initialized || !this.ctx) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);

      const vol = Math.min(0.35, 0.14 + intensity * 0.22);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    playCheckpoint() {
      if (!this.enabled || !this.initialized || !this.ctx) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const t = now + i * 0.09;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    }

    playVictory() {
      if (!this.enabled || !this.initialized || !this.ctx) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const melody = [523.25, 659.25, 783.99, 1046.5];
      melody.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const t = now + i * 0.12;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.48);
      });
    }
  }

  global.SoundEngine = SoundEngine;
})(window);
