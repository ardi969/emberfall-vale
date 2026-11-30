// Emberfall Vale — every sound is synthesized with WebAudio. No audio files,
// no network: short oscillators and filtered noise, mixed into one master
// gain the player can mute with M.

export function makeAudio() {
  const api = {
    ctx: null,
    master: null,
    muted: false,
    wind: null,
    started: false,

    // Create the context on first user gesture (browsers require it).
    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.startWind();
      this.started = true;
    },

    setMuted(m) {
      this.muted = m;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
      }
    },

    // A quiet looping wind bed: brown-ish noise through a lowpass that
    // breathes slowly. Created once, runs for the whole session.
    startWind() {
      const ctx = this.ctx;
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      const gain = ctx.createGain();
      gain.gain.value = 0.05;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.025;
      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start();
      lfo.start();
      this.wind = { gain, filter };
    },

    // One short tone: oscillator + gain envelope.
    tone(freq, dur, type, vol, slideTo) {
      if (!this.ctx || this.muted) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    },

    // A burst of filtered noise: chops, thuds, splashes.
    noiseBurst(dur, filterFreq, vol, type) {
      if (!this.ctx || this.muted) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = type || 'bandpass';
      filter.frequency.value = filterFreq;
      filter.Q.value = 0.9;
      const gain = ctx.createGain();
      gain.gain.value = vol;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(t);
    },

    chop() { this.noiseBurst(0.09, 900, 0.5); this.tone(140, 0.08, 'triangle', 0.25, 70); },
    mine() { this.noiseBurst(0.07, 2400, 0.4, 'highpass'); this.tone(320, 0.06, 'square', 0.12, 180); },
    pick() { this.tone(620, 0.09, 'sine', 0.22, 940); },
    gatherFiber() { this.noiseBurst(0.12, 3200, 0.25, 'highpass'); },
    swing() { this.noiseBurst(0.1, 1400, 0.22); },
    hitWolf() { this.tone(220, 0.1, 'sawtooth', 0.25, 110); this.noiseBurst(0.08, 700, 0.35); },
    hurt() { this.tone(180, 0.22, 'sawtooth', 0.3, 60); },
    eat() { this.tone(440, 0.07, 'sine', 0.2, 660); setTimeout(() => this.tone(520, 0.08, 'sine', 0.18, 700), 90); },
    craft() { this.tone(523, 0.12, 'triangle', 0.25); setTimeout(() => this.tone(784, 0.16, 'triangle', 0.25), 110); },
    build() { this.noiseBurst(0.16, 500, 0.4, 'lowpass'); this.tone(196, 0.18, 'triangle', 0.22, 130); },
    fireLit() { this.noiseBurst(0.5, 800, 0.3, 'lowpass'); this.tone(98, 0.5, 'sine', 0.2, 65); },
    denied() { this.tone(160, 0.14, 'square', 0.16, 120); },
    dawn() { this.tone(392, 0.3, 'sine', 0.2, 523); setTimeout(() => this.tone(523, 0.4, 'sine', 0.2, 659), 180); },
    gameOver() {
      this.tone(330, 0.4, 'triangle', 0.25, 262);
      setTimeout(() => this.tone(262, 0.5, 'triangle', 0.25, 196), 320);
      setTimeout(() => this.tone(196, 0.9, 'triangle', 0.25, 131), 700);
    },

    // A gloomwolf howl: a sine that rises, wavers and falls away.
    howl() {
      if (!this.ctx || this.muted) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(620, t);
      osc.frequency.linearRampToValueAtTime(880, t + 0.5);
      osc.frequency.linearRampToValueAtTime(740, t + 1.1);
      osc.frequency.linearRampToValueAtTime(520, t + 1.6);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.25);
      gain.gain.linearRampToValueAtTime(0.1, t + 1.1);
      gain.gain.linearRampToValueAtTime(0, t + 1.7);
      const trem = ctx.createOscillator();
      trem.frequency.value = 6;
      const tremGain = ctx.createGain();
      tremGain.gain.value = 14;
      trem.connect(tremGain);
      tremGain.connect(osc.frequency);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      trem.start(t);
      osc.stop(t + 1.8);
      trem.stop(t + 1.8);
    },
  };
  return api;
}
