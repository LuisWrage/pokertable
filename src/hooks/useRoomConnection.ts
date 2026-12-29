import { asksForLife } from '#platform/socket';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type PartySocket from 'partysocket';
import { getLoadout, useLoadout } from '../cosmetics/loadoutStore';
import { tableLoadout, type ThrowId } from '../../shared/cosmetics/loadout';
import { clearPassword, clearSession, connectQuery, forgetSeat, loadSession, NAME_KEY, savePassword, saveSession } from '../room/roomSession';
import { askForLife } from '../room/lifeSign';
import { CLOSED, openRoomSocket } from '../room/roomSocket';
import { createServerClock } from '../room/serverClock';
import type { ChallengeStep, ClientMessage, CompetitiveSessionSettlement, KeptHand, PublicTableState, ServerMessage } from '../../shared/types/protocol';
import { keepHandKey } from '../replay/ownHands';
import { deviceStore } from '../utils/browserStorage';
import { feel } from '../utils/feel';

type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface EmojiEvent {
  key: string;
  seatIndex: number;
  playerId: string;
  emojiId: string;
  ts: number;
}

/** One tomato throw, played by every client at the table. */
export interface TomatoEvent {
  id: string;
  fromSeatIndex: number;
  targetSeatIndex: number;
  thrownAt: number;
  /** Equipped throw motif of the thrower (absent = tomato). */
  motif?: ThrowId;
}

/** The hero's own earned tomato. `deadline` is in LOCAL epoch ms (server clock drift removed). */
export interface TomatoCharge {
  handId: string;
  deadline: number;
  windowMs: number;
}

export interface ChallengeSteps {
  handId: string;
  steps: ChallengeStep[];
}

/** How long a throw event stays mounted: 420ms flight + 140ms burst + 1200ms stick + 360ms fade, with headroom. */
const TOMATO_EVENT_TTL_MS = 2600;
const EMOJI_EVENT_TTL_MS = 2800;

export interface ServerError {
  key: string;
  code: string;
  message: string;
}

/** What a seat is asked for with, apart from place and name. */
type JoinExtras = Pick<JoinMessage, 'competitive' | 'matchReservationId' | 'anySeat'>;

/** The server did not take the name (somebody at the table has it): ask for another one for this seat. */
interface NameRefusal {
  seatIndex: number;
  message: string;
}

export type ShareHand = (handId: string, own: boolean) => Promise<string | null>;

export interface RoomConnection {
  status: ConnectionStatus;
  state: PublicTableState | null;
  playerId: string | null;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  tomatoEvents: TomatoEvent[];
  tomatoCharge: TomatoCharge | null;
  /** Challenges the hand `handId` brought forward for this player. */
  challengeSteps: ChallengeSteps | null;
  /** The last hand of this player that is worth sharing. */
  handMoment: KeptHand | null;
  /** The finished hands of this player at this table, newest first, as of the last `hand:list`. */
  keptHands: KeptHand[];
  /** Puts a finished hand under a link. `own`: with the own cards. Null: it did not work. */
  shareHand: ShareHand;
  errors: ServerError[];
  dismissError: (key: string) => void;
  /** While the connection is lost most of it is dropped: see `MAY_WAIT`. */
  send: (msg: ClientMessage) => void;
  /** Asks for a seat, again after every reconnect, until the server gives or refuses it. */
  joinSeat: (seatIndex: number, name: string, more?: JoinExtras) => void;
  nameRefusal: NameRefusal | null;
  dismissNameRefusal: () => void;
  /** Competitive: the settlement the server sent last for this player's seat. */
  competitiveSettlement: CompetitiveSessionSettlement | null;
  leaveSeat: () => void;
  disconnect: () => void;
  /** Set when the server withholds the table until the room password is given. */
  passwordPrompt: PasswordPrompt | null;
  /** Store the password for this room and reconnect with it. */
  submitPassword: (password: string) => void;
  /** Why the server closed the connection for good (room full, flooding, too many wrong passwords). */
  fatal: string | null;
  /** Try again after `fatal`. */
  retry: () => void;
}

export type PasswordPrompt = 'required' | 'checking' | 'wrong' | 'locked';
const PASSWORD_PROMPTS: Partial<Record<string, PasswordPrompt>> = {
  PASSWORD_REQUIRED: 'required',
  WRONG_PASSWORD: 'wrong',
  PASSWORD_LOCKED: 'locked',
};

/** Handled silently instead of being shown as a toast. */
const SILENT_ERRORS = new Set(['STALE_ACTION', 'SERVER_BUSY', 'NO_TOMATO', 'SHARE_FAILED']);
/** The stored identity is no longer valid for this room. */
const SESSION_INVALID_ERRORS = new Set(['SESSION_EXPIRED', 'INVALID_SEAT_TOKEN', 'KICKED']);
/** The seat asked for is not coming: do not ask again after a reconnect. */
const JOIN_REFUSED_ERRORS = new Set([
  'NAME_TAKEN', 'INVALID_NAME', 'INVALID_SEAT', 'SEAT_TAKEN', 'TABLE_FULL', 'BUYIN_REJECTED', 'BUYIN_OUT_OF_RANGE', 'RESERVATION_EXPIRED',
  'COMPETITIVE_JOIN_REQUIRED', 'ALREADY_SEATED', 'KICKED',
]);
const NAME_ERRORS = new Set(['NAME_TAKEN', 'INVALID_NAME']);

/**
 * What may be said once a lost connection is back: it means the same then, or the server turns it away when its hand or
 * turn is over. Of each kind only the last counts: whoever taps Call and then Fold wants to fold. Everything else belongs
 * to its moment: a pause, a throw, more time to think.
 */
const MAY_WAIT: ReadonlySet<ClientMessage['type']> = new Set([
  'seat:leave', 'hand:list', 'cosmetics:equip', 'evening:next',
  'game:action', 'game:showCards', 'game:discard', 'table:runTwice',
]);

type JoinMessage = Extract<ClientMessage, { type: 'seat:join' }>;

export function useRoomConnection(roomCode: string, inviteKey?: string): RoomConnection {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [state, setState] = useState<PublicTableState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(() => loadSession(roomCode)?.playerId ?? null);
  const [emojiEvents, setEmojiEvents] = useState<EmojiEvent[]>([]);
  const [tomatoEvents, setTomatoEvents] = useState<TomatoEvent[]>([]);
  const [tomatoCharge, setTomatoCharge] = useState<TomatoCharge | null>(null);
  const [challengeSteps, setChallengeSteps] = useState<ChallengeSteps | null>(null);
  const [handMoment, setHandMoment] = useState<KeptHand | null>(null);
  const [keptHands, setKeptHands] = useState<KeptHand[]>([]);
  const [errors, setErrors] = useState<ServerError[]>([]);
  const [nameRefusal, setNameRefusal] = useState<NameRefusal | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<PasswordPrompt | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [competitiveSettlement, setCompetitiveSettlement] = useState<CompetitiveSessionSettlement | null>(null);
  const socketRef = useRef<PartySocket | null>(null);
  /** The seat request that has no answer yet. */
  const wantedSeat = useRef<JoinMessage | null>(null);
  /** Said while the line was down, by kind. */
  const unsaid = useRef(new Map<ClientMessage['type'], ClientMessage>());
  const counter = useRef(0);
  /** Hand of the last earned throw: the table names it again after every reconnect. */
  const earnedIn = useRef<string | null>(null);
  /** Hands on their way to a link: who waits for the answer. */
  const sharing = useRef(new Map<string, (id: string | null) => void>());

  const send = useCallback((msg: ClientMessage) => {
    const socket = socketRef.current;
    if (!socket) return;
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    else if (MAY_WAIT.has(msg.type)) unsaid.current.set(msg.type, msg);
  }, []);

  const shareHand = useCallback<ShareHand>((handId, own) => new Promise((done) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== socket.OPEN) return done(null);
    sharing.current.set(`${handId}:${own}`, done);
    socket.send(JSON.stringify({ type: 'hand:share', handId, own } satisfies ClientMessage));
  }), []);

  const dismissError = useCallback((key: string) => {
    setErrors((prev) => prev.filter((e) => e.key !== key));
  }, []);
  const dismissNameRefusal = useCallback(() => setNameRefusal(null), []);

  useEffect(() => {
    setStatus('connecting');
    setPasswordPrompt(null);
    setFatal(null);
    setState(null);
    setTomatoCharge(null);
    setTomatoEvents([]);
    setHandMoment(null);
    setKeptHands([]);
    setPlayerId(loadSession(roomCode)?.playerId ?? null);
    wantedSeat.current = null;
    unsaid.current.clear();

    let hasOpened = false;
    /** The table has shown itself on this line: what comes from now on happens now. */
    let caughtUp = false;
    /** Last thing the server said before it closed the connection. */
    let lastError: string | null = null;
    const clock = createServerClock();
    const timers = new Set<number>();
    const later = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
    };

    const socket = openRoomSocket(roomCode, () => connectQuery(roomCode, inviteKey));
    socketRef.current = socket;

    /** Without `key` nobody gets an answer any more. */
    const answerSharing = (id: string | null, key?: string) => {
      for (const [asked, done] of sharing.current) {
        if (key && asked !== key) continue;
        sharing.current.delete(asked);
        done(id);
      }
    };

    const onOpen = () => {
      // Back at the table, what it shows is still from before: nobody plays on it until the server has said how things stand.
      if (!hasOpened) setStatus('open');
      hasOpened = true;
      caughtUp = false;
      lastError = null;
      for (const msg of unsaid.current.values()) socket.send(JSON.stringify(msg));
      unsaid.current.clear();
      const sess = loadSession(roomCode);
      if (wantedSeat.current) {
        socket.send(JSON.stringify(wantedSeat.current));
      } else if (sess && sess.seatIndex !== undefined) {
        // Take the previous seat again: a public table gives an empty chair away between hands.
        const msg: JoinMessage = {
          type: 'seat:join',
          seatIndex: sess.seatIndex,
          name: sess.name ?? deviceStore.getItem(NAME_KEY) ?? 'Gast',
          playerId: sess.playerId,
          seatToken: sess.seatToken,
          loadout: tableLoadout(getLoadout()),
        };
        socket.send(JSON.stringify(msg));
      }
    };
    const onClose = (ev: CloseEvent) => {
      answerSharing(null);
      if (ev.code === CLOSED.madeRoom) return; // stays at the password prompt; the answer connects again
      if (ev.code === CLOSED.refused || ev.code === CLOSED.full) {
        setStatus('closed');
        setState(null);
        setFatal(ev.code === CLOSED.full ? 'An diesem Tisch schauen schon zu viele zu.' : lastError ?? 'Der Tisch hat die Verbindung beendet.');
        return;
      }
      setStatus(hasOpened ? 'reconnecting' : 'connecting');
    };
    const onMessage = (ev: MessageEvent) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      switch (msg.type) {
        case 'session:auth':
          saveSession(roomCode, { ...loadSession(roomCode), playerId: msg.playerId, seatToken: msg.seatToken });
          setPlayerId(msg.playerId);
          break;
        case 'state:sync':
          setPasswordPrompt(null);
          setStatus('open');
          caughtUp = true;
          setState(clock.localize(msg.state, msg.now));
          break;
        case 'competitive:sessionSettled':
          setCompetitiveSettlement(msg.settlement);
          break;
        case 'emoji:broadcast': {
          const key = `${msg.ts}-${msg.playerId}-${counter.current++}`;
          const evt: EmojiEvent = { key, seatIndex: msg.seatIndex, playerId: msg.playerId, emojiId: msg.emojiId, ts: msg.ts };
          setEmojiEvents((prev) => [...prev.slice(-12), evt]);
          later(() => setEmojiEvents((prev) => prev.filter((e) => e.key !== key)), EMOJI_EVENT_TTL_MS);
          break;
        }
        case 'table:tomatoCharge': {
          const c = msg.charge;
          if (c && c.handId !== earnedIn.current) {
            earnedIn.current = c.handId;
            if (caughtUp) feel('note');
          }
          setTomatoCharge(
            c && c.remainingMs > 0 ? { handId: c.handId, deadline: Date.now() + c.remainingMs, windowMs: Math.max(c.remainingMs, 15_000) } : null,
          );
          break;
        }
        case 'challenge:steps':
          setChallengeSteps({ handId: msg.handId, steps: msg.steps });
          break;
        case 'hand:moment':
          setHandMoment(msg.hand);
          break;
        case 'hand:list':
          setKeptHands(msg.hands);
          break;
        case 'hand:shared':
          if (msg.key) keepHandKey(msg.id, msg.key);
          answerSharing(msg.id, `${msg.handId}:${msg.own}`);
          break;
        case 'table:tomatoThrown': {
          const evt: TomatoEvent = {
            id: msg.id,
            fromSeatIndex: msg.fromSeatIndex,
            targetSeatIndex: msg.targetSeatIndex,
            thrownAt: msg.thrownAt,
            ...(msg.motif ? { motif: msg.motif } : {}),
          };
          setTomatoEvents((prev) => (prev.some((e) => e.id === evt.id) ? prev : [...prev.slice(-6), evt]));
          later(() => setTomatoEvents((prev) => prev.filter((e) => e.id !== evt.id)), TOMATO_EVENT_TTL_MS);
          break;
        }
        case 'error': {
          lastError = msg.message;
          if (msg.code === 'SHARE_FAILED') answerSharing(null);
          const prompt = PASSWORD_PROMPTS[msg.code];
          if (prompt) {
            if (prompt === 'wrong') {
              clearPassword(roomCode);
              feel('no');
            }
            setState(null); // what was on the table stays hidden until the password is given
            setPasswordPrompt(prompt);
            break;
          }
          if (SESSION_INVALID_ERRORS.has(msg.code)) {
            // Stored identity is stale (server restart, kick): forget it so the user can sit down fresh.
            clearSession(roomCode);
            setPlayerId(null);
            if (msg.code !== 'KICKED') break;
          }
          // The chair went to an invited guest: a reconnect must not sit down again by itself.
          if (msg.code === 'SEAT_YIELDED') forgetSeat(roomCode);
          if (JOIN_REFUSED_ERRORS.has(msg.code)) {
            const refused = wantedSeat.current;
            wantedSeat.current = null;
            forgetSeat(roomCode);
            if (refused && !refused.competitive && NAME_ERRORS.has(msg.code)) {
              feel('no');
              setNameRefusal({ seatIndex: refused.seatIndex, message: msg.message });
              break;
            }
          }
          if (SILENT_ERRORS.has(msg.code)) break;
          const key = `err-${Date.now()}-${counter.current++}`;
          setErrors((prev) => [...prev.slice(-3), { key, code: msg.code, message: msg.message }]);
          break;
        }
      }
    };

    socket.addEventListener('open', onOpen);
    socket.addEventListener('close', onClose);
    socket.addEventListener('message', onMessage);
    const stopAsking = asksForLife ? askForLife(socket) : undefined;

    return () => {
      stopAsking?.();
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('message', onMessage);
      socket.close();
      answerSharing(null);
      socketRef.current = null;
      for (const id of timers) window.clearTimeout(id);
    };
  }, [roomCode, inviteKey]);

  const joinSeat = useCallback(
    (seatIndex: number, name: string, more: JoinExtras = {}) => {
      deviceStore.setItem(NAME_KEY, name);
      setNameRefusal(null);
      const known = loadSession(roomCode);
      const msg: JoinMessage = {
        type: 'seat:join',
        seatIndex,
        name,
        ...(known ? { playerId: known.playerId, seatToken: known.seatToken } : {}),
        ...more,
        loadout: tableLoadout(getLoadout()),
      };
      wantedSeat.current = msg;
      const socket = socketRef.current;
      if (socket && socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    },
    [roomCode],
  );

  const reconnect = useCallback(() => {
    setFatal(null);
    setStatus('connecting');
    socketRef.current?.reconnect();
  }, []);

  const submitPassword = useCallback(
    (password: string) => {
      savePassword(roomCode, password);
      setPasswordPrompt('checking');
      reconnect();
    },
    [roomCode, reconnect],
  );

  const leaveSeat = useCallback(() => {
    wantedSeat.current = null;
    forgetSeat(roomCode);
    send({ type: 'seat:leave' });
  }, [roomCode, send]);

  /** Leave the room for good (back to the lobby): closes the socket without the auto-reconnect loop. */
  const disconnect = useCallback(() => {
    const s = socketRef.current;
    socketRef.current = null;
    s?.close();
    setStatus('closed');
  }, []);

  const mySeat = useMemo(() => state?.seats.find((s) => s !== null && s.playerId === playerId) ?? null, [state, playerId]);
  const mySeatIndex = mySeat && playerId ? mySeat.seatIndex : null;
  const myName = mySeat?.name;

  // Seated: this is the chair to come back to after a lost connection.
  useEffect(() => {
    if (mySeatIndex === null) return;
    // Asked for, not merely taken again after a lost connection.
    if (wantedSeat.current) feel('done');
    wantedSeat.current = null;
    const s = loadSession(roomCode);
    if (s) saveSession(roomCode, { ...s, name: myName, seatIndex: mySeatIndex });
  }, [roomCode, mySeatIndex, myName]);

  // Equip while seated: a changed loadout (Atelier in another tab, or here) reaches the table at once.
  const loadout = useLoadout();
  const seatedRef = useRef(false);
  useEffect(() => {
    const seated = mySeatIndex !== null;
    const justSeated = seated && !seatedRef.current;
    seatedRef.current = seated;
    if (!seated || justSeated) return; // the join itself already carried the loadout
    send({ type: 'cosmetics:equip', loadout: tableLoadout(loadout) });
  }, [loadout, mySeatIndex, send]);

  return {
    status, state, playerId, mySeatIndex, emojiEvents, tomatoEvents, tomatoCharge, challengeSteps, handMoment, keptHands, shareHand, errors, dismissError, send, joinSeat, nameRefusal,
    dismissNameRefusal, leaveSeat, disconnect, passwordPrompt, submitPassword, fatal, retry: reconnect, competitiveSettlement,
  };
}
