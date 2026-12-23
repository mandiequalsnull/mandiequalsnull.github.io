// Every sound is synthesized with WebAudio. No audio files.
export class Sfx {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  setEnabled(on) {
    this.enabled = on;
    if (on) this.ensure();
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.45;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  tone({ type = 'sine', freq = 440, to = null, at = 0, dur = 0.2, gain = 0.2, attack = 0.005, filter = null }) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      osc.connect(f);
      node = f;
    }
    node.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  noise({ at = 0, dur = 0.2, gain = 0.2, freq = 800, q = 1, type = 'bandpass' }) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }

  play(name) {
    if (!this.enabled) return;
    const fx = this[`fx_${name}`];
    if (fx) fx.call(this);
  }

  fx_click() {
    this.tone({ type: 'triangle', freq: 1400, to: 900, dur: 0.06, gain: 0.05 });
  }

  fx_select() {
    this.tone({ type: 'sine', freq: 520, dur: 0.12, gain: 0.08 });
    this.tone({ type: 'sine', freq: 780, at: 0.06, dur: 0.16, gain: 0.07 });
  }

  fx_march() {
    for (let i = 0; i < 3; i++) {
      this.tone({ type: 'sine', freq: 90, to: 50, at: i * 0.16, dur: 0.18, gain: 0.25 });
      this.noise({ at: i * 0.16, dur: 0.08, gain: 0.08, freq: 300, type: 'lowpass' });
    }
  }

  fx_clash() {
    this.noise({ dur: 0.25, gain: 0.22, freq: 2200, q: 0.8 });
    this.tone({ type: 'triangle', freq: 980, to: 620, dur: 0.35, gain: 0.06 });
    this.tone({ type: 'sine', freq: 70, to: 40, dur: 0.3, gain: 0.25 });
  }

  fx_hit() {
    this.noise({ dur: 0.06, gain: 0.08, freq: 1800 + Math.random() * 600, q: 2 });
  }

  fx_victory() {
    [220, 277.2, 329.6].forEach((f, i) => this.tone({ type: 'sawtooth', freq: f, at: i * 0.08, dur: 1.6, gain: 0.05, attack: 0.25, filter: 1400 }));
    this.tone({ type: 'sawtooth', freq: 440, at: 0.5, dur: 1.4, gain: 0.05, attack: 0.2, filter: 1800 });
  }

  fx_turn() {
    [110, 171, 243].forEach((f, i) => this.tone({ type: 'sine', freq: f, dur: 2.4 - i * 0.5, gain: 0.14 / (i + 1), attack: 0.01 }));
    this.noise({ dur: 0.4, gain: 0.05, freq: 500, type: 'lowpass' });
  }

  fx_error() {
    this.tone({ type: 'square', freq: 140, dur: 0.14, gain: 0.04, filter: 600 });
  }
}
