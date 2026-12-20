// Procedural Web Audio synth with smart rate-limiting so 40+ ricocheting orbs stay musical.
const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.lastHitTime = 0;
  }

  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.24;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.24 : 0, this.ctx.currentTime, 0.03);
    }
  }

  _ready() {
    return this.enabled && this.ctx && this.ctx.state === 'running' && this.master;
  }

  _tone(freq, dur, type = 'sine', vol = 0.25, endFreq = null, delay = 0) {
    if (!this._ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + dur);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playLaunch(count = 1) {
    this._tone(190, 0.12, 'triangle', 0.22, 340 + Math.min(count * 8, 220));
  }

  playHit(combo = 1, isCrit = false) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    // Cap hit chimes to ~22Hz so dense volleys feel crisp and melodic
    if (now - this.lastHitTime < 0.044) return;
    this.lastHitTime = now;
    const idx = Math.min(SCALE.length - 1, Math.floor(combo / 2.2) % SCALE.length);
    const freq = SCALE[idx] * (isCrit ? 1.5 : 1);
    this._tone(freq, isCrit ? 0.14 : 0.075, isCrit ? 'triangle' : 'sine', isCrit ? 0.24 : 0.14, freq * 1.04);
  }

  playBreak(combo = 1) {
    const idx = Math.min(SCALE.length - 1, combo % SCALE.length);
    this._tone(SCALE[idx] * 0.5, 0.11, 'triangle', 0.22, 95);
  }

  playExplosion() {
    this._tone(145, 0.26, 'sawtooth', 0.22, 38);
    this._tone(90, 0.28, 'triangle', 0.24, 34);
  }

  playLightning() {
    this._tone(880, 0.09, 'sawtooth', 0.12, 320);
    this._tone(1240, 0.07, 'sine', 0.1, 620, 0.02);
  }

  playLaser() {
    this._tone(520, 0.22, 'sawtooth', 0.18, 180);
    this._tone(1040, 0.18, 'triangle', 0.14, 420, 0.02);
  }

  playPickup() {
    this._tone(660, 0.1, 'sine', 0.18);
    this._tone(990, 0.14, 'triangle', 0.18, null, 0.045);
  }

  playFever() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._tone(f, 0.34, 'triangle', 0.2, null, i * 0.055);
    });
  }

  playUpgrade() {
    this._tone(440, 0.14, 'triangle', 0.22);
    this._tone(659.25, 0.18, 'triangle', 0.22, null, 0.06);
    this._tone(880, 0.24, 'triangle', 0.24, null, 0.12);
  }

  playBossSpawn() {
    this._tone(130.8, 0.32, 'sawtooth', 0.2, 98);
    this._tone(110, 0.38, 'triangle', 0.22, 72, 0.18);
  }

  playBossKill() {
    [261.63, 392.0, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._tone(f, 0.38, 'triangle', 0.22, null, i * 0.065);
    });
  }

  playGameOver() {
    this._tone(240, 0.28, 'sawtooth', 0.18, 86);
    this._tone(175, 0.38, 'triangle', 0.2, 48, 0.08);
  }
}
