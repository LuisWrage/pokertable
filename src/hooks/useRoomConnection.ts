import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PartySocket from 'partysocket';
import type { ClientMessage, PublicTableState, ServerMessage } from '../types/protocol';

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
}

export const PARTY_NAME = 'main';
export const SESSION_KEY = (room: string) => `pokerclub:session:${room}`;
export const CREATE_KEY = (room: string) => `pokerclub:create:${room}`;
export const NAME_KEY = 'pokerclub:name';

export function partyHost(): string {
  const env = (import.meta.env as Record<string, string | undefined>).VITE_PARTYKIT_HOST;
  return env && env.length > 0 ? env : `${window.location.hostname}:1999`;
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
  errors: ServerError[];
  dismissError: (key: string) => void;
  send: (msg: ClientMessage) => void;
  joinSeat: (seatIndex: number, name: string, password?: string) => void;
  leaveSeat: () => void;
  /** True when the room requires a password to take a seat (from GET room info or a PASSWORD_REQUIRED error). */
  hasPassword: boolean;
}

/** Server error codes that are handled silently instead of being shown as a toast. */
const SILENT_ERRORS = new Set(['STALE_ACTION']);
/** Server error codes meaning the stored identity is no longer valid for this room. */
const SESSION_INVALID_ERRORS = new Set(['SESSION_EXPIRED', 'INVALID_SEAT_TOKEN', 'KICKED']);

function clearSession(room: string): void {
  try {
    window.localStorage.removeItem(SESSION_KEY(room));
  } catch {
    /* storage unavailable */
  }
}

export function useRoomConnection(roomCode: string): RoomConnection {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [state, setState] = useState<PublicTableState | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(() => loadSession(roomCode)?.playerId ?? null);
  const [emojiEvents, setEmojiEvents] = useState<EmojiEvent[]>([]);
  const [errors, setErrors] = useState<ServerError[]>([]);
  const [hasPassword, setHasPassword] = useState(false);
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
    setState(null);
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

    // Room info (password flag is never part of the broadcast state).
    let cancelled = false;
    const proto = window.location.protocol === 'https:' ? 'https' : 'http';
    fetch(`${proto}://${partyHost()}/parties/${PARTY_NAME}/${encodeURIComponent(roomCode)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((info: { hasPassword?: boolean } | null) => {
        if (!cancelled && info && typeof info.hasPassword === 'boolean') setHasPassword(info.hasPassword);
      })
      .catch(() => {
        /* room info is optional; PASSWORD_REQUIRED still flips the flag */
      });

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
        };
        socket.send(JSON.stringify(msg));
      }
    };
    const onClose = () => setStatus(hasOpenedRef.current ? 'reconnecting' : 'connecting');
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
          setState(msg.state);
          break;
        case 'emoji:broadcast': {
          const key = `${msg.ts}-${msg.playerId}-${counter.current++}`;
          const evt: EmojiEvent = { key, seatIndex: msg.seatIndex, playerId: msg.playerId, emojiId: msg.emojiId, ts: msg.ts };
          setEmojiEvents((prev) => [...prev.slice(-12), evt]);
          window.setTimeout(() => setEmojiEvents((prev) => prev.filter((e) => e.key !== key)), 2800);
          break;
        }
        case 'error': {
          if (msg.code === 'PASSWORD_REQUIRED' || msg.code === 'WRONG_PASSWORD') setHasPassword(true);
          if (SESSION_INVALID_ERRORS.has(msg.code)) {
            // Stored identity is stale (server restart, kick): forget it so the user can sit down fresh.
            clearSession(roomCode);
            setPlayerId(null);
            if (msg.code !== 'KICKED') break;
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
      cancelled = true;
      socket.removeEventListener('open', onOpen);
      socket.removeEventListener('close', onClose);
      socket.removeEventListener('message', onMessage);
      socket.close();
      socketRef.current = null;
    };
  }, [roomCode]);

  const joinSeat = useCallback(
    (seatIndex: number, name: string, password?: string) => {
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

  const leaveSeat = useCallback(() => {
    const prev = loadSession(roomCode);
    if (prev) saveSession(roomCode, { playerId: prev.playerId, seatToken: prev.seatToken, name: prev.name });
    send({ type: 'seat:leave' });
  }, [roomCode, send]);

  const mySeatIndex = useMemo(() => {
    if (!state || !playerId) return null;
    const seat = state.seats.find((s) => s !== null && s.playerId === playerId);
    return seat ? seat.seatIndex : null;
  }, [state, playerId]);

  return { status, state, playerId, mySeatIndex, emojiEvents, errors, dismissError, send, joinSeat, leaveSeat, hasPassword };
}
