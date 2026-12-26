/**
 * Friends, invitations and the party of the signed-in account, as this page knows them (worker/socialHub.ts is the
 * source). One live connection for the whole page: it stays open between lobby and table, tells friends that you are
 * around and brings every change. Without React, so the rules are testable; `useSocial` is the way in for components.
 */
import { site } from '#platform/server';
import { asksForLife, introduction } from '#platform/socket';
import { useSyncExternalStore } from 'react';
import ReconnectingWebSocket from 'partysocket/ws';
import { checkAccount } from '../account/accountStore';
import { askForLife } from '../room/lifeSign';
import { askServer, type Question, type ServerAnswer } from '../utils/ownServer';
import { NOBODY, SOCIAL_CLOSED, type PlayerRef, type SocialHello, type SocialNote, type SocialPush, type SocialState } from '../../shared/social/types';

export interface Social extends SocialState {
  /** Nothing is known before the first answer. */
  ready: boolean;
}

/** What went wrong, as a word of the server. `UNREACHABLE`: no answer at all. */
export type SocialProblem = string;

interface LiveLine {
  say(hello: SocialHello): void;
  close(): void;
}

interface Deps {
  ask(path: string, question?: Question): Promise<ServerAnswer>;
  /** `onOpen` runs again after every reconnection. */
  connect(onMessage: (push: SocialPush) => void, onOpen: () => void): LiveLine;
}

const ALONE: Social = { ...NOBODY, ready: false };

export function createSocial({ ask, connect }: Deps) {
  let social = ALONE;
  let line: LiveLine | null = null;
  let place: SocialHello['place'] = 'lobby';
  /** Code of the table the player sits at. */
  let table: string | null = null;
  const listeners = new Set<() => void>();
  const noteListeners = new Set<(note: SocialNote) => void>();

  const set = (next: Social) => {
    social = next;
    listeners.forEach((l) => l());
  };
  const take = (state: SocialState) => set({ ...state, ready: true });
  const hello = () => line?.say({ type: 'place', place, ...(place === 'table' && table ? { table } : {}) });

  /** `more` gets the whole answer, for what it holds beside the state. */
  async function act(what: string, body: object = {}, more?: (answer: unknown) => void): Promise<SocialProblem | null> {
    const asking = line;
    const answer = await ask(`/api/social/${what}`, { method: 'POST', body });
    // Signed out in the meantime: the answer belongs to somebody else's page.
    if (asking && line !== asking) return null;
    if (answer.kind === 'ok') {
      take((answer.body as { state: SocialState }).state);
      more?.(answer.body);
      return null;
    }
    if (answer.kind === 'limited') return 'RATE_LIMITED';
    return answer.kind === 'refused' ? answer.code ?? 'REFUSED' : 'UNREACHABLE';
  }

  return {
    get: () => social,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    /** Something that just happened and is worth a line. */
    onNote(fn: (note: SocialNote) => void) {
      noteListeners.add(fn);
      return () => void noteListeners.delete(fn);
    },
    start() {
      line ??= connect((push) => {
        if (push.type === 'state') take(push.state);
        else noteListeners.forEach((l) => l(push.note));
      }, hello);
    },
    stop() {
      line?.close();
      line = null;
      set(ALONE);
    },
    /** Friends see whether you are free or sit at a table. */
    at(next: SocialHello['place']) {
      place = next;
      hello();
    },
    /** Friends may look on where somebody sits. Null: they got up or left. */
    sits(at: string | null) {
      if (at === table) return;
      table = at;
      hello();
    },
    askFriend: (ref: PlayerRef) => act('friends/request', { ref }),
    answerFriend: (id: string, yes: boolean) => act('friends/answer', { id, yes }),
    /** Ends a friendship or takes a request back. */
    removeFriend: (id: string) => act('friends/remove', { id }),
    /** `go` gets the code of the table this friend sits at. */
    watch: (id: string, go: (table: string) => void) => act('friends/watch', { id }, (answer) => go((answer as { table: string }).table)),
    /** `table`: code of a running table the friend comes to. */
    invite: (id: string, how: { table?: string; duel?: boolean } = {}) => act('party/invite', { id, ...how }),
    answerInvite: (id: string, yes: boolean) => act('party/answer', { id, yes }),
    leaveParty: () => act('party/leave'),
    dropMember: (id: string) => act('party/drop', { id }),
    /** The leader sits at this table now: everybody follows. */
    goTo: (table: string) => act('party/go', { table }),
  };
}

const PING_MS = 30_000;

/** After so many tries without one success in a row the page asks whether it is still signed in. */
const DOUBT_AFTER = 5;

/** A refused connection does not say why. Signed out in another tab, this page becomes a guest as well. */
async function stillSignedIn(): Promise<void> {
  const answer = await askServer('/api/social/state');
  if (answer.kind === 'refused' && answer.status === 401) void checkAccount();
}

/** The browser's own line: comes back after a lost connection, and notices one that died silently. */
function connectLive(onMessage: (push: SocialPush) => void, onOpen: () => void): LiveLine {
  const address = async () => {
    const who = new URLSearchParams(await introduction()).toString();
    return `${site().replace(/^http/, 'ws')}/api/social/live${who && `?${who}`}`;
  };
  const socket = new ReconnectingWebSocket(address, [], {
    minReconnectionDelay: 1000 + Math.random() * 2000,
    maxReconnectionDelay: 30_000,
    reconnectionDelayGrowFactor: 1.8,
  });
  let answered = true;
  let failed = 0;
  const ping = window.setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (!answered) socket.reconnect();
    else socket.send('ping');
    answered = !answered;
  }, PING_MS);
  socket.addEventListener('open', () => {
    answered = true;
    failed = 0;
    onOpen();
  });
  socket.addEventListener('close', (e) => {
    failed += 1;
    if (e.code === SOCIAL_CLOSED.madeRoom) socket.close();
    if (e.code === SOCIAL_CLOSED.gone || e.code === SOCIAL_CLOSED.askAgain || failed % DOUBT_AFTER === 0) void stillSignedIn();
  });
  // Back on the page: a line that was given up or waits for its next try comes back at once.
  const back = () => {
    if (document.visibilityState !== 'visible' || socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) return;
    failed = 0;
    socket.reconnect();
  };
  document.addEventListener('visibilitychange', back);
  const stopAsking = asksForLife ? askForLife(socket) : undefined;
  socket.addEventListener('message', (e) => {
    if (e.data === 'pong') answered = true;
    else onMessage(JSON.parse(String(e.data)) as SocialPush);
  });
  return {
    say: (hello) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(hello));
    },
    close: () => {
      window.clearInterval(ping);
      stopAsking?.();
      document.removeEventListener('visibilitychange', back);
      socket.close();
    },
  };
}

export const social = createSocial({ ask: askServer, connect: connectLive });

export const useSocial = (): Social => useSyncExternalStore(social.subscribe, social.get, social.get);
