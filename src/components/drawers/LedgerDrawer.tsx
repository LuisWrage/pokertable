import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type {
  CardCode,
  ClientMessage,
  HandLogEntry,
  LastHandRevealedHand,
  LedgerEntry,
  PublicSeatState,
  PublicTableState,
} from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import Drawer from '../common/Drawer';
import { fmtChips } from '../common/format';
import { cardSrc, isHandLive } from '../common/game';
import { germanHandLabel } from '../hud/handReadoutText';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  me: PublicSeatState | null;
  send: (msg: ClientMessage) => void;
  onLeave: () => void;
  showBB?: boolean;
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
  competitive?: { onLeaveTable: () => void; onSimulateAfk: () => void };
}

/** One row per playerId (first wins), so a stale or repeated entry can never render twice. */
function uniqueRows(ledger: LedgerEntry[]): LedgerEntry[] {
  const seen = new Set<string>();
  return ledger.filter((l) => (seen.has(l.playerId) ? false : (seen.add(l.playerId), true)));
}

function signed(n: number): string {
  return `${n > 0 ? '+' : ''}${fmtChips(n)}`;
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

function WinnerCards({ cards, back }: { cards: Array<CardCode | null>; back: string | null }) {
  return (
    <div className="kyoto-ledger-hole">
      {[0, 1].map((i) => {
        const c = cards[i] ?? null;
        return c ? (
          <img key={i} className="kyoto-ledger-card is-hole" src={cardSrc(c)} alt={c} draggable={false} />
        ) : back ? (
          <img key={i} className="kyoto-ledger-card is-hole is-back" src={back} alt="Verdeckt" draggable={false} />
        ) : (
          <span key={i} className="kyoto-ledger-card is-hole is-back kyoto-ledger-back-css" aria-label="Verdeckt" />
        );
      })}
    </div>
  );
}

export default function LedgerDrawer({ open, onClose, state, me, send, onLeave, onExitToLobby, sheet = false, extras, note, competitive }: Props) {
  const reduce = useReducedMotion();
  const back = useRasterAsset('cardBack');
  const log = state.lastHandLog;
  const pendingMine = me ? state.pendingRebuys.some((r) => r.playerId === me.playerId) : false;
  // Hero holds live cards in a running hand: leaving needs one more, inline confirmation (no window.confirm).
  const inLiveHand = !!me && isHandLive(state) && me.hasCards && (me.status === 'active' || me.status === 'allin');
  const [confirmExit, setConfirmExit] = useState(false);
  useEffect(() => {
    if (!open || !inLiveHand) setConfirmExit(false);
  }, [open, inLiveHand]);

  const exit = () => {
    if (inLiveHand && !confirmExit) {
      setConfirmExit(true);
      return;
    }
    onExitToLobby();
  };

  const fade = { duration: reduce ? 0.1 : 0.2, ease: [0.22, 1, 0.36, 1] } as const;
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
            <p className="kd-exit-question">Mitten in der Hand verlassen?</p>
            <div className="kd-grid2">
              <button type="button" className="kd-btn is-secondary" onClick={() => setConfirmExit(false)}>
                Abbrechen
              </button>
              <button type="button" className="kd-btn is-alarm" data-qa="exit-confirm" onClick={onExitToLobby}>
                <span className="kyoto-ui-icon kyoto-ui-icon--exit" aria-hidden="true" />
                Zur Lobby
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
  const hands = log ? shownHands(log) : [];
  const showdown = !!log && log.winners.some((w) => w.handName);

  return (
    <Drawer open={open} title={sheet ? 'Menü' : 'Session-Ledger'} onClose={onClose} footer={footer} sheet={sheet}>
      {extras}
      <section className="hud-section">
        <div className="kd-card kd-card--flush">
          <table className="kd-ledger">
            <thead>
              <tr>
                <th>Spieler</th>
                <th>Buy-In</th>
                <th>Rebuys</th>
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
                      {l.isBot && (
                        <span className="kd-tag" title={l.isSimulatedOpponent ? 'Simulierter Gegner (Testmodus)' : undefined}>
                          {l.isSimulatedOpponent ? 'Sim' : 'Bot'}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="kd-num">{fmtChips(l.totalBuyIn)}</td>
                  <td className="kd-num">{l.rebuyCount}</td>
                  <td className="kd-num">{fmtChips(l.currentStack)}</td>
                  <td className={`kd-num ${l.netProfit > 0 ? 'is-pos' : l.netProfit < 0 ? 'is-neg' : 'is-zero'}`}>{signed(l.netProfit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
                    <span className="kd-num">{fmtChips(w.amount)}</span>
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
            {log.board.length > 0 && (
              <div className="kyoto-ledger-board">
                <span className="kyoto-ledger-label is-board">Tisch</span>
                <div className="kd-board">
                  {log.board.map((c) => (
                    <img key={c} src={cardSrc(c)} alt={c} />
                  ))}
                </div>
              </div>
            )}
            <p className="kd-last-meta">
              {showdown ? 'Showdown' : 'Ohne Showdown'} · {log.actions.length} Aktionen
            </p>
          </div>
        ) : (
          <div className="kd-card kd-empty">Noch keine Hand gespielt.</div>
        )}
      </section>

      {me && !competitive && (
        <section className="hud-section">
          <h3>Mein Platz</h3>
          <div className="kd-stack">
            <button
              type="button"
              className="kd-btn is-primary is-wide"
              disabled={pendingMine}
              onClick={() => send({ type: 'game:requestRebuy', amount: state.config.startingStack })}
            >
              {pendingMine ? 'Rebuy angefragt' : `Rebuy ${fmtChips(state.config.startingStack)} anfragen`}
            </button>
            <div className="kd-grid2 is-compact">
              <button type="button" className="kd-btn is-secondary" onClick={() => send({ type: 'seat:sitOut', sittingOut: me.status !== 'sitting_out' })}>
                {me.status === 'sitting_out' ? 'Wieder einsteigen' : 'Aussetzen'}
              </button>
              <button
                type="button"
                className="kd-btn is-secondary is-exit"
                onClick={() => {
                  onLeave();
                  onClose();
                }}
              >
                Platz verlassen
              </button>
            </div>
          </div>
        </section>
      )}
      {competitive && me && (
        <section className="hud-section">
          <button type="button" className="kd-btn is-secondary is-wide kc-test-btn" data-qa="simulate-afk" onClick={competitive.onSimulateAfk}>
            Test: Gegner AFK simulieren
          </button>
        </section>
      )}
      {note}
    </Drawer>
  );
}
