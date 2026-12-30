import { memoryStorage } from './support/memoryStorage';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emoteSound } from '../src/audio/emoteSound';
import { STICKERS } from '../shared/cosmetics/loadout';
import { PokerSoundEngine, SOUND_ASSET_IDS, SOUND_SPECS, resolveSound, type SoundEngineOptions } from '../src/audio/soundEngine';
import { DEAL_MAX_IMPULSES, DEAL_STEP_MS, FLIP_LEAD_MS, FLIP_STEP_MS, CLOCK_SILENT, clockSays, tableStateCues, tableStateFeel, timerCallMs, timerTickSecond } from '../src/audio/tableCues';
import { seatActionSound } from '../src/hooks/useSeatActionEvents';
import type { PublicSeatState, PublicTableState } from '../shared/types/protocol';

// ---- a minimal Web Audio fake: records started sources ----
class FakeParam {
  value = 1;
  setValueAtTime() {}
  exponentialRampToValueAtTime() {}
  setTargetAtTime(v: number) {
    this.value = v;
  }
  cancelScheduledValues() {}
}
class FakeNode {
  gain = new FakeParam();
  connect<T>(n: T): T {
    return n;
  }
}
class FakeSource extends FakeNode {
  buffer: unknown = null;
  playbackRate = new FakeParam();
  frequency = new FakeParam();
  type = 'sine';
  onended: (() => void) | null = null;
  stopped = false;
  constructor(private readonly log: FakeSource[]) {
    super();
  }
  start() {
    this.log.push(this);
  }
  stop() {
    this.stopped = true;
  }
}
function fakeContextClass() {
  const started: FakeSource[] = [];
  class FakeCtx {
    state = 'running';
    currentTime = 0;
    sampleRate = 44100;
    destination = new FakeNode();
    createGain() {
      return new FakeNode();
    }
    createDynamicsCompressor() {
      return { threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam(), connect: (n: unknown) => n };
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: new FakeParam(), Q: new FakeParam(), connect: (n: unknown) => n };
    }
    createBuffer(_c: number, len: number) {
      return { getChannelData: () => new Float32Array(len) };
    }
    createBufferSource() {
      return new FakeSource(started);
    }
    createOscillator() {
      return new FakeSource(started);
    }
    async resume() {}
    async decodeAudioData(data: ArrayBuffer) {
      return { tag: new TextDecoder().decode(data) };
    }
  }
  return { Ctor: FakeCtx as unknown as new () => AudioContext, started };
}

function engine(opts: { now?: () => number; random?: () => number } = {}) {
  const fake = fakeContextClass();
  const e = new PokerSoundEngine({
    audioContext: fake.Ctor,
    storage: memoryStorage(),
    autoUnlock: false,
    fetchAsset: async (url) => new TextEncoder().encode(url).buffer,
    ...opts,
  });
  return { e, started: fake.started };
}

describe('soundEngine', () => {
  it('ships one asset per listed file (24 studio takes)', () => {
    expect(SOUND_ASSET_IDS.length).toBe(24);
  });

  it('never picks the same variant twice in a row', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const { e } = engine({ random });
    for (const ev of ['cardDeal', 'cardFlip', 'chipBet', 'checkTap'] as const) {
      expect(SOUND_SPECS[ev].variants.length).toBe(2);
      let last = '';
      for (let i = 0; i < 200; i++) {
        const v = e.nextVariant(ev);
        expect(v).not.toBe(last);
        last = v;
      }
    }
  });

  it('throttles sliderTick to one play per 50 ms', () => {
    let t = 1000;
    const { e } = engine({ now: () => t });
    expect(e.play('sliderTick')).toBe(true);
    t += 20;
    expect(e.play('sliderTick')).toBe(false);
    t += 29;
    expect(e.play('sliderTick')).toBe(false);
    t += 1;
    expect(e.play('sliderTick')).toBe(true);
  });

  it('keeps cardDeal >= 35 ms and timerTick >= 850 ms apart', () => {
    let t = 0;
    const { e } = engine({ now: () => t });
    expect(e.play('cardDeal')).toBe(true);
    t += 30;
    expect(e.play('cardDeal')).toBe(false);
    t += 35;
    expect(e.play('cardDeal')).toBe(true);
    expect(e.play('timerTick')).toBe(true);
    t += 800;
    expect(e.play('timerTick')).toBe(false);
    t += 60;
    expect(e.play('timerTick')).toBe(true);
  });

  it('plays nothing while muted and stops running sounds', async () => {
    let t = 0;
    const { e, started } = engine({ now: () => (t += 1000) });
    e.unlock();
    await e.preload();
    expect(e.play('chipAllIn')).toBe(true);
    const running = started[started.length - 1];
    e.setMuted(true);
    expect(e.isMuted()).toBe(true);
    expect(running?.stopped).toBe(true);
    const before = started.length;
    expect(e.play('turnChime')).toBe(false);
    expect(started.length).toBe(before);
  });

  it('falls back without errors when there is no AudioContext', async () => {
    const e = new PokerSoundEngine({ audioContext: null, storage: memoryStorage(), autoUnlock: false, fetchAsset: null });
    expect(() => e.unlock()).not.toThrow();
    await expect(e.preload()).resolves.toBeUndefined();
    expect(e.play('chipRaise')).toBe(false);
    expect(e.play('turnPing')).toBe(false);
  });

  it('drops sounds the browser would hold back, so the first tap does not play them all at once', () => {
    const fake = fakeContextClass();
    let tapped = false;
    let state = 'suspended';
    class Locked extends (fake.Ctor as unknown as new () => object) {
      constructor() {
        super();
        Object.defineProperty(this, 'state', { get: () => state });
      }
    }
    const e = new PokerSoundEngine({
      audioContext: Locked as unknown as new () => AudioContext, storage: memoryStorage(), autoUnlock: false, fetchAsset: null, inGesture: () => tapped,
    });
    for (const s of ['cardDeal', 'chipBet', 'chipRaise', 'turnChime'] as const) expect(e.play(s)).toBe(false);
    expect(fake.started).toHaveLength(0);
    tapped = true; // the button that was tapped is heard: the context starts within the gesture
    expect(e.play('uiSwitch')).toBe(true);
    state = 'running';
    tapped = false;
    expect(e.play('cardDeal')).toBe(true);
  });

  it('loads a file again that failed the first time', async () => {
    let offline = true;
    let requests = 0;
    const e = new PokerSoundEngine({
      audioContext: fakeContextClass().Ctor, storage: memoryStorage(), autoUnlock: false,
      fetchAsset: async () => {
        requests++;
        if (offline) throw new Error('offline');
        return new ArrayBuffer(8);
      },
    });
    await e.preload();
    expect(e.hasBuffer(SOUND_ASSET_IDS[0])).toBe(false);
    offline = false;
    await e.preload();
    expect(e.hasBuffer(SOUND_ASSET_IDS[0])).toBe(true);
    await e.preload();
    expect(requests).toBe(2 * SOUND_ASSET_IDS.length);
  });

  it('takes sounds out of the package of the iOS app, whose answers have no HTTP status, and still refuses a real error', async () => {
    for (const [status, there] of [[0, true], [200, true], [404, false]] as const) {
      vi.stubGlobal('fetch', async () => ({ ok: status === 200, status, arrayBuffer: async () => new ArrayBuffer(4) }));
      const e = new PokerSoundEngine({ audioContext: fakeContextClass().Ctor, storage: memoryStorage(), autoUnlock: false });
      await e.preload();
      expect(e.hasBuffer(SOUND_ASSET_IDS[0]), String(status)).toBe(there);
    }
    vi.unstubAllGlobals();
  });

  it('uses decoded buffers once preloaded and the synth before that', async () => {
    const { e, started } = engine({ now: () => 0 });
    expect(e.play('checkTap')).toBe(true); // synth stand-in: oscillators
    expect(started.every((s) => s.buffer === null)).toBe(true);
    e.unlock();
    await e.preload();
    for (const id of SOUND_ASSET_IDS) expect(e.hasBuffer(id)).toBe(true);
  });

  it('maps legacy names onto the new events', () => {
    expect(resolveSound('turnPing').event).toBe('turnChime');
    expect(resolveSound('foldSlide')).toEqual({ event: 'cardDeal', gain: 0.7 });
    expect(resolveSound('chipRaise').event).toBe('chipRaise');
  });
});

describe('seat action cues', () => {
  const ev = (kind: Parameters<typeof seatActionSound>[0]['kind'], amount = 0, playerId = 'p2') => ({ kind, amount, playerId });
  it('maps actions to foley', () => {
    expect(seatActionSound(ev('check'), 20, 'p1')?.name).toBe('checkTap');
    expect(seatActionSound(ev('call', 20), 20, 'p1')?.name).toBe('chipSingle');
    expect(seatActionSound(ev('call', 60), 20, 'p1')?.name).toBe('chipBet');
    expect(seatActionSound(ev('bet', 60), 20, 'p1')?.name).toBe('chipBet');
    expect(seatActionSound(ev('raise', 120), 20, 'p1')?.name).toBe('chipRaise');
    expect(seatActionSound(ev('allin', 900), 20, 'p1')?.name).toBe('chipAllIn');
    expect(seatActionSound(ev('win', 300), 20, 'p1')?.name).toBe('chipPotWin');
    expect(seatActionSound(ev('blind', 10), 20, 'p1')).toBeNull();
  });
  it("leaves the hero's fold to the 3D throw and plays opponents' folds softly", () => {
    expect(seatActionSound(ev('fold', 0, 'p1'), 20, 'p1')).toBeNull();
    expect(seatActionSound(ev('fold', 0, 'p2'), 20, 'p1')).toEqual({ name: 'cardDeal', gain: 0.7 });
  });
});

describe('table cues', () => {
  const seat = (i: number, extra: Partial<PublicSeatState> = {}): PublicSeatState =>
    ({ seatIndex: i, playerId: `p${i}`, status: 'active', revealSeq: 0, ...extra }) as PublicSeatState;
  const table = (extra: Partial<PublicTableState>): PublicTableState =>
    ({ handId: 'h1', street: 'preflop', board: [], dealerSeatIndex: 0, seats: [seat(0), seat(1)], ...extra }) as PublicTableState;

  it('staggers the deal at 65 ms with at most 5 impulses, puck first', () => {
    const nine = Array.from({ length: 9 }, (_, i) => seat(i));
    const cues = tableStateCues(table({ handId: 'h1', seats: nine }), table({ handId: 'h2', dealerSeatIndex: 1, seats: nine }), 0);
    expect(cues[0]?.name).toBe('dealerMove');
    const deals = cues.filter((c) => c.name === 'cardDeal');
    expect(deals.length).toBe(DEAL_MAX_IMPULSES);
    expect((deals[1]?.at ?? 0) - (deals[0]?.at ?? 0)).toBe(DEAL_STEP_MS);
  });

  it('flips each flop card as it turns over, turn / river once', () => {
    const flop = tableStateCues(table({ board: [] }), table({ board: ['As', 'Kd', '7c'] as never }), 0);
    expect(flop.map((c) => c.at)).toEqual([FLIP_LEAD_MS, FLIP_LEAD_MS + FLIP_STEP_MS, FLIP_LEAD_MS + 2 * FLIP_STEP_MS]);
    const turn = tableStateCues(table({ board: ['As', 'Kd', '7c'] as never }), table({ board: ['As', 'Kd', '7c', '2h'] as never }), 0);
    expect(turn).toEqual([{ name: 'cardFlip', at: FLIP_LEAD_MS }]);
  });

  it("tosses the hero's shown cards and flips opponents'", () => {
    const cues = tableStateCues(
      table({ street: 'showdown' }),
      table({ street: 'showdown', seats: [seat(0, { revealSeq: 1 }), seat(1, { revealSeq: 1 })] }),
      0,
    );
    expect(cues.map((c) => c.name)).toEqual(['cardToss', 'cardFlip']);
  });

  const feltIn = (prev: PublicTableState, next: PublicTableState, me: number | null = 0) =>
    tableStateCues(prev, next, me).flatMap((c) => (c.feel ? [c.feel] : []));
  const two = [seat(0, { hasCards: true }), seat(1, { hasCards: true })];

  it('is felt once when the own cards come, but not by whoever is first to act or comes back in the middle of a hand', () => {
    const before = table({ handId: 'h1', seats: two });
    expect(feltIn(before, table({ handId: 'h2', seats: two, activeSeatIndex: 1 }))).toEqual(['deal']);
    expect(feltIn(before, table({ handId: 'h2', seats: two, activeSeatIndex: 0 }))).toEqual([]);
    expect(feltIn(before, table({ handId: 'h2', seats: two, activeSeatIndex: 1, street: 'flop', board: ['As', 'Kd', '7c'] as never }))).toEqual([]);
    expect(feltIn(before, table({ handId: 'h2', seats: two, activeSeatIndex: 1 }), null)).toEqual([]);
  });

  it('lets a player who is all-in feel every street of the runout, the river strongest', () => {
    const cards = ['As', 'Kd', '7c', '2h', '9s'];
    const at = (n: number, extra: Partial<PublicTableState> = {}) => table({ seats: two, activeSeatIndex: null, board: cards.slice(0, n) as never, ...extra });
    expect(feltIn(at(0), at(3))).toEqual(['place']);
    expect(feltIn(at(3), at(4))).toEqual(['place']);
    expect(feltIn(at(4), at(5))).toEqual(['done']);
    expect(feltIn(at(0), at(5)), 'a table that catches up').toEqual([]);
    expect(feltIn(at(3), at(4, { activeSeatIndex: 1 })), 'betting goes on').toEqual([]);
    const folded = [seat(0, { hasCards: true, status: 'folded' }), seat(1, { hasCards: true })];
    expect(feltIn(at(3, { seats: folded }), at(4, { seats: folded })), 'already folded').toEqual([]);
    expect(feltIn(at(3), at(4), null), 'only watching').toEqual([]);
  });

  it('calls a player the table takes for absent, and says once that a rebuy arrived', () => {
    const with_ = (isAfk: boolean, rebuyCount: number, playerId = 'p0') =>
      table({ seats: [seat(0, { playerId, competitive: { isAfk } as never }), seat(1)], ledger: [{ playerId: 'p0', rebuyCount }] as never });
    expect(tableStateFeel(with_(false, 0), with_(true, 0), 0)).toBe('turn');
    expect(tableStateFeel(with_(true, 0), with_(true, 0), 0)).toBeNull();
    expect(tableStateFeel(with_(false, 0), with_(false, 1), 0)).toBe('done');
    expect(tableStateFeel(with_(false, 1), with_(false, 1), 0)).toBeNull();
    expect(tableStateFeel(with_(false, 0, 'x'), with_(true, 1), 0), 'somebody else sat there').toBeNull();
    expect(tableStateFeel(with_(false, 0), with_(true, 1), null)).toBeNull();
  });

  it('ticks the last five whole seconds only', () => {
    expect(timerTickSecond(null, 0)).toBeNull();
    expect(timerTickSecond(10_000, 0)).toBeNull();
    expect(timerTickSecond(5_000, 0)).toBe(5);
    expect(timerTickSecond(5_000, 4_100)).toBe(1);
    expect(timerTickSecond(5_000, 5_000)).toBeNull();
  });

  it('calls ten seconds before the end, in a shorter turn at its half', () => {
    expect(timerCallMs(60)).toBe(10_000);
    expect(timerCallMs(25)).toBe(10_000);
    expect(timerCallMs(20)).toBe(10_000);
    expect(timerCallMs(15)).toBe(7_500);
  });

  /** Everything the clock of one turn says, looked at every 100 ms as the page does. */
  const heard = (turnSec: number, from = 0, said = CLOCK_SILENT) => {
    const deadline = turnSec * 1000;
    const out: string[] = [];
    for (let now = from; now <= deadline + 500; now += 100) {
      const says = clockSays(said, deadline, turnSec, now);
      said = says.said;
      if (says.sound || says.feel) out.push(`${(deadline - now) / 1000}s ${says.sound ?? '-'} ${says.feel ?? '-'}`);
    }
    return { out, said };
  };

  it('calls the player back once while there is time, ticks the last five seconds and warns the hand at three', () => {
    expect(heard(20).out).toEqual([
      '10s turnChime late',
      '5s timerTick -', '4s timerTick -', '3s timerTick hurry', '2s timerTick -', '1s timerTick -',
    ]);
    expect(heard(15).out[0]).toBe('7.5s turnChime late');
  });

  it('leaves a turn of ten seconds and less to its ticking seconds', () => {
    expect(heard(10).out).toEqual(['5s timerTick -', '4s timerTick -', '3s timerTick hurry', '2s timerTick -', '1s timerTick -']);
  });

  it('calls at once whoever comes back late, and not again in seconds that tick already', () => {
    expect(heard(20, 12_000).out[0]).toBe('8s turnChime late');
    expect(heard(20, 16_000).out).toEqual(['4s timerTick -', '3s timerTick hurry', '2s timerTick -', '1s timerTick -']);
  });

  it('calls and warns again only for a clock with more time on it', () => {
    const { said } = heard(20);
    expect(said).toEqual({ called: true, warned: false, second: 1 });
    // The same turn looked at again, as after a deadline corrected by a few milliseconds: nothing is said twice.
    expect(clockSays({ called: true, warned: true, second: 3 }, 20_000, 20, 17_050)).toEqual({ said: { called: true, warned: true, second: 3 }, sound: null, feel: null });
    // The time reserve puts time on the clock: it calls again when that runs short.
    expect(clockSays({ called: true, warned: true, second: 3 }, 50_000, 30, 17_100).said).toEqual({ called: false, warned: false, second: 3 });
    expect(heard(30, 17_100, { called: false, warned: false, second: null }).out[0]).toBe('10s turnChime late');
  });
});

describe('sound after an app switch (iOS interruption)', () => {
  function stallableEngine(resumeBehaviour: 'resolve' | 'reject' | 'hang', opts: SoundEngineOptions = {}) {
    const made: { state: string; resumes: number; closed: boolean; onstatechange?: () => void }[] = [];
    const clock = { t: 0 };
    const { Ctor: Base } = fakeContextClass();
    class Ctx extends (Base as unknown as new () => { state: string }) {
      resumes = 0;
      closed = false;
      constructor() {
        super();
        made.push(this);
      }
      resume() {
        this.resumes++;
        if (resumeBehaviour === 'reject') return Promise.reject(new Error('InvalidStateError'));
        if (resumeBehaviour === 'hang') return new Promise<void>(() => undefined);
        this.state = 'running';
        return Promise.resolve();
      }
      close() {
        this.closed = true;
        this.state = 'closed';
        return Promise.resolve();
      }
    }
    const e = new PokerSoundEngine({
      audioContext: Ctx as unknown as new () => AudioContext,
      storage: memoryStorage(),
      autoUnlock: false,
      fetchAsset: null,
      now: () => clock.t,
      ...opts,
    });
    return { e, made, clock };
  }

  it('treats WebKit "interrupted" like "suspended" and resumes on play and on the next gesture', async () => {
    const { e, made } = stallableEngine('resolve');
    e.unlock();
    made[0].state = 'interrupted';
    e.play('stickerPop');
    expect(made[0].resumes).toBe(1);
    made[0].state = 'interrupted';
    e.unlock();
    await Promise.resolve();
    expect(made[0].resumes).toBe(2);
    expect(made[0].state).toBe('running');
    expect(made.length).toBe(1);
  });

  it('replaces a context whose resume is rejected after the interruption', async () => {
    const { e, made } = stallableEngine('reject');
    e.unlock();
    made[0].state = 'interrupted';
    e.unlock();
    await new Promise((r) => setTimeout(r, 0));
    e.unlock();
    expect(made[0].closed).toBe(true);
    expect(made.length).toBe(2);
    expect(e.play('stickerPop')).toBe(true);
  });

  it('gives a slow resume time and replaces the context only at a later tap', async () => {
    const { e, made, clock } = stallableEngine('hang');
    e.unlock();
    made[0].state = 'suspended';
    e.unlock();
    clock.t += 700; // the same tap still going on, or the phone is slow to start its audio
    e.unlock();
    expect(made.length).toBe(1);
    clock.t += 1500;
    e.unlock();
    expect(made[0].closed).toBe(true);
    expect(made.length).toBe(2);
  });

  describe('with the page listeners', () => {
    const page = () => {
      const win = new EventTarget();
      const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
      vi.stubGlobal('window', win);
      vi.stubGlobal('document', doc);
      const show = (visibilityState: string) => {
        doc.visibilityState = visibilityState;
        doc.dispatchEvent(new Event('visibilitychange'));
      };
      const tap = () => ['pointerdown', 'touchend'].forEach((type) => win.dispatchEvent(new Event(type)));
      return { show, tap };
    };
    afterEach(() => vi.unstubAllGlobals());

    it('starts a fresh context at the first tap after coming back, even if the old one claims to run', async () => {
      const { show, tap } = page();
      const { e, made } = stallableEngine('resolve', { autoUnlock: true, fetchAsset: async () => new ArrayBuffer(8) });
      tap();
      await e.preload();
      expect(made.length).toBe(1);
      show('hidden');
      show('visible');
      expect(made[0].state).toBe('running');
      tap();
      expect(made[0].closed).toBe(true);
      expect(made.length).toBe(2);
      expect(made[1].state).toBe('running');
      expect(e.hasBuffer('chip-allin')).toBe(true);
      expect(e.play('chipAllIn')).toBe(true);
      tap();
      expect(made.length).toBe(2);
    });

    it('does the same after a call or Siri, which interrupt without hiding the page', () => {
      const { tap } = page();
      const { made } = stallableEngine('resolve', { autoUnlock: true });
      tap();
      made[0].state = 'interrupted';
      made[0].onstatechange?.();
      made[0].state = 'running';
      made[0].onstatechange?.();
      tap();
      expect(made.length).toBe(2);
    });
  });

  it('replaces a context the browser closed', () => {
    const { e, made } = stallableEngine('resolve');
    e.unlock();
    made[0].state = 'closed';
    expect(e.play('stickerPop')).toBe(true);
    expect(made.length).toBe(2);
  });
});

describe('emote sounds by mood', () => {
  it('gives the venting stickers the angry sound and every other sticker the pop', () => {
    expect(emoteSound('salt')).toBe('stickerAngry');
    expect(emoteSound('skull')).toBe('stickerAngry');
    expect(emoteSound('storm_cloud')).toBe('stickerAngry');
    for (const id of ['laugh', 'clap', 'fire', 'gg', 'cat_wave', 'unknown']) expect(emoteSound(id)).toBe('stickerPop');
  });

  it('only names stickers that exist', () => {
    const ids = new Set(STICKERS.map((s) => s.id));
    for (const id of ['salt', 'skull', 'storm_cloud']) expect(ids.has(id)).toBe(true);
  });
});
