import { isPublicTable } from '../../../shared/utils/tableCodes';
import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type {
  CardCode,
  ClientMessage,
  HandLogEntry,
  LastHandRevealedHand,
  LedgerEntry,
  PublicSeatState,
  PublicTableState,
} from '../../../shared/types/protocol';
import { cardBackSrc } from '../../../shared/config/assets';
import type { RoomConnection } from '../../hooks/useRoomConnection';
import { standingOf } from '../../tournament/standing';
import { awaitsRebuy, requestRebuy } from '../../room/rebuy';
import Drawer from '../common/Drawer';
import PlayedHands from '../replay/PlayedHands';
import { actionCountLabel, fmtInt } from '../../../shared/utils/format';
import CardFace from '../common/CardFace';
import { isHandLive } from '../common/game';
import { germanCardName } from '../hud/handReadoutText';
import { germanHandLabel } from '../../../shared/utils/handNames';
import { DUR, EASE_GLIDE } from '../../config/motion';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  me: PublicSeatState | null;
  send: (msg: ClientMessage) => void;
  onLeave: () => void;
  /** Leave the room and return to the start lobby. */
  onExitToLobby: () => void;
  /** Phone layout: bottom sheet with the table settings on top and a quiet note at the very bottom. */
  sheet?: boolean;
  extras?: ReactNode;
  note?: ReactNode;
  /**
   * Competitive tables: no rebuy / seat section, the footer opens the transparent exit dialog ("Tisch verlassen")
   * and a small test helper sits at the very bottom. Absent at casual tables (unchanged drawer).
   */
  competitive?: { onLeaveTable: () => void };
  /** The own hands at this table, for whoever sits here. */
  hands?: Pick<RoomConnection, 'keptHands' | 'shareHand'>;
}

/** One row per playerId (first wins), so a stale or repeated entry can never render twice. */
function uniqueRows(ledger: LedgerEntry[]): LedgerEntry[] {
  const seen = new Set<string>();
  return ledger.filter((l) => (seen.has(l.playerId) ? false : (seen.add(l.playerId), true)));
}

function signed(n: number): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtInt(Math.abs(n))}`;
}

interface ShownHand {
  playerId: string;
  name: string;
  cards: Array<CardCode | null>;
  isWinner: boolean;
  rank?: string;
}

/**
 * Hands for "Letzte Hand": winners first (also a fold-winner who showed nothing, as two backs), then every other
 * legally shown hand in seat order. Falls back to the winner-only map when the server sends no revealedHands.
 */
function shownHands(log: HandLogEntry): ShownHand[] {
  const revealed: LastHandRevealedHand[] = log.revealedHands ?? [];
  const byId = new Map(revealed.map((r) => [r.playerId, r]));
  const winners: ShownHand[] = log.winners.map((w) => {
    const r = byId.get(w.playerId);
    return {
      playerId: w.playerId,
      name: w.name,
      cards: r?.cards ?? log.revealedHoleCards?.[w.playerId] ?? [null, null],
      isWinner: true,
      rank: r?.handRankLabel ?? w.handName,
    };
  });
  const winnerIds = new Set(log.winners.map((w) => w.playerId));
  const others: ShownHand[] = revealed
    .filter((r) => !winnerIds.has(r.playerId))
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((r) => ({ playerId: r.playerId, name: r.playerName, cards: r.cards, isWinner: false, rank: r.handRankLabel }));
  return [...winners, ...others];
}

/** Under the cards: the showdown hand name, or "Nicht gezeigt" for a winner who tabled nothing. */
function handCaption(h: ShownHand): string | null {
  if (h.cards.every((c) => !c)) return 'Nicht gezeigt';
  // Same German names as the hand readout at the table (the server sends the engine's English labels).
  return h.rank ? germanHandLabel(h.rank) : null;
}

function WinnerCards({ cards, back }: { cards: Array<CardCode | null>; back: string }) {
  return (
    <div className="kyoto-ledger-hole">
      {[0, 1].map((i) => {
        const c = cards[i] ?? null;
        return c ? (
          <CardFace key={i} code={c} className="kyoto-ledger-card is-hole" alt={germanCardName(c)} />
        ) : (
          <img key={i} className="kyoto-ledger-card is-hole is-back" src={back} alt="Verdeckt" draggable={false} />
        );
      })}
    </div>
  );
}

function Standing({ rows, me }: { rows: NonNullable<ReturnType<typeof standingOf>>; me?: string }) {
  return (
    <table className="kd-ledger" data-qa="tournament-standing">
      <thead>
        <tr>
          <th>Spieler</th>
          <th>Stack</th>
          <th>Platz</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.playerId} className={me === row.playerId ? 'is-me' : undefined}>
            <td><span className="kd-ledger-name"><span className="kd-row-label">{row.name}</span></span></td>
            <td className="kd-num">{fmtInt(row.stack)}</td>
            <td className={row.place ? 'kd-num' : 'kd-ledger-open'}>{row.place ?? 'spielt'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function LedgerDrawer({ open, onClose, state, me, send, onLeave, onExitToLobby, sheet = false, extras, note, competitive, hands: own }: Props) {
  const reduce = useReducedMotion();
  const back = cardBackSrc(!!competitive);
  const log = state.lastHandLog;
  const pendingMine = awaitsRebuy(state, me);
  // Hero holds live cards in a running hand: leaving needs one more, inline confirmation (no window.confirm).
  const inLiveHand = !!me && isHandLive(state) && me.hasCards && (me.status === 'active' || me.status === 'allin');
  /** In a tournament whoever gets up is out, also between two hands. */
  const givesUp = !!me && !me.place && !!state.tournament && !state.tournament.over;
  const asksFirst = inLiveHand || givesUp;
  const [confirmExit, setConfirmExit] = useState<'lobby' | 'seat' | null>(null);
  useEffect(() => {
    if (!open || !asksFirst) setConfirmExit(null);
  }, [open, asksFirst]);

  const exit = () => {
    if (asksFirst && !confirmExit) {
      setConfirmExit('lobby');
      return;
    }
    onExitToLobby();
  };

  const leaveSeat = () => {
    onLeave();
    onClose();
  };

  const fade = { duration: reduce ? 0.1 : DUR.window, ease: EASE_GLIDE } as const;
  const competitiveFooter = competitive ? (
    <div className="kd-exit">
      <button
        type="button"
        className="kd-btn is-secondary is-wide"
        data-qa="competitive-exit-open"
        onClick={me ? competitive.onLeaveTable : onExitToLobby}
      >
        <span className="kyoto-ui-icon kyoto-ui-icon--exit" aria-hidden="true" />
        {me ? 'Tisch verlassen' : 'Zur Lobby'}
      </button>
    </div>
  ) : null;
  const footer = competitiveFooter ?? (
    <div className="kd-exit">
      <AnimatePresence mode="wait" initial={false}>
        {confirmExit ? (
          <motion.div
            key="confirm"
            className="kd-exit-confirm"
            initial={{ opacity: 0, y: reduce ? 0 : 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={fade}
          >
            <p className="kd-exit-question">{givesUp ? 'Wenn du jetzt gehst, bist du aus dem Turnier raus.' : 'Die Hand läuft noch. Wenn du jetzt gehst, foldest du.'}</p>
            <div className="kd-grid2">
              <button type="button" className="kd-btn is-secondary" onClick={() => setConfirmExit(null)}>
                Abbrechen
              </button>
              <button type="button" className="kd-btn is-alarm" data-qa="exit-confirm" onClick={confirmExit === 'seat' ? leaveSeat : onExitToLobby}>
                <span className="kyoto-ui-icon kyoto-ui-icon--exit" aria-hidden="true" />
                {confirmExit === 'seat' ? 'Platz verlassen' : 'Zur Lobby'}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="exit"
            type="button"
            className="kd-btn is-secondary is-wide"
            data-qa="exit-lobby"
            onClick={exit}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={fade}
          >
            <span className="kyoto-ui-icon kyoto-ui-icon--exit" aria-hidden="true" />
            Zur Lobby
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );

  const rows = uniqueRows(state.ledger);
  const standing = standingOf(state);
  const hands = log ? shownHands(log) : [];
  const showdown = !!log && log.winners.some((w) => w.handName);
  /** The ledger is settled hand by hand; chips in the pot belong to nobody yet. */
  const between = !isHandLive(state);

  return (
    <Drawer open={open} title={extras ? 'Menü' : standing ? 'Stand' : 'Abrechnung'} onClose={onClose} footer={footer} sheet={sheet}>
      {extras}
      <section className="hud-section">
        {extras && <h3>{standing ? 'Stand' : 'Abrechnung'}</h3>}
        <div className="kd-card kd-card--flush">
          {standing ? <Standing rows={standing} me={me?.playerId} /> : (
          <table className="kd-ledger">
            <thead>
              <tr>
                <th>Spieler</th>
                <th>Buy-In</th>
                <th>Nachkauf</th>
                <th>Stack</th>
                <th>Netto</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="kd-ledger-empty">
                    Noch keine Spieler.
                  </td>
                </tr>
              )}
              {rows.map((l) => (
                <tr key={l.playerId} className={me?.playerId === l.playerId ? 'is-me' : undefined}>
                  <td>
                    <span className="kd-ledger-name">
                      <span className="kd-row-label">{l.name}</span>
                    </span>
                  </td>
                  <td className="kd-num">{fmtInt(l.totalBuyIn)}</td>
                  <td className="kd-num">{l.rebuyCount}</td>
                  <td className="kd-num">{fmtInt(l.currentStack)}</td>
                  <td className={`kd-num ${l.netProfit > 0 ? 'is-pos' : l.netProfit < 0 ? 'is-neg' : 'is-zero'}`}>{signed(l.netProfit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </div>
        {!between && rows.length > 0 && <p className="kd-hint">Stand vor der laufenden Hand.</p>}
      </section>

      <section className="hud-section">
        <h3>Letzte Hand</h3>
        {log ? (
          <div className="kd-card kd-last" data-qa="ledger-last-hand">
            {log.winners.length === 0 ? (
              <div className="kd-last-head">
                <span className="kd-last-title">Hand beendet</span>
              </div>
            ) : (
              log.winners.map((w) => (
                <div key={w.playerId} className="kd-last-head">
                  <span className="kd-last-title">{w.name} gewinnt</span>
                  {/* The pot a winner takes is not the net result: the own stake is part of it. Net is the column above. */}
                  <span className="kd-last-amount" data-qa="ledger-pot-won">
                    <span className="kd-last-unit">Pot</span>
                    <span className="kd-num">{fmtInt(w.amount)}</span>
                  </span>
                </div>
              ))
            )}
            {hands.length > 0 && (
              <div className="kyoto-ledger-hands" data-qa="ledger-shown-hands">
                {hands.map((h) => {
                  const caption = handCaption(h);
                  return (
                    <div
                      key={h.playerId}
                      className={`kyoto-ledger-hand${h.isWinner ? ' is-winner' : ' is-other'}`}
                      data-qa={h.isWinner ? 'ledger-winner-cards' : 'ledger-shown-cards'}
                    >
                      <span className="kyoto-ledger-label" title={h.name}>
                        {h.name}
                      </span>
                      <WinnerCards cards={h.cards} back={back} />
                      {caption && <span className="kyoto-ledger-rank">{caption}</span>}
                    </div>
                  );
                })}
              </div>
            )}
            {[...(log.twice ? [log.twice.board] : []), log.board].map((board, i) => board.length > 0 && (
              <div className="kyoto-ledger-board" key={i}>
                <span className="kyoto-ledger-label is-board">{log.twice ? (i ? 'Zweites Mal' : 'Erstes Mal') : 'Tisch'}</span>
                <div className="kd-board">
                  {board.map((c) => (
                    <CardFace key={c} code={c} alt={germanCardName(c)} />
                  ))}
                </div>
              </div>
            ))}
            <p className="kd-last-meta">
              {showdown ? 'Showdown' : 'Ohne Showdown'} · {actionCountLabel(log.actions.length)}
            </p>
          </div>
        ) : (
          <div className="kd-card kd-empty">Noch keine Hand gespielt.</div>
        )}
      </section>

      {own && <PlayedHands hands={own.keptHands} lastHandId={log?.handId ?? null} send={send} share={own.shareHand} />}

      {me && !competitive && (
        <section className="hud-section">
          <h3>Mein Platz</h3>
          <div className="kd-stack">
            {/* At a public table the table itself offers new chips as soon as the stack is empty (WatchControls). */}
            {!state.config.tournament && !isPublicTable(state) && <button
              type="button"
              // The one light button only when it is what the player needs: with chips in front, a rebuy is optional.
              className={`kd-btn ${me.stack === 0 ? 'is-primary' : 'is-secondary'} is-wide`}
              disabled={pendingMine}
              onClick={() => requestRebuy(state, me, send)}
            >
              {pendingMine ? 'Nachkauf angefragt' : me.isHost ? `${fmtInt(state.config.startingStack)} nachkaufen` : `Nachkauf über ${fmtInt(state.config.startingStack)} anfragen`}
            </button>}
            <div className="kd-grid2 is-compact">
              <button type="button" className="kd-btn is-secondary" onClick={() => send({ type: 'seat:sitOut', sittingOut: me.status !== 'sitting_out' })}>
                {me.status === 'sitting_out' ? 'Wieder einsteigen' : 'Aussetzen'}
              </button>
              <button
                type="button"
                className="kd-btn is-secondary is-exit"
                onClick={() => (asksFirst ? setConfirmExit('seat') : leaveSeat())}
              >
                Platz verlassen
              </button>
            </div>
          </div>
        </section>
      )}
      {note}
    </Drawer>
  );
}
