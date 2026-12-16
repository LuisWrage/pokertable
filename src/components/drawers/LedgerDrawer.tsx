import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type {
  CardCode,
  ClientMessage,
  HandLogEntry,
  LastHandRevealedHand,
  PublicSeatState,
  PublicTableState,
} from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import Drawer from '../common/Drawer';
import { fmtChips } from '../common/format';
import { cardSrc, isHandLive } from '../common/game';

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
}

/** "Anna gewinnt 1.268 mit Two Pair" — chip numbers with German thousands dots, like the "+1.268" lines. */
function headline(log: HandLogEntry): string {
  if (log.winners.length === 0) return 'Hand beendet';
  const showdown = log.winners.some((w) => w.handName);
  return (
    log.winners.map((w) => `${w.name} gewinnt ${fmtChips(w.amount)}${w.handName ? ` mit ${w.handName}` : ''}`).join(', ') +
    (showdown ? '' : ' (ohne Showdown)')
  );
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
  return h.rank ?? null;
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

export default function LedgerDrawer({ open, onClose, state, me, send, onLeave, onExitToLobby, sheet = false, extras, note }: Props) {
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
  const footer = (
    <div className="kyoto-exit">
      <AnimatePresence mode="wait" initial={false}>
        {confirmExit ? (
          <motion.div
            key="confirm"
            className="kyoto-exit-confirm"
            initial={{ opacity: 0, y: reduce ? 0 : 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={fade}
          >
            <p className="kyoto-exit-question">Mitten in der Hand verlassen?</p>
            <div className="kyoto-exit-row">
              <button type="button" className="kyoto-exit-btn is-cancel" onClick={() => setConfirmExit(false)}>
                Abbrechen
              </button>
              <button type="button" className="kyoto-exit-btn is-danger" data-qa="exit-confirm" onClick={onExitToLobby}>
                <span className="kyoto-ui-icon kyoto-ui-icon--exit" aria-hidden="true" />
                Zur Lobby
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.button
            key="exit"
            type="button"
            className="kyoto-exit-btn is-main"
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

  return (
    <Drawer open={open} title={sheet ? 'Menü' : 'Session-Ledger'} onClose={onClose} footer={footer} sheet={sheet}>
      {extras}
      <section className="hud-section">
        <table className="hud-ledger">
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
            {state.ledger.length === 0 && (
              <tr>
                <td colSpan={5} className="hud-empty">Noch keine Spieler.</td>
              </tr>
            )}
            {state.ledger.map((l) => (
              <tr key={l.playerId} className={me?.playerId === l.playerId ? 'is-me' : ''}>
                <td>
                  {l.name}
                  {l.isBot && <span className="kyoto-bot-tag">Bot</span>}
                </td>
                <td className="tabular-nums">{fmtChips(l.totalBuyIn)}</td>
                <td className="tabular-nums">{l.rebuyCount}</td>
                <td className="tabular-nums">{fmtChips(l.currentStack)}</td>
                <td className={`tabular-nums ${l.netProfit > 0 ? 'is-pos' : l.netProfit < 0 ? 'is-neg' : ''}`}>
                  {l.netProfit > 0 ? '+' : ''}
                  {fmtChips(l.netProfit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="hud-section">
        <h3>Letzte Hand</h3>
        {log ? (
          <div className="hud-last-hand">
            <p>{headline(log)}</p>
            {(() => {
              const hands = shownHands(log);
              if (hands.length === 0) return null;
              return (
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
              );
            })()}
            {log.board.length > 0 && (
              <div className="kyoto-ledger-board">
                <span className="kyoto-ledger-label is-board">Tisch</span>
                <div className="hud-mini-board">
                  {log.board.map((c) => (
                    <img key={c} src={cardSrc(c)} alt={c} />
                  ))}
                </div>
              </div>
            )}
            <ul className="hud-winners">
              {log.winners.map((w) => (
                <li key={w.playerId}>
                  <strong>{w.name}</strong> <span className="tabular-nums">+{fmtChips(w.amount)}</span>
                  {w.handName && <em> — {w.handName}</em>}
                </li>
              ))}
            </ul>
            <p className="hud-note">{log.actions.length} Aktionen · {log.sawFlop ? 'mit Flop' : 'ohne Flop'}</p>
          </div>
        ) : (
          <p className="hud-note">Noch keine Hand gespielt.</p>
        )}
      </section>

      {me && (
        <section className="hud-section">
          <h3>Mein Platz</h3>
          <div className="hud-btn-row">
            <button
              className="hud-btn hud-btn--plain"
              disabled={pendingMine}
              onClick={() => send({ type: 'game:requestRebuy', amount: state.config.startingStack })}
            >
              {pendingMine ? 'Rebuy angefragt' : `Rebuy ${fmtChips(state.config.startingStack)} anfragen`}
            </button>
            <button className="hud-btn hud-btn--quiet" onClick={() => send({ type: 'seat:sitOut', sittingOut: me.status !== 'sitting_out' })}>
              {me.status === 'sitting_out' ? 'Wieder einsteigen' : 'Aussetzen'}
            </button>
            <button
              className="hud-btn hud-btn--quiet"
              onClick={() => {
                onLeave();
                onClose();
              }}
            >
              Platz verlassen
            </button>
          </div>
        </section>
      )}
      {note}
    </Drawer>
  );
}
