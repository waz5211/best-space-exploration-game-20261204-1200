// All sound is synthesized with WebAudio: no audio files, nothing fetched.
// A soft pad hums under play, the engine rumbles while thrusting, and short
// blips mark scans, discoveries, damage and docking.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.thrustGain = null;
    this.thrustFilter = null;
    this.padGain = null;
  }

  /** Must be called from a user gesture at least once. */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    // Engine rumble: looped noise through a low-pass filter, gain follows thrust.
    const len = this.ctx.sampleRate * 1;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.thrustFilter = this.ctx.createBiquadFilter();
    this.thrustFilter.type = 'lowpass';
    this.thrustFilter.frequency.value = 220;
    this.thrustGain = this.ctx.createGain();
    this.thrustGain.gain.value = 0;
    src.connect(this.thrustFilter).connect(this.thrustGain).connect(this.ctx.destination);
    src.start();
    // Ambient pad: two detuned sines, barely there.
    this.padGain = this.ctx.createGain();
    this.padGain.gain.value = 0.035;
    for (const freq of [55, 82.4]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(this.padGain).connect(this.ctx.destination);
      osc.start();
    }
  }

  /** Engine volume follows thrust, 0..1. */
  setThrust(amount) {
    if (!this.ctx || !this.thrustGain) return;
    const target = this.muted ? 0 : amount * 0.16;
    this.thrustGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx) {
      this.setThrust(0);
      if (this.padGain) this.padGain.gain.value = muted ? 0 : 0.035;
    }
  }

  /** A short tone. `type` is an oscillator type, `slideTo` an optional end frequency. */
  blip(freq, dur, type = 'sine', vol = 0.12, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  scan() { this.blip(880, 0.5, 'sine', 0.1, 220); }
  discover() {
    this.blip(523, 0.18, 'sine', 0.12);
    setTimeout(() => this.blip(659, 0.18, 'sine', 0.12), 110);
    setTimeout(() => this.blip(784, 0.35, 'sine', 0.14), 220);
  }
  dock() { this.blip(180, 0.25, 'triangle', 0.16, 90); }
  hit() { this.blip(140, 0.2, 'sawtooth', 0.14, 60); }
  pickup() { this.blip(660, 0.12, 'sine', 0.1, 990); }
  mine() { this.blip(320, 0.08, 'square', 0.04, 280); }
  win() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.blip(f, 0.4, 'sine', 0.13), i * 140));
  }
  lose() {
    [392, 330, 262, 196].forEach((f, i) => setTimeout(() => this.blip(f, 0.4, 'triangle', 0.12), i * 160));
  }
}
