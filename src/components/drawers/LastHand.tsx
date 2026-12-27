import { useId } from 'react';
import { cardBackSrc } from '../../../shared/config/assets';
import type { CardCode, HandLogEntry, LastHandRevealedHand } from '../../../shared/types/protocol';
import { actionCountLabel, fmtInt } from '../../../shared/utils/format';
import { germanHandLabel } from '../../../shared/utils/handNames';
import CardFace from '../common/CardFace';
import { germanCardName } from '../hud/handReadoutText';

interface ShownHand {
  playerId: string;
  name: string;
  cards: Array<CardCode | null>;
  /** Chips taken from the pot, for a winner. */
  won?: number;
  rank?: string;
}

/**
 * Winners first (also a fold-winner who showed nothing, as two backs), then every other legally shown hand in seat
 * order. Falls back to the winner-only map when the server sends no revealedHands.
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
      won: w.amount,
      rank: r?.handRankLabel ?? w.handName,
    };
  });
  const winnerIds = new Set(log.winners.map((w) => w.playerId));
  const others: ShownHand[] = revealed
    .filter((r) => !winnerIds.has(r.playerId))
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((r) => ({ playerId: r.playerId, name: r.playerName, cards: r.cards, rank: r.handRankLabel }));
  return [...winners, ...others];
}

/** Beside the cards: the showdown hand name, or "Nicht gezeigt" for a winner who tabled nothing. */
function handCaption(h: ShownHand): string | null {
  if (h.cards.every((c) => !c)) return 'Nicht gezeigt';
  // Same German names as the hand readout at the table (the server sends the engine's English labels).
  return h.rank ? germanHandLabel(h.rank) : null;
}

/** The hand that ended last: the board, who held what, and the pot. */
export default function LastHand({ log, competitive }: { log: HandLogEntry | null | undefined; competitive: boolean }) {
  const titleId = useId();
  if (!log) {
    return (
      <section className="hud-section" tabIndex={0} aria-labelledby={titleId}>
        <h3 id={titleId}>Letzte Hand</h3>
        <p className="kd-hint">Nach der ersten Hand siehst du hier Tisch, Karten und Pot.</p>
      </section>
    );
  }
  const back = cardBackSrc(competitive);
  const showdown = log.winners.some((w) => w.handName);
  return (
    <section className="hud-section" data-qa="ledger-last-hand" tabIndex={0} aria-labelledby={titleId}>
      <h3 id={titleId}>Letzte Hand</h3>
      {[...(log.twice ? [log.twice.board] : []), log.board].map((board, i) => board.length > 0 && (
        <div className="kyoto-ledger-board" key={i}>
          {log.twice && <span className="kd-hint">{i ? 'Zweites Mal' : 'Erstes Mal'}</span>}
          <div className="kd-board">
            {board.map((c) => (
              <CardFace key={c} code={c} alt={germanCardName(c)} />
            ))}
          </div>
        </div>
      ))}
      <ul className="kyoto-ledger-hands" data-qa="ledger-shown-hands">
        {shownHands(log).map((h) => {
          const caption = handCaption(h);
          return (
            <li key={h.playerId} className="ui-row" data-qa={h.won === undefined ? 'ledger-shown-cards' : 'ledger-winner-cards'}>
              <span className="kyoto-ledger-hole">
                {[0, 1].map((i) => {
                  const c = h.cards[i] ?? null;
                  return c ? <CardFace key={i} code={c} alt={germanCardName(c)} /> : <img key={i} src={back} alt="Verdeckt" draggable={false} />;
                })}
              </span>
              <span className="ui-row-text">
                <span className="ui-row-name">{h.won === undefined ? h.name : `${h.name} gewinnt`}</span>
                {caption && <span className="ui-row-note">{caption}</span>}
              </span>
              {/* The pot a winner takes is not the net result: the own stake is part of it. Net stands in the settlement. */}
              {h.won !== undefined && (
                <span className="kd-pot" data-qa="ledger-pot-won">
                  Pot <b className="num">{fmtInt(h.won)}</b>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="kd-hint">
        {showdown ? 'Showdown' : 'Ohne Showdown'} · {actionCountLabel(log.actions.length)}
      </p>
    </section>
  );
}
