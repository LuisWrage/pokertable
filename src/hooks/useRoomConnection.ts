import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PartySocket from 'partysocket';
import { getLoadout, useLoadout } from '../cosmetics/loadoutStore';
import { tableLoadout, type ThrowId } from '../cosmetics/loadout';
import type { ClientMessage, CompetitiveJoinInfo, CompetitiveSessionSettlement, PublicTableState, ServerMessage } from '../types/protocol';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface StoredSession {
  playerId: string;
  seatToken: string;
  name?: string;
  seatIndex?: number;
}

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

/** How long a throw event stays mounted: 420ms flight + 140ms burst + 1200ms stick + 360ms fade, with headroom. */
const TOMATO_EVENT_TTL_MS = 2600;

export interface ServerError {
  key: string;
  code: string;
  message: string;
}

/** Room creation parameters passed to the server as query params on the creator's FIRST connect. */
export interface CreateParams {
  sb: number;
  bb: number;
  stack: number;
  timer: number;
  seats: number;
  pw?: string;
  visibility?: 'private' | 'public';
  /** Public table: key of the invite link (see `splitInviteCode`). */
  inviteKey?: string;
}

export const PARTY_NAME = 'main';
export const SESSION_KEY = (room: string) => `pokerclub:session:${room}`;
export const CREATE_KEY = (room: string) => `pokerclub:create:${room}`;
export const NAME_KEY = 'pokerclub:name';

export function partyHost(): string {
  const env = (import.meta.env as Record<string, string | undefined>).VITE_PARTYKIT_HOST;
  if (env && env.length > 0) return env;
  // Dev (Vite on :5173) talks to the local PartyKit dev server on :1999.
  // A production build is served by PartyKit itself, so the socket uses the same origin.
  return import.meta.env.DEV ? `${window.location.hostname}:1999` : window.location.host;
}

function readJson<T>(storage: Storage, key: string): T | null {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function loadSession(room: string): StoredSession | null {
  return readJson<StoredSession>(window.localStorage, SESSION_KEY(room));
}

function saveSession(room: string, s: StoredSession): void {
  try {
    window.localStorage.setItem(SESSION_KEY(room), JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

export function saveCreateParams(room: string, p: CreateParams): void {
  try {
    window.sessionStorage.setItem(CREATE_KEY(room), JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

export interface RoomConnection {
  status: ConnectionStatus;
  state: PublicTableState | null;
  playerId: string | null;
  mySeatIndex: number | null;
  emojiEvents: EmojiEvent[];
  tomatoEvents: TomatoEvent[];
  tomatoCharge: TomatoCharge | null;
  errors: ServerError[];
  dismissError: (key: string) => void;
  send: (msg: ClientMessage) => void;
  joinSeat: (seatIndex: number, name: string, password?: string, competitive?: CompetitiveJoinInfo, matchReservationId?: string) => void;
  /** Competitive: the settlement of this player's session (set once, when the server settled the seat). */
  competitiveSettlement: CompetitiveSessionSettlement | null;
  leaveSeat: () => void;
  disconnect: () => void;
  /** Set when the server withholds the table until the room password is given. */
  passwordPrompt: PasswordPrompt | null;
  /** Store the password for this room and reconnect with it. */
  submitPassword: (password: string) => void;
  /** Set when the server closed the connection for good (room full, flooding, too many wrong passwords). */
  fatal: string | null;
}

export type PasswordPrompt = 'required' | 'wrong' | 'locked';
const PASSWORD_PROMPTS: Partial<Record<string, PasswordPrompt>> = {
  PASSWORD_REQUIRED: 'required',
  WRONG_PASSWORD: 'wrong',
  PASSWORD_LOCKED: 'locked',
};

export const PW_KEY = (room: string) => `pokerclub:pw:${room}`;

/** Server error codes that are handled silently instead of being shown as a toast. */
const SILENT_ERRORS = new Set(['STALE_ACTION', 'SERVER_BUSY', 'NO_TOMATO']);
/** Server error codes meaning the stored identity is no longer valid for this room. */
const SESSION_INVALID_ERRORS = new Set(['SESSION_EXPIRED', 'INVALID_SEAT_TOKEN', 'KICKED']);

function clearSession(room: string): void {
  try {
    window.localStorage.removeItem(SESSION_KEY(room));
  } catch {
    /* storage unavailable */
  }
}

export function useRoomConnection(roomCode: string, inviteKey?: string): RoomConnection {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [state, setState] = useState<PublicTableState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(() => loadSession(roomCode)?.playerId ?? null);
  const [emojiEvents, setEmojiEvents] = useState<EmojiEvent[]>([]);
  const [tomatoEvents, setTomatoEvents] = useState<TomatoEvent[]>([]);
  const [tomatoCharge, setTomatoCharge] = useState<TomatoCharge | null>(null);
  const [errors, setErrors] = useState<ServerError[]>([]);
  const [passwordPrompt, setPasswordPrompt] = useState<PasswordPrompt | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [competitiveSettlement, setCompetitiveSettlement] = useState<CompetitiveSessionSettlement | null>(null);
  const socketRef = useRef<PartySocket | null>(null);
  const counter = useRef(0);
  const hasOpenedRef = useRef(false);

  const send = useCallback((msg: ClientMessage) => {
    const s = socketRef.current;
    if (s) s.send(JSON.stringify(msg));
  }, []);

  const dismissError = useCallback((key: string) => {
    setErrors((prev) => prev.filter((e) => e.key !== key));
  }, []);

  useEffect(() => {
    hasOpenedRef.current = false;
    setStatus('connecting');
    setPasswordPrompt(null);
    setFatal(null);
    setState(null);
    setTomatoCharge(null);
    setTomatoEvents([]);
    setPlayerId(loadSession(roomCode)?.playerId ?? null);

    const socket = new PartySocket({
      host: partyHost(),
      party: PARTY_NAME,
      room: roomCode,
      disableNameValidation: true,
      query: () => {
        const q: Record<string, string> = {};
        const create = readJson<CreateParams>(window.sessionStorage, CREATE_KEY(roomCode));
        if (create) {
          q.sb = String(create.sb);
          q.bb = String(create.bb);
          q.stack = String(create.stack);
          q.timer = String(create.timer);
          q.seats = String(create.seats);
          if (create.pw) q.pw = create.pw;
          if (create.visibility) q.vis = create.visibility;
          if (create.inviteKey) q.inv = create.inviteKey;
        }
        if (!q.inv && inviteKey) q.inv = inviteKey;
        if (!q.pw) {
          try {
            const pw = window.sessionStorage.getItem(PW_KEY(roomCode));
            if (pw) q.pw = pw;
          } catch {
            /* storage unavailable */
          }
        }
        const sess = loadSession(roomCode);
        if (sess) {
          q.pid = sess.playerId;
          q.token = sess.seatToken;
        }
        return q;
      },
    });
    socketRef.current = socket;


    const onOpen = () => {
      hasOpenedRef.current = true;
      setStatus('open');
      // Reconnect: reclaim the previous seat with playerId + seatToken.
      const sess = loadSession(roomCode);
      if (sess && sess.seatIndex !== undefined) {
        const msg: ClientMessage = {
          type: 'seat:join',
          seatIndex: sess.seatIndex,
          name: sess.name ?? window.localStorage.getItem(NAME_KEY) ?? 'Gast',
          playerId: sess.playerId,
          seatToken: sess.seatToken,
          loadout: tableLoadout(getLoadout()),
        };
        socket.send(JSON.stringify(msg));
      }
    };
    const onClose = (ev: CloseEvent) => {
      // 1008 = policy violation (flooding / too many wrong passwords), 1013 = room full: stop reconnecting.
      if (ev.code === 1008 || ev.code === 1013) {
        socket.close();
        setStatus('closed');
        setFatal(ev.code === 1013 ? 'Der Tisch ist voll.' : 'Die Verbindung wurde vom Tisch beendet.');
        return;
      }
      setStatus(hasOpenedRef.current ? 'reconnecting' : 'connecting');
    };
    const onMessage = (ev: MessageEvent) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      switch (msg.type) {
        case 'session:auth': {
          const prev = loadSession(roomCode);
          saveSession(roomCode, { ...prev, playerId: msg.playerId, seatToken: msg.seatToken });
          setPlayerId(msg.playerId);
          break;
        }
        case 'state:sync':
          setPasswordPrompt(null);
          setState(msg.state);
          break;
        case 'competitive:sessionSettled':
          setCompetitiveSettlement(msg.settlement);
          break;
        case 'emoji:broadcast': {
          const key = `${msg.ts}-${msg.playerId}-${counter.current++}`;
          const evt: EmojiEvent = { key, seatIndex: msg.seatIndex, playerId: msg.playerId, emojiId: msg.emojiId, ts: msg.ts };
          setEmojiEvents((prev) => [...prev.slice(-12), evt]);
          window.setTimeout(() => setEmojiEvents((prev) => prev.filter((e) => e.key !== key)), 2800);
          break;
        }
        case 'table:tomatoCharge': {
          const c = msg.charge;
          setTomatoCharge(
            c && c.remainingMs > 0 ? { handId: c.handId, deadline: Date.now() + c.remainingMs, windowMs: Math.max(c.remainingMs, 15_000) } : null,
          );
          break;
        }
        case 'table:tomatoThrown': {
          const evt: TomatoEvent = {
            id: msg.id,
            fromSeatIndex: msg.fromSeatIndex,
            targetSeatIndex: msg.targetSeatIndex,
            thrownAt: msg.thrownAt,
            ...(msg.motif ? { motif: msg.motif } : {}),
          };
          setTomatoEvents((prev) => (prev.some((e) => e.id === evt.id) ? prev : [...prev.slice(-6), evt]));
          window.setTimeout(() => setTomatoEvents((prev) => prev.filter((e) => e.id !== evt.id)), TOMATO_EVENT_TTL_MS);
          break;
        }
        case 'error': {
          const prompt = PASSWORD_PROMPTS[msg.code];
          if (prompt) {
            if (prompt === 'wrong') {
              try {
                window.sessionStorage.removeItem(PW_KEY(roomCode));
              } catch {
                /* storage unavailable */
              }
            }
            setPasswordPrompt(prompt);
            break;
          }
          if (SESSION_INVALID_ERRORS.has(msg.code)) {
            // Stored identity is stale (server restart, kick): forget it so the user can sit down fresh.
            clearSession(roomCode);
            setPlayerId(null);
            if (msg.code !== 'KICKED') break;
          }
          if (msg.code === 'SEAT_YIELDED') {
            // The chair went to an invited guest: a reconnect must not sit down again by itself.
            const prev = loadSession(roomCode);
            if (prev) saveSession(roomCode, { playerId: prev.playerId, seatToken: prev.seatToken, name: prev.name });
          }
          if (SILENT_ERRORS.has(msg.code)) break;
          const key = `err-${Date.now()}-${counter.current++}`;
          setErrors((prev) => [...prev.slice(-3), { key, code: msg.code, message: msg.message }]);
          window.setTimeout(() => setErrors((prev) => prev.filter((e) => e.key !== key)), 5000);
          break;
        }
      }
    };

    socket.addEventListener('open', onOpen);
    socket.addEventListener('close', onClose);
    socket.addEventListener('message', onMessage);

    return () => {
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('message', onMessage);
      socket.close();
      socketRef.current = null;
    };
  }, [roomCode, inviteKey]);

  const joinSeat = useCallback(
    (seatIndex: number, name: string, password?: string, competitive?: CompetitiveJoinInfo, matchReservationId?: string) => {
      const prev = loadSession(roomCode);
      try {
        window.localStorage.setItem(NAME_KEY, name);
      } catch {
        /* ignore */
      }
      if (prev) saveSession(roomCode, { ...prev, name, seatIndex });
      const msg: ClientMessage = {
        type: 'seat:join',
        seatIndex,
        name,
        ...(prev ? { playerId: prev.playerId, seatToken: prev.seatToken } : {}),
        ...(password ? { password } : {}),
        ...(competitive ? { competitive } : {}),
        ...(matchReservationId ? { matchReservationId } : {}),
        loadout: tableLoadout(getLoadout()),
      };
      send(msg);
      // First-time visitors have no identity until session:auth arrives; remember the seat then.
      if (!prev) {
        const handler = (ev: MessageEvent) => {
          try {
            const m = JSON.parse(String(ev.data)) as ServerMessage;
            if (m.type === 'session:auth') {
              saveSession(roomCode, { playerId: m.playerId, seatToken: m.seatToken, name, seatIndex });
              socketRef.current?.removeEventListener('message', handler);
            }
          } catch {
            /* ignore */
          }
        };
        socketRef.current?.addEventListener('message', handler);
      }
    },
    [roomCode, send]
  );

  const submitPassword = useCallback(
    (password: string) => {
      try {
        window.sessionStorage.setItem(PW_KEY(roomCode), password);
      } catch {
        /* storage unavailable */
      }
      setPasswordPrompt(null);
      socketRef.current?.reconnect();
    },
    [roomCode]
  );

  const leaveSeat = useCallback(() => {
    const prev = loadSession(roomCode);
    if (prev) saveSession(roomCode, { playerId: prev.playerId, seatToken: prev.seatToken, name: prev.name });
    send({ type: 'seat:leave' });
  }, [roomCode, send]);

  /** Leave the room for good (back to the lobby): closes the socket without the auto-reconnect loop. */
  const disconnect = useCallback(() => {
    const s = socketRef.current;
    socketRef.current = null;
    s?.close();
    setStatus('closed');
  }, []);

  const mySeatIndex = useMemo(() => {
    if (!state || !playerId) return null;
    const seat = state.seats.find((s) => s !== null && s.playerId === playerId);
    return seat ? seat.seatIndex : null;
  }, [state, playerId]);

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
    status, state, playerId, mySeatIndex, emojiEvents, tomatoEvents, tomatoCharge, errors, dismissError, send, joinSeat, leaveSeat,
    disconnect, passwordPrompt, submitPassword, fatal, competitiveSettlement,
  };
}
