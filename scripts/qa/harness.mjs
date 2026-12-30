/**
 * Browser QA harness: the real server table (party/pokerTable.ts) runs inside this Node process and answers the
 * page's PartySocket through Playwright's WebSocket routing. Fixed card order (rigged decks), scripted opponents,
 * a frozen clock (page Date.now === server now) and a log of every message the page sends.
 *
 * Nothing here ships with the app. It needs the site on :5173 (npm run dev) or at QA_BASE, and once the browser:
 *   npx playwright install chromium
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BASE = process.env.QA_BASE ?? 'http://localhost:5173';
export const OUT = process.env.QA_OUT ?? path.join(ROOT, '.claude', 'qa-screenshots');

let serverMod = null;
export async function loadServer() {
  if (serverMod) return serverMod;
  // One folder per process: scripts that run side by side must not overwrite each other's bundle while it is read.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokertable-qa-'));
  const { build } = await import('vite');
  await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: { ssr: true, outDir: dir, emptyOutDir: false, rolldownOptions: {
      input: { table: path.join(ROOT, 'party/pokerTable.ts'), random: path.join(ROOT, 'shared/utils/seededRandom.ts') },
      output: { entryFileNames: '[name].mjs' },
    } },
  });
  const load = (file) => import(pathToFileURL(path.join(dir, file)).href);
  serverMod = { ...(await load('table.mjs')), ...(await load('random.mjs')) };
  fs.rmSync(dir, { recursive: true, force: true });
  return serverMod;
}

const ALL = [];
for (const s of 'SHDC') for (const r of 'AKQJT98765432') ALL.push(`${r}${s}`);

/** Deck that deals `holes` in deal order (clockwise from the seat left of the button), then the board. */
export function riggedDeck(holes, board) {
  const used = new Set([...holes.flat(), ...board]);
  const filler = ALL.filter((c) => !used.has(c));
  const deck = [];
  for (let r = 0; r < holes[0].length; r++) for (const h of holes) deck.push(h[r]);
  deck.push(filler.shift(), board[0], board[1], board[2], filler.shift(), board[3], filler.shift(), board[4], ...filler);
  return deck;
}

/** Hero on seat 0 holds 7d 7s in hand 1 (dealer = seat 0, so the hero is dealt last). */
export function heroDeck(seats, hero = ['7D', '7S'], board = ['KH', '9C', '4D', '2S', 'JC']) {
  const others = [['AC', 'QD'], ['8H', '8C'], ['KS', 'TD'], ['5C', '6C'], ['AH', '3H'], ['QS', 'JD'], ['9S', 'TS'], ['4H', '4S']];
  return riggedDeck([...others.slice(0, seats - 1), hero], board);
}

export const NPC_NAMES = ['Mara', 'Jonas', 'Aiko', 'Benedikt', 'Luzie', 'Tom', 'Friederike', 'Kenji'];

/** The three-card rule belongs to public tables; with the key everybody counts as invited and the first one is host. */
const INVITE_KEY = 'K7P2QX';

export const SHARED_ID = 'QAHAND23456789ABCDEF';

export class MockRoom {
  /**
   * @param {{ seats?: number, sb?: number, bb?: number, stack?: number, timer?: number, decks?: string[][],
   *   three?: boolean, names?: string[], timings?: object, frozen?: boolean, seed?: number, patch?: (state: any) => any }} o
   */
  constructor(o = {}) {
    this.o = { seats: 6, sb: 5, bb: 10, stack: 1000, timer: 60, decks: [], names: NPC_NAMES, frozen: true, ...o };
    this.clock = Date.UTC(2026, 0, 15, 20, 0, 0);
    this.sent = [];
    this.pageConns = new Map();
    this.npc = new Map();
    this.connSeq = 0;
    this.wsCount = 0;
    this.patch = o.patch ?? null;
  }

  async init() {
    const { PokerTable, randomFrom } = await loadServer();
    const decks = [...this.o.decks];
    this.table = new PokerTable({
      roomCode: this.o.roomCode ?? 'CLUB-QA234',
      deckFactory: () => decks.shift() ?? heroDeck(this.o.seats),
      now: this.o.frozen ? () => this.clock : undefined,
      botRng: randomFrom(this.o.seed ?? 7),
      timings: { botThinkMs: 400, autoStartDelayMs: 600, showdownHoldMs: 3500, showWindowMs: 3500, ...(this.o.three ? { botArrivalMs: 1e9 } : {}), ...(this.o.timings ?? {}) },
      // What the page shared last, as the link would show it.
      handShelf: { put: async (replay) => ((this.shared = replay), { id: SHARED_ID, key: 'K'.repeat(20) }) },
      transport: {
        send: (connId, msg) => {
          const ws = this.pageConns.get(connId);
          if (ws) {
            if (msg.type === 'state:sync') this.lastPageSync = { connId, msg };
            let out = msg;
            if (msg.type === 'state:sync' && this.patch) out = { ...msg, state: this.patch(structuredClone(msg.state)) };
            try {
              ws.send(JSON.stringify(out));
            } catch {
              /* page gone */
            }
          }
          const n = this.npc.get(connId);
          if (n && msg.type === 'state:sync') n.state = msg.state;
          if (msg.type === 'state:sync') this.last = msg.state;
        },
        close: (connId, code, reason) => this.pageConns.get(connId)?.close({ code, reason }),
      },
    });
    await this.table.configure({
      smallBlind: this.o.sb, bigBlind: this.o.bb, startingStack: this.o.stack, turnTimerSec: this.o.timer, maxSeats: this.o.seats,
      fillEmptySeatsWithBots: !!this.o.bots,
      ...(this.o.three ? { visibility: 'public', inviteKey: INVITE_KEY, threeCardRule: true } : {}),
    });
    return this;
  }

  /** Route the page's party socket into this table and (frozen clock) pin the page's Date.now to the table's. */
  async attach(page) {
    this.page = page;
    if (this.o.frozen) await page.clock.setFixedTime(this.clock);
    await page.routeWebSocket(/\/parties\/main\//, (ws) => {
      const connId = `page-${++this.connSeq}`;
      this.wsCount += 1;
      this.pageConnId = connId;
      this.pageConns.set(connId, ws);
      const params = Object.fromEntries(new URL(ws.url()).searchParams.entries());
      // The room is configured by the harness; creation params of the page are ignored.
      for (const k of ['sb', 'bb', 'stack', 'timer', 'seats', 'bots']) delete params[k];
      if (this.o.three) params.inv = INVITE_KEY;
      void this.table.connect(connId, params);
      ws.onMessage((raw) => {
        try {
          this.sent.push({ at: Date.now(), ...JSON.parse(String(raw)) });
        } catch {
          /* ignore */
        }
        void this.table.handleRaw(connId, String(raw));
      });
      ws.onClose(() => {
        this.pageConns.delete(connId);
        void this.table.disconnect(connId);
      });
    });
  }

  /** Move the shared clock (server + page) forward. */
  async advance(ms) {
    this.clock += ms;
    if (this.page && this.o.frozen) await this.page.clock.setFixedTime(this.clock);
  }

  async addNpc(seatIndex, name) {
    const connId = `npc-${seatIndex}`;
    this.npc.set(connId, { seatIndex, state: null });
    await this.table.connect(connId, this.o.three ? { inv: INVITE_KEY } : {});
    await this.table.handleMessage(connId, { type: 'seat:join', seatIndex, name: name ?? this.o.names[(seatIndex - 1 + 8) % 8] });
  }

  /** Seat scripted opponents on every seat but `hero`. */
  async fill(hero = 0, count = this.o.seats - 1) {
    let placed = 0;
    for (let i = 0; i < this.o.seats && placed < count; i++) {
      if (i === hero) continue;
      await this.addNpc(i);
      placed += 1;
    }
  }

  /** Sit the page's own connection down without the join dialog, as soon as the page is connected. */
  async seatHero(seatIndex = 0, name = 'LayoutTest') {
    for (const end = Date.now() + 15000; !this.pageConnId && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20));
    await this.table.handleMessage(this.pageConnId, { type: 'seat:join', seatIndex, name });
  }

  state() {
    return this.table.viewFor(null);
  }

  async npcAct(seatIndex, action, amount) {
    const st = this.state();
    await this.table.handleMessage(`npc-${seatIndex}`, {
      type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action, ...(amount !== undefined ? { amount } : {}),
    });
  }

  /** An opponent sends a sticker. */
  async npcSay(seatIndex, emojiId) {
    await this.table.handleMessage(`npc-${seatIndex}`, { type: 'emoji:send', emojiId });
  }

  async start() {
    const host = this.state().seats.find((s) => s && s.isHost);
    const conn = host && this.npc.has(`npc-${host.seatIndex}`) ? `npc-${host.seatIndex}` : this.pageConnId;
    await this.table.handleMessage(conn, { type: 'admin:startHand' });
  }

  /**
   * Let scripted opponents act until it is `hero`'s turn (or the hand ends). `policy(state, seat)` returns
   * [action, amount?]; default: check or call.
   */
  async runTo(hero = 0, policy = defaultPolicy, max = 60) {
    for (let k = 0; k < max; k++) {
      const st = this.state();
      const a = st.activeSeatIndex;
      if (a === null || a === hero || st.street === 'waiting' || st.street === 'showdown') return st;
      const seat = st.seats[a];
      const [action, amount] = policy(st, seat);
      await this.npcAct(a, action, amount);
    }
    return this.state();
  }

  /** Everybody moves all-in, the page's own seat too; the board then runs out. */
  async shoveAll() {
    for (let k = 0; k < 2 * this.o.seats && this.state().activeSeatIndex !== null; k++) {
      const st = this.state();
      const seat = st.seats[st.activeSeatIndex];
      const action = st.currentHighBet >= seat.stack + seat.currentBet ? 'call' : 'allin';
      if (seat.seatIndex === 0) await this.table.handleMessage(this.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action });
      else await this.npcAct(seat.seatIndex, action);
    }
  }

  /** Send the page its last table state again, through the current `patch` (a state change under the finger). */
  resend() {
    const l = this.lastPageSync;
    const ws = l && this.pageConns.get(l.connId);
    if (!ws) return false;
    const state = this.patch ? this.patch(structuredClone(l.msg.state)) : l.msg.state;
    ws.send(JSON.stringify({ ...l.msg, state }));
    return true;
  }

  /** Game actions the page itself sent. */
  actions() {
    return this.sent.filter((m) => m.type === 'game:action');
  }
}

export function defaultPolicy(st, seat) {
  return st.currentHighBet > seat.currentBet ? ['call'] : ['check'];
}

/** Preflop: the first voluntary actor raises to `to`, everybody else folds; later streets: check / call. */
export function raiseThenFold(to = 25) {
  return (st, seat) => {
    if (st.street !== 'preflop') return defaultPolicy(st, seat);
    if (st.currentHighBet <= st.config.bigBlind) return ['raise', to];
    return st.currentHighBet > seat.currentBet ? ['fold'] : ['check'];
  };
}

export async function launch() {
  return chromium.launch();
}

/**
 * What an iPhone keeps for status bar, Dynamic Island and home bar while the app fills the screen, by its size:
 * [top, right, bottom, left]. On its side both long ends keep the same room, whichever way it is turned. An iPhone SE
 * has only the status bar, and none on its side.
 */
export const IPHONE_EDGES = {
  '375x667': [20, 0, 0, 0], '667x375': [0, 0, 0, 0],
  '390x844': [47, 0, 34, 0], '844x390': [0, 47, 21, 47],
  '393x852': [59, 0, 34, 0], '852x393': [0, 59, 21, 59],
  '402x874': [62, 0, 34, 0], '874x402': [0, 62, 21, 62],
  '440x956': [62, 0, 34, 0], '956x440': [0, 62, 21, 62],
};
const edgesOf = (w, h) => {
  const set = process.env.QA_SAFE;
  if (!set || set === 'off') return null;
  return set === 'iphone' ? IPHONE_EDGES[`${w}x${h}`] ?? null : set.split(',').map(Number);
};

/**
 * New page at a CSS-pixel size; `touch` emulates a phone (coarse pointer, touch events). `floppy`: he `waits` beside
 * the seat of somebody who knows the game, `explains` it to somebody who has never played, or is switched `off`.
 * `suits`: the card colours somebody has chosen before; null lets Floppy ask. `safe`: the edges a device keeps for
 * itself, [top, right, bottom, left]. Without it QA_SAFE decides: "62,0,34,0" for every size, "iphone" for the
 * iPhone of that size (IPHONE_EDGES), as in the app. A page in a browser has none of them.
 */
export async function openPage(browser, { w, h, touch = w <= 1024 && h <= 1024 ? true : false, dpr = 1, reducedMotion = 'no-preference', floppy = 'waits', suits = 'classic', safe = edgesOf(w, h) } = {}) {
  const context = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch, reducedMotion,
  });
  if (floppy !== 'explains') {
    await context.addInitScript((on) => {
      if (!localStorage.getItem('pokerclub:croupier')) localStorage.setItem('pokerclub:croupier', JSON.stringify({ hands: 10, understood: false, seen: [], on }));
    }, floppy === 'waits');
  }
  if (suits) await context.addInitScript((colors) => {
    if (!localStorage.getItem('pokerclub:suit-colors')) localStorage.setItem('pokerclub:suit-colors', colors);
  }, suits);
  const page = await context.newPage();
  if (safe) {
    const [top, right, bottom, left] = safe;
    await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom, left } });
  }
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') page.errors.push(m.text());
  });
  return page;
}

/** Fonts loaded and two quiet frames. */
export async function settle(page, ms = 500) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

/** One of the lobby's views by its id. A phone held upright shows the two ways to play only while one of them is open. */
export async function openView(page, view) {
  await page.locator('[data-qa="lobby-top"]').waitFor();
  const way = page.locator(`[data-qa="mode-${view}"]`);
  if (!(await way.count())) {
    await page.locator('[data-qa="tab-play"]').click();
    await way.waitFor();
  }
  await way.click();
}

/** A name written in "Konto" and confirmed. */
export async function rename(page, name) {
  if (!(await page.locator('[data-qa="name-edit"]').count())) await page.locator('[data-qa="account"]').click();
  await page.locator('[data-qa="name-edit"]').fill(name);
  await page.keyboard.press('Enter');
}

/** Every movement with an end has reached it, however slow the machine is. What breathes for ever is left alone. */
export const atRest = (page) =>
  page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished)));

export function shot(page, name) {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, name.endsWith('.png') ? name : `${name}.png`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return page.screenshot({ path: file }).then(() => file);
}

/**
 * Standard scene: `seats`-handed table, hero (seat 0, 7d 7s) on the clock facing a raise to 25
 * (pot 40, call 25, minimum raise 40).
 */
export async function heroTurnScene(browser, { w, h, seats = 6, touch, dpr, room: roomOpts = {}, policy, init } = {}) {
  const room = await new MockRoom({ seats, ...roomOpts }).init();
  const page = await openPage(browser, { w, h, touch, dpr });
  if (init) await page.addInitScript(init);
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage:not([data-bare])'), null, { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await room.runTo(0, policy ?? (seats === 2 ? defaultPolicy : raiseThenFold(25)));
  await settle(page, 1600);
  return { room, page };
}

// ---------- measurements ----------

const overlap = (a, b, air = 0) => a.x < b.x + b.w + air && b.x < a.x + a.w + air && a.y < b.y + b.h + air && b.y < a.y + a.h + air;
const circleHitsRect = (c, r, air = 0) => {
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  const nx = Math.min(Math.max(cx, r.x), r.x + r.w);
  const ny = Math.min(Math.max(cy, r.y), r.y + r.h);
  return Math.hypot(cx - nx, cy - ny) < c.w / 2 + air;
};

/**
 * Visible rectangles of everything that must stay readable, the action area and its buttons, measured in the
 * page. Returns the raw rects plus a list of problems (empty = fine):
 *   - the action area (dock / column / console / pre-actions) touches a seat, cards, stack, hand strength, pot,
 *     bet, timer or the dealer puck
 *   - the status line touches a seat
 *   - a seat, card, bet amount, pot or the hand strength is cut by the viewport
 *   - two seats overlap; the hand strength lies on a seat or on the own cards
 *   - a button of the action area is not hit at its centre and near its four edges, or is smaller than `minTarget`
 */
export async function measure(page, { minTarget = 44, hudTargets = true } = {}) {
  const m = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return null;
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const all = (sel, root = document) => [...root.querySelectorAll(sel)].map((el) => ({ el, r: vis(el) })).filter((x) => x.r);
    const rects = (sel, kind, extra = () => ({})) => all(sel).map(({ el, r }) => ({ kind, ...r, ...extra(el) }));
    const text = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28);
    const stage = document.querySelector('.kyoto-stage.is-portrait, .hud-room .kyoto-stage') ?? document;
    const items = [
      ...rects('[data-qa="seat"]', 'seat', (el) => ({ name: el.querySelector('.kyoto-player-name')?.textContent ?? '', hero: el.classList.contains('is-hero') })),
      ...all('.kyoto-card', stage).filter(({ el }) => !el.closest('.kyoto-card-slot, [data-qa="board-card"], .kyoto-board')).map(({ el, r }) => ({ kind: el.closest('[data-qa="hero-cards"], .pt-cards--hero') ? 'heroCard' : 'oppCard', ...r })),
      ...rects('[data-qa="board-card"], .kyoto-card-slot', 'board'),
      ...rects('[data-qa="pot"]', 'pot'),
      ...all('.kyoto-bet-amount', stage).map(({ r }) => ({ kind: 'bet', ...r })),
      ...rects('[data-qa="hand-readout"]', 'hand'),
      ...rects('[data-qa="dealer-puck"]', 'dealer'),
      ...all('[data-qa="seat"] .kyoto-player-stack').map(({ r }) => ({ kind: 'stack', ...r })),
      ...all('[data-qa="seat"] .kyoto-player-action-tag.tabular-nums').map(({ r }) => ({ kind: 'timer', ...r })),
    ];
    const banner = all('.kyoto-turn-text').map(({ el, r }) => ({ ...r, text: el.textContent }))[0] ?? null;
    const areaSel = '[data-qa="action-dock"], .m-dock--pre, [data-qa="action-column"], [data-qa="pre-actions"], .kyoto-action-dock, .kyoto-pre';
    const areas = all(areaSel).map(({ el, r }) => ({ ...r, cls: el.className.toString().slice(0, 40) }));
    const hit = (el) => {
      const r = el.getBoundingClientRect();
      const pts = [[0.5, 0.5], [0.12, 0.5], [0.88, 0.5], [0.5, 0.15], [0.5, 0.85]];
      return pts.map(([fx, fy]) => {
        const t = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        return !!t && (t === el || el.contains(t));
      });
    };
    const buttons = [];
    for (const { el } of all(areaSel)) {
      for (const { el: b, r } of all('button, [role="slider"]', el)) {
        if (b.disabled) continue;
        buttons.push({ ...r, label: text(b), hits: hit(b), where: 'action' });
      }
    }
    for (const { el: b, r } of all('.m-hud button, .kyoto-hud-tl button, .kyoto-hud-tr button, .m-sticker-btn, .kyoto-hud-toggle, .kyoto-hud-invite')) {
      // 44px targets may be carried by an enlarged ::after hit area: measure what a tap actually reaches.
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const reach = (dx, dy) => {
        const t = document.elementFromPoint(cx + dx, cy + dy);
        return !!t && (t === b || b.contains(t));
      };
      let w = 0;
      let h = 0;
      // Half-pixel probes: a target that is exactly 44px wide answers at +-21.5px from its centre.
      for (let d = 1; d <= 30; d++) {
        if (reach(d - 0.5, 0) && reach(-(d - 0.5), 0)) w = 2 * d;
        else break;
      }
      for (let d = 1; d <= 30; d++) {
        if (reach(0, d - 0.5) && reach(0, -(d - 0.5))) h = 2 * d;
        else break;
      }
      buttons.push({ ...r, label: text(b), hits: hit(b), where: 'hud', reachW: Math.max(w, 0), reachH: Math.max(h, 0) });
    }
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      layout: document.querySelector('[data-layout]')?.getAttribute('data-layout') ?? null,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      items,
      banner,
      areas,
      buttons,
    };
  });
  const problems = [];
  const fmt = (r) => `${r.kind ?? r.cls ?? ''}${r.name ? `(${r.name})` : ''}@${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}x${Math.round(r.h)}`;
  const hitsItem = (area, it, air = 0) => (it.kind === 'seat' ? circleHitsRect(it, area, air) : overlap(area, it, air));
  for (const a of m.areas) for (const it of m.items) if (hitsItem(a, it)) problems.push(`action area covers ${fmt(it)} (area ${fmt(a)})`);
  // The mouse desktop keeps its reference composition (the line stands right above the top stool, not on it).
  const bannerAir = m.layout === 'desktop' ? -2 : 1;
  if (m.banner) for (const s of m.items.filter((i) => i.kind === 'seat')) if (circleHitsRect(s, m.banner, bannerAir)) problems.push(`status line touches ${fmt(s)}`);
  for (const it of m.items) {
    if (it.kind === 'dealer') continue;
    const cut = it.x < -0.5 || it.y < -0.5 || it.x + it.w > m.vw + 0.5 || it.y + it.h > m.vh + 0.5;
    if (cut) problems.push(`${fmt(it)} is cut by the viewport ${m.vw}x${m.vh}`);
  }
  const seats = m.items.filter((i) => i.kind === 'seat');
  for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) {
    const a = seats[i];
    const b = seats[j];
    const d = Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2);
    if (d < (a.w + b.w) / 2 - 2) problems.push(`seats overlap: ${fmt(a)} / ${fmt(b)}`);
  }
  for (const hand of m.items.filter((i) => i.kind === 'hand')) {
    for (const it of m.items.filter((i) => i.kind === 'seat' || i.kind === 'heroCard')) if (hitsItem(hand, it)) problems.push(`hand strength lies on ${fmt(it)}`);
  }
  // Cards of different players never lie on each other; a bet amount is never under a card.
  const heroCards = m.items.filter((i) => i.kind === 'heroCard');
  const oppCards = m.items.filter((i) => i.kind === 'oppCard');
  for (const hc of heroCards) for (const oc of oppCards) if (overlap(hc, oc, -3)) problems.push(`own card ${fmt(hc)} lies on an opponent's card ${fmt(oc)}`);
  for (const c of [...heroCards, ...oppCards]) {
    for (const b of m.items.filter((i) => i.kind === 'bet' || i.kind === 'pot')) if (overlap(c, b, -2)) problems.push(`card ${fmt(c)} touches ${fmt(b)}`);
    for (const b of m.items.filter((i) => i.kind === 'board')) if (overlap(c, b, -3)) problems.push(`card ${fmt(c)} lies on the board ${fmt(b)}`);
  }
  for (const b of m.buttons) {
    if (b.hits.some((h) => !h)) problems.push(`button "${b.label}" (${b.where}) is not hit at ${b.hits.map((h) => (h ? 1 : 0)).join('')} @${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}`);
    const w = b.where === 'hud' ? Math.max(b.w, b.reachW ?? 0) : b.w;
    const h = b.where === 'hud' ? Math.max(b.h, b.reachH ?? 0) : b.h;
    if ((b.where === 'action' || hudTargets) && (w < minTarget - 0.5 || h < minTarget - 0.5)) problems.push(`target "${b.label}" (${b.where}) is ${Math.round(w)}x${Math.round(h)} (< ${minTarget})`);
  }
  if (m.scrollW > m.vw + 1 || m.scrollH > m.vh + 1) problems.push(`page scrolls: ${m.scrollW}x${m.scrollH} in ${m.vw}x${m.vh}`);
  return { ...m, problems };
}
