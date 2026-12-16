/**
 * Procedural Web Audio API Sound Engine for Private Poker Club
 * Zero external MP3 dependencies, instant zero-latency playback, subtle dry salon acoustics.
 */

export type PokerSoundName =
  | 'cardDeal'
  | 'cardFlip'
  | 'chipBet'
  | 'chipTick'
  | 'checkKnock'
  | 'potWin'
  | 'turnPing'
  | 'emojiPop'
  | 'foldSlide'
  | 'feltTap'
  | 'tomatoThrow'
  | 'tomatoSplat';

class PokerSoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.7;

  constructor() {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('pokerclub:muted');
      if (saved === 'true') this.muted = true;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined' || this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.noiseBuffer && this.ctx) {
      const len = Math.floor(this.ctx.sampleRate * 0.25);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  /** Call once inside any user click/tap handler to unlock browser audio */
  public unlock(): void {
    this.ensureContext();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('pokerclub:muted', String(muted));
    }
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
  }

  public play(sound: PokerSoundName): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    switch (sound) {
      case 'cardDeal':   return this.playCardDeal(ctx);
      case 'cardFlip':   return this.playCardFlip(ctx);
      case 'chipBet':    return this.playChipBet(ctx);
      case 'chipTick':   return this.playChipTick(ctx);
      case 'checkKnock': return this.playCheckKnock(ctx);
      case 'potWin':     return this.playPotWin(ctx);
      case 'turnPing':   return this.playTurnPing(ctx);
      case 'emojiPop':   return this.playEmojiPop(ctx);
      case 'foldSlide':  return this.playFoldSlide(ctx);
      case 'feltTap':    return this.playFeltTap(ctx);
      case 'tomatoThrow': return this.playTomatoThrow(ctx);
      case 'tomatoSplat': return this.playTomatoSplat(ctx);
    }
  }

  /** Crisp linen playing card flick across felt */
  private playCardDeal(ctx: AudioContext): void {
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400 + Math.random() * 450, now);
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.22 * this.volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.075);
  }

  private playCardFlip(ctx: AudioContext): void {
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1800, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.16 * this.volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.09);
  }

  /** Authentic Paulson clay chip double-clack */
  private playChipBet(ctx: AudioContext): void {
    const now = ctx.currentTime;
    const offsets = [0, 0.032 + Math.random() * 0.014];
    offsets.forEach((offset, idx) => {
      const t = now + offset;
      const baseFreq = 2650 + (idx * 240) + (Math.random() * 180 - 90);

      // Ceramic ping harmonics
      [1, 1.58, 2.32].forEach((mult, hIdx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq * mult, t);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * mult * 0.96, t + 0.045);

        const g = ctx.createGain();
        const peak = (0.14 / (hIdx + 1)) * this.volume;
        g.gain.setValueAtTime(0.0008, t);
        g.gain.exponentialRampToValueAtTime(peak, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.048);

        osc.connect(g).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.055);
      });
    });
  }

  /** One quiet clay chip set down on a stack (lobby buy-in preview, RP count-up): a single short ceramic tick. */
  private playChipTick(ctx: AudioContext): void {
    const t = ctx.currentTime;
    const baseFreq = 2480 + (Math.random() * 220 - 110);
    [1, 1.58].forEach((mult, hIdx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * mult, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * mult * 0.95, t + 0.03);

      const g = ctx.createGain();
      const peak = (0.045 / (hIdx + 1)) * this.volume;
      g.gain.setValueAtTime(0.0006, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0004, t + 0.034);

      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.04);
    });
  }

  /** Warm walnut double-knock on table rail for Check */
  private playCheckKnock(ctx: AudioContext): void {
    const now = ctx.currentTime;
    [0, 0.115].forEach((offset, i) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(i === 0 ? 185 : 172, t);
      osc.frequency.exponentialRampToValueAtTime(78, t + 0.065);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.32 * this.volume, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.07);

      osc.connect(lp).connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.08);
    });
  }

  /** Cascade of clay chips swept across felt to winner */
  private playPotWin(ctx: AudioContext): void {
    const now = ctx.currentTime;
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.048 + Math.random() * 0.012;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2400 + i * 165 + Math.random() * 120, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0008, t);
      g.gain.exponentialRampToValueAtTime(0.11 * this.volume, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.055);

      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.065);
    }
  }

  /** Subtle muted brass chime when action arrives on Hero */
  private playTurnPing(ctx: AudioContext): void {
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0008, t);
      g.gain.exponentialRampToValueAtTime((idx === 0 ? 0.11 : 0.08) * this.volume, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.28);

      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Soft tactile pop for GTO-style emoji sticker */
  private playEmojiPop(ctx: AudioContext): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.055);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.14 * this.volume, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.075);

    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  private playFoldSlide(ctx: AudioContext): void {
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(700, now + 0.11);
    filter.Q.value = 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.12 * this.volume, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);

    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.13);
  }

  /** Folded cards touching down on the felt: a very soft, low-passed short tap (~60ms), far below the fold whoosh. */
  private playFeltTap(ctx: AudioContext): void {
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.05);
    filter.Q.value = 0.7;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.07 * this.volume, now + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.06);

    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.07);
  }

  /** Tomato leaving the hand: soft air whoosh, band-passed noise sweeping upward (180ms). */
  private playTomatoThrow(ctx: AudioContext): void {
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(1650, now + 0.11);
    filter.frequency.exponentialRampToValueAtTime(900, now + 0.18);
    filter.Q.value = 2.4;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.09 * this.volume, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);

    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.19);
  }

  /** Tomato hitting a stool: dry, short splat (sine drop 190 -> 65 Hz + filtered noise burst, 140ms). */
  private playTomatoSplat(ctx: AudioContext): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.12);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.exponentialRampToValueAtTime(0.2 * this.volume, now + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);
    osc.connect(og).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);

    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.1);
    filter.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.exponentialRampToValueAtTime(0.11 * this.volume, now + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    src.connect(filter).connect(ng).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.1);
  }
}

export const soundEngine = new PokerSoundEngine();
