/**
 * Low-latency Web Audio sound engine for the poker table.
 *
 * - Studio foley MP3s (public/assets/audio, made by scripts/generate-sounds.mjs) are decoded once into
 *   AudioBuffers right after the first user gesture and played through BufferSources: no <audio> latency.
 * - Until a buffer is decoded (or when a file is missing) the old procedural synth plays instead, so a cue
 *   is never silent. Without an AudioContext (SSR, Vitest/Node) every call is a no-op.
 * - Variants per event with no immediate repeat, micro pitch (0.96-1.04) and gain (+-6 %) variation,
 *   per-event cooldowns, a mix table and a soft limiter before the destination.
 * - Global mute (persisted), which also silences running sounds at once.
 */

import { deviceStore, type KeyValueStorage } from '../utils/browserStorage';

/** Semantic events the game plays. */
export type SoundEvent =
  | 'cardDeal'
  | 'cardFlip'
  | 'cardFold'
  | 'cardToss'
  | 'chipSingle'
  | 'chipTick'
  | 'chipBet'
  | 'chipRaise'
  | 'chipAllIn'
  | 'chipPotWin'
  | 'checkTap'
  | 'dealerMove'
  | 'turnChime'
  | 'timerTick'
  | 'winHero'
  | 'stickerPop'
  | 'stickerAngry'
  | 'tomatoThrow'
  | 'tomatoSplat'
  | 'uiSwitch'
  | 'sliderTick';

/** Names used before the foley engine; still accepted and mapped onto the new events. */
type LegacySoundName = 'checkKnock' | 'potWin' | 'turnPing' | 'emojiPop' | 'foldSlide' | 'feltTap';

export type PokerSoundName = SoundEvent | LegacySoundName;

type SynthName =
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

interface SoundSpec {
  /** Asset ids in public/assets/audio (without .mp3). */
  variants: readonly string[];
  /** Mix level before the master volume. */
  baseGain: number;
  /** Minimum gap between two plays of this event (ms). */
  cooldownMs?: number;
  /** Micro pitch / gain variation (foley only; tonal cues stay exact). */
  vary?: boolean;
  /** Procedural stand-in while the buffer is not decoded yet. */
  synth?: SynthName;
}

const AUDIO_BASE = '/assets/audio/';

/** Mix hierarchy: quiet UI ticks at the bottom, the all-in push on top. */
export const SOUND_SPECS: Record<SoundEvent, SoundSpec> = {
  sliderTick: { variants: ['slider-tick'], baseGain: 0.18, cooldownMs: 50, vary: true },
  dealerMove: { variants: ['dealer-move'], baseGain: 0.22, vary: true, synth: 'feltTap' },
  chipTick: { variants: ['chip-single'], baseGain: 0.2, cooldownMs: 40, vary: true, synth: 'chipTick' },
  uiSwitch: { variants: ['ui-switch'], baseGain: 0.24, cooldownMs: 40, vary: true, synth: 'chipTick' },
  timerTick: { variants: ['timer-tick'], baseGain: 0.3, cooldownMs: 850, vary: false, synth: 'chipTick' },
  cardDeal: { variants: ['card-deal-1', 'card-deal-2'], baseGain: 0.38, cooldownMs: 35, vary: true, synth: 'cardDeal' },
  stickerPop: { variants: ['sticker-pop'], baseGain: 0.5, cooldownMs: 60, vary: true, synth: 'emojiPop' },
  stickerAngry: { variants: ['sticker-angry'], baseGain: 0.5, cooldownMs: 60, vary: true },
  chipSingle: { variants: ['chip-single'], baseGain: 0.45, cooldownMs: 30, vary: true, synth: 'chipTick' },
  turnChime: { variants: ['turn-chime'], baseGain: 0.1, cooldownMs: 300, vary: false, synth: 'turnPing' },
  cardToss: { variants: ['card-toss'], baseGain: 0.5, vary: true, synth: 'cardFlip' },
  cardFold: { variants: ['card-fold'], baseGain: 0.52, vary: true, synth: 'foldSlide' },
  cardFlip: { variants: ['card-flip-1', 'card-flip-2'], baseGain: 0.55, cooldownMs: 30, vary: true, synth: 'cardFlip' },
  checkTap: { variants: ['check-tap-1', 'check-tap-2'], baseGain: 0.56, vary: true, synth: 'checkKnock' },
  chipBet: { variants: ['chip-bet-1', 'chip-bet-2'], baseGain: 0.58, cooldownMs: 30, vary: true, synth: 'chipBet' },
  winHero: { variants: ['win-hero'], baseGain: 0.62, vary: false, synth: 'turnPing' },
  tomatoThrow: { variants: ['tomato-throw'], baseGain: 0.5, vary: true, synth: 'tomatoThrow' },
  tomatoSplat: { variants: ['tomato-splat'], baseGain: 0.66, vary: true, synth: 'tomatoSplat' },
  chipRaise: { variants: ['chip-raise'], baseGain: 0.68, vary: true, synth: 'chipBet' },
  chipPotWin: { variants: ['chip-pot-win'], baseGain: 0.72, cooldownMs: 400, vary: true, synth: 'potWin' },
  chipAllIn: { variants: ['chip-allin'], baseGain: 0.78, vary: true, synth: 'chipBet' },
};

const LEGACY: Record<LegacySoundName, { event: SoundEvent; gain: number }> = {
  checkKnock: { event: 'checkTap', gain: 1 },
  potWin: { event: 'chipPotWin', gain: 1 },
  turnPing: { event: 'turnChime', gain: 1 },
  emojiPop: { event: 'stickerPop', gain: 1 },
  foldSlide: { event: 'cardDeal', gain: 0.7 },
  feltTap: { event: 'dealerMove', gain: 1 },
};

export function resolveSound(name: PokerSoundName): { event: SoundEvent; gain: number } {
  return name in LEGACY ? LEGACY[name as LegacySoundName] : { event: name as SoundEvent, gain: 1 };
}

/** Every asset file the engine can load. */
export const SOUND_ASSET_IDS: readonly string[] = [...new Set(Object.values(SOUND_SPECS).flatMap((s) => s.variants))];

const MUTED_KEY = 'pokerclub:muted';
const MASTER_VOLUME = 0.85;
/** Files that are missing for good are not asked for at every tap. */
const MAX_PRELOADS = 3;

type AudioCtxCtor = new () => AudioContext;

export interface SoundEngineOptions {
  /** AudioContext constructor; `null` disables audio (Node/SSR). Defaults to the browser's. */
  audioContext?: AudioCtxCtor | null;
  now?: () => number;
  random?: () => number;
  storage?: KeyValueStorage;
  fetchAsset?: ((url: string) => Promise<ArrayBuffer>) | null;
  /** Whether a tap or key press just happened: only then may the browser start the sound. */
  inGesture?: () => boolean;
  /** Install the one-time global pointerdown/keydown unlock listeners (browser default: true). */
  autoUnlock?: boolean;
}

export interface PlayOptions {
  /** Extra gain on top of the mix table (e.g. 0.7 for an opponent's fold). */
  gain?: number;
  /** Playback-rate factor for sampled sounds (1 = as recorded). The session summary raises it tick by tick. */
  rate?: number;
}

/** A tap this long after an unanswered resume replaces the context; a phone may need a moment to start its audio. */
const RESUME_PATIENCE_MS = 1500;

/** 'suspended' everywhere, plus WebKit's 'interrupted' after a call, Siri or an app switch. */
function needsResume(ctx: AudioContext): boolean {
  const state = ctx.state as string;
  return state !== 'running' && state !== 'closed';
}

function browserAudioContext(): AudioCtxCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioCtxCtor; webkitAudioContext?: AudioCtxCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function browserFetch(): ((url: string) => Promise<ArrayBuffer>) | null {
  if (typeof fetch !== 'function') return null;
  return async (url) => {
    const res = await fetch(url);
    // The iOS app reads sounds out of its own package: such an answer has no HTTP status, and a missing file rejects.
    if (!res.ok && res.status !== 0) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.arrayBuffer();
  };
}

export class PokerSoundEngine {
  private readonly Ctor: AudioCtxCtor | null;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly storage: KeyValueStorage;
  private readonly inGesture: () => boolean;
  private readonly fetchAsset: ((url: string) => Promise<ArrayBuffer>) | null;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** The next gesture replaces the context: it was interrupted, or the page was in the background. */
  private stale = false;
  /** When a gesture first asked the context to resume without success yet. */
  private resumeAskedAt: number | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private preloading: Promise<void> | null = null;
  private preloads = 0;
  private readonly active = new Set<AudioScheduledSourceNode>();
  private readonly lastPlayedAt = new Map<SoundEvent, number>();
  private readonly lastVariant = new Map<SoundEvent, string>();
  private unlockCleanup: (() => void) | null = null;

  private muted = false;

  constructor(opts: SoundEngineOptions = {}) {
    this.Ctor = opts.audioContext === undefined ? browserAudioContext() : opts.audioContext;
    this.now = opts.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    this.random = opts.random ?? Math.random;
    this.storage = opts.storage ?? deviceStore;
    this.inGesture = opts.inGesture ?? (() => globalThis.navigator?.userActivation?.isActive ?? false);
    this.fetchAsset = opts.fetchAsset === undefined ? browserFetch() : opts.fetchAsset;

    this.muted = this.storage.getItem(MUTED_KEY) === 'true';

    const autoUnlock = opts.autoUnlock ?? (typeof window !== 'undefined' && typeof document !== 'undefined');
    if (autoUnlock && this.Ctor) this.installUnlockListeners();
  }

  // ---------------------------------------------------------------- state

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.storage.setItem(MUTED_KEY, String(muted));
    if (muted) this.stopAll();
  }

  // ---------------------------------------------------------------- unlock + preload

  /**
   * Start the sound inside a user gesture (also done automatically on pointerdown/touchend/keydown).
   * After an app switch iOS may report a context as 'running' that stays silent for good, so its state
   * proves nothing: the first gesture afterwards starts a fresh one, as a reload would. Decoded buffers
   * are kept, an AudioBuffer is not bound to the context that decoded it.
   */
  public unlock(): void {
    if (this.stale || (this.resumeAskedAt !== null && this.now() - this.resumeAskedAt >= RESUME_PATIENCE_MS)) this.dropContext();
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (needsResume(ctx)) this.resume(ctx);
    else this.resumeAskedAt = null;
    try {
      // iOS Safari only unlocks output once a source has started inside the gesture.
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      /* ignore */
    }
    void this.preload();
  }

  private resume(ctx: AudioContext): void {
    this.resumeAskedAt ??= this.now();
    ctx.resume().then(
      () => {
        if (this.ctx === ctx && !needsResume(ctx)) this.resumeAskedAt = null;
      },
      () => {
        if (this.ctx === ctx) this.stale = true;
      },
    );
  }

  private dropContext(): void {
    const old = this.ctx;
    this.stopAll();
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.stale = false;
    this.resumeAskedAt = null;
    try {
      void old?.close().catch(() => undefined);
    } catch {
      /* ignore */
    }
  }

  private handleVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.stale = this.ctx !== null;
      return;
    }
    // Desktop browsers and Android resume without a gesture; iOS waits for the next tap.
    if (this.ctx && needsResume(this.ctx)) void this.ctx.resume().catch(() => undefined);
  };

  /** Decodes every asset that is not there yet, so a file that failed on a bad connection gets another chance. */
  public preload(): Promise<void> {
    const ctx = this.ensureContext();
    const missing = SOUND_ASSET_IDS.filter((id) => !this.buffers.has(id));
    if (!ctx || !this.fetchAsset || !missing.length || this.preloads >= MAX_PRELOADS) return Promise.resolve();
    if (this.preloading) return this.preloading;
    const fetchAsset = this.fetchAsset;
    this.preloads++;
    this.preloading = Promise.all(
      missing.map(async (id) => {
        try {
          const data = await fetchAsset(`${AUDIO_BASE}${id}.mp3`);
          this.buffers.set(id, await ctx.decodeAudioData(data));
        } catch {
          // Missing or undecodable file: the synth stand-in keeps the cue audible.
        }
      }),
    ).then(() => {
      this.preloading = null;
    });
    return this.preloading;
  }

  public hasBuffer(id: string): boolean {
    return this.buffers.has(id);
  }

  private installUnlockListeners(): void {
    if (this.unlockCleanup || typeof window === 'undefined') return;
    // Kept for the page's lifetime: after an app switch iOS needs another gesture to start the sound.
    const handler = () => {
      if (this.ctx && !this.stale && !needsResume(this.ctx)) void this.preload();
      else this.unlock();
    };
    const opts = { capture: true, passive: true } as const;
    window.addEventListener('pointerdown', handler, opts);
    window.addEventListener('keydown', handler, opts);
    window.addEventListener('touchend', handler, opts);
    window.addEventListener('pageshow', this.handleVisibility);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.unlockCleanup = () => {
      window.removeEventListener('pointerdown', handler, opts);
      window.removeEventListener('keydown', handler, opts);
      window.removeEventListener('touchend', handler, opts);
      window.removeEventListener('pageshow', this.handleVisibility);
      document.removeEventListener('visibilitychange', this.handleVisibility);
      this.unlockCleanup = null;
    };
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx && (this.ctx.state as string) === 'closed') this.dropContext();
    if (this.ctx) return this.ctx;
    if (!this.Ctor) return null;
    try {
      const ctx = new this.Ctor();
      const master = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.12;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      ctx.onstatechange = () => {
        // A call or Siri interrupts without hiding the page.
        if (this.ctx === ctx && (ctx.state as string) === 'interrupted') this.stale = true;
      };
      master.gain.value = MASTER_VOLUME;
      const len = Math.floor(ctx.sampleRate * 0.25);
      const noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = noise;
    } catch {
      this.ctx = null;
      this.master = null;
    }
    return this.ctx;
  }

  private stopAll(): void {
    for (const src of this.active) {
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
    }
    this.active.clear();
  }

  private track(src: AudioScheduledSourceNode): void {
    this.active.add(src);
    src.onended = () => this.active.delete(src);
  }

  // ---------------------------------------------------------------- playback

  /** Next variant for an event: random, never the same file twice in a row when there is a choice. */
  public nextVariant(event: SoundEvent): string {
    const variants = SOUND_SPECS[event].variants;
    if (variants.length === 1) return variants[0];
    const last = this.lastVariant.get(event);
    const pool = variants.filter((v) => v !== last);
    const pick = pool[Math.min(pool.length - 1, Math.floor(this.random() * pool.length))];
    this.lastVariant.set(event, pick);
    return pick;
  }

  /**
   * Play a cue. Returns true when it was dispatched to the audio graph, false when it was dropped
   * (muted, cooldown, still locked by the browser, or no audio available).
   */
  public play(name: PokerSoundName, opts: PlayOptions = {}): boolean {
    if (this.muted) return false;
    const { event, gain: aliasGain } = resolveSound(name);
    const spec = SOUND_SPECS[event];
    const t = this.now();
    const last = this.lastPlayedAt.get(event);
    if (spec.cooldownMs && last !== undefined && t - last < spec.cooldownMs) return false;

    const ctx = this.ensureContext();
    if (!ctx || !this.master) return false;
    if (needsResume(ctx)) {
      void ctx.resume().catch(() => undefined);
      // Started now it would wait, with everything else, for the first tap and then play in one burst.
      if (!this.inGesture()) return false;
    }
    this.lastPlayedAt.set(event, t);

    const extra = (opts.gain ?? 1) * aliasGain;
    const variant = this.nextVariant(event);
    const buffer = this.buffers.get(variant);
    try {
      if (buffer) {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const g = ctx.createGain();
        const varyGain = spec.vary ? 1 + (this.random() * 2 - 1) * 0.06 : 1;
        const rate = (spec.vary ? 0.96 + this.random() * 0.08 : 1) * (opts.rate ?? 1);
        if (rate !== 1) src.playbackRate.value = rate;
        g.gain.value = spec.baseGain * varyGain * extra;
        src.connect(g).connect(this.master);
        this.track(src);
        src.start(ctx.currentTime);
      } else if (spec.synth) {
        this.playSynth(ctx, spec.synth, spec.baseGain * extra * 1.4);
      }
    } catch {
      return false;
    }
    return true;
  }

  // ---------------------------------------------------------------- procedural stand-ins

  private playSynth(ctx: AudioContext, name: SynthName, vol: number): void {
    const out = this.master;
    if (!out) return;
    const now = ctx.currentTime;
    const noise = (filterType: BiquadFilterType, f0: number, f1: number | null, q: number, peak: number, attack: number, end: number) => {
      if (!this.noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(f0, now);
      if (f1 !== null) filter.frequency.exponentialRampToValueAtTime(f1, now + end * 0.9);
      filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0011, peak * vol), now + attack);
      g.gain.exponentialRampToValueAtTime(0.0008, now + end);
      src.connect(filter).connect(g).connect(out);
      this.track(src);
      src.start(now);
      src.stop(now + end + 0.01);
    };
    const tone = (type: OscillatorType, f0: number, f1: number | null, at: number, peak: number, attack: number, end: number) => {
      const t = now + at;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t);
      if (f1 !== null) osc.frequency.exponentialRampToValueAtTime(f1, t + end * 0.9);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0008, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0009, peak * vol), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0005, t + end);
      osc.connect(g).connect(out);
      this.track(osc);
      osc.start(t);
      osc.stop(t + end + 0.01);
    };
    switch (name) {
      case 'cardDeal':
        return noise('bandpass', 2400 + this.random() * 450, null, 1.8, 0.3, 0.008, 0.065);
      case 'cardFlip':
        return noise('highpass', 1800, null, 0.7, 0.24, 0.012, 0.085);
      case 'foldSlide':
        return noise('bandpass', 1400, 700, 1.2, 0.18, 0.018, 0.12);
      case 'feltTap':
        return noise('lowpass', 620, 260, 0.7, 0.12, 0.005, 0.06);
      case 'tomatoThrow':
        return noise('bandpass', 520, 1650, 2.4, 0.14, 0.06, 0.18);
      case 'tomatoSplat':
        tone('sine', 190, 65, 0, 0.3, 0.006, 0.14);
        return noise('lowpass', 1800, 420, 0.8, 0.16, 0.004, 0.09);
      case 'chipBet':
        [0, 0.032 + this.random() * 0.014].forEach((at, i) => {
          const f = 2650 + i * 240 + (this.random() * 180 - 90);
          [1, 1.58, 2.32].forEach((m, h) => tone('sine', f * m, f * m * 0.96, at, 0.2 / (h + 1), 0.003, 0.048));
        });
        return;
      case 'chipTick': {
        const f = 2480 + (this.random() * 220 - 110);
        tone('sine', f, f * 0.95, 0, 0.12, 0.002, 0.034);
        return tone('sine', f * 1.58, f * 1.5, 0, 0.06, 0.002, 0.034);
      }
      case 'checkKnock':
        tone('triangle', 185, 78, 0, 0.45, 0.004, 0.07);
        return tone('triangle', 172, 78, 0.115, 0.45, 0.004, 0.07);
      case 'potWin':
        for (let i = 0; i < 6; i++) tone('sine', 2400 + i * 165 + this.random() * 120, null, i * 0.048, 0.16, 0.003, 0.055);
        return;
      case 'turnPing':
        tone('sine', 587.33, null, 0, 0.16, 0.01, 0.28);
        return tone('sine', 880, null, 0.065, 0.12, 0.01, 0.28);
      case 'emojiPop':
        return tone('sine', 340, 760, 0, 0.2, 0.01, 0.075);
    }
  }
}

export const soundEngine = new PokerSoundEngine();
