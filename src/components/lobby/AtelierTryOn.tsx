import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CARD_BACK_SRC } from '../../config/assets';
import {
  BACKGROUND_SRC,
  BADGE_SRC,
  DECK_BACK_SRC,
  THROW_ART,
  catalogItem,
  type CosmeticLoadout,
} from '../../cosmetics/loadout';
import { betSeed, buildStackPile, pileColumns, tableChips } from '../../utils/chipBreakdown';
import ChipStack from '../table/ChipStack';
import WinMoment from '../table/WinMoment';
import '../../styles/kyoto-cosmetics.css';
import '../../styles/atelierTryOn.css';

const STOOL_SRC = '/assets/raster/stool-topdown.webp';
const STONE_SRC = '/assets/raster/floor-stone.webp';
const TABLE_SRC = '/assets/raster/table-topdown.webp';
const TRY_BET = pileColumns({ 100: 1, 5: 4 }, { columns: 2, perColumn: 6 }, betSeed(2));
const TRY_STACK = buildStackPile(1625, tableChips(5, 10), 2);

export interface TryOnPiece {
  id: string;
  name: string;
  /** Picture of the piece (null: no picture of its own, e.g. a title, or art still to come). */
  thumb: ReactNode;
  /** Empty when the piece can be worn today, else why not ("Ab April", "Grafik folgt", ...). */
  status: string;
}

export interface TryOnSpec {
  /** Stable key (item id or set id): a new key replays the stage. */
  key: string;
  kicker: string;
  title: string;
  /** The look on the stage: the own loadout with the piece(s) put on, locked ones included. */
  look: CosmeticLoadout;
  /** Play the win moment / the throw on open (the piece is one, or the set holds one). */
  playWin: boolean;
  playThrow: boolean;
  price: ReactNode;
  /** One quiet line under the price (what is shown, what follows). */
  note?: string;
  pieces?: TryOnPiece[];
  action: { label: string; enabled: boolean; run: () => void };
}

/**
 * Atelier try-on: a tap on any piece or set opens this panel (side panel on wide screens, bottom sheet on phones).
 * The stage shows the own seat as it stands at the table: floor, the table rail, two hole cards, the chip stack and a
 * bet, the stool with frame, badge, title and name. Win moment and throw play on open and again on a tap on the stage.
 * Looking is allowed for every piece, locked ones too; wearing stays with the action button.
 */
export default function AtelierTryOn({ spec, onClose }: { spec: TryOnSpec | null; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  const [play, setPlay] = useState(1);
  useEffect(() => setPlay((n) => n + 1), [spec?.key]);

  useEffect(() => {
    if (!spec) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const raf = requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
    return () => {
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(raf);
      if (opener && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
    // Focus moves once per opened panel, not on every new spec while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!spec]);

  if (!spec || typeof document === 'undefined') return null;
  // A portal: the lobby sheets may carry transforms, which would pin a fixed panel to them instead of the window.
  return createPortal(
    <>
      <div className="lc-try-scrim" onClick={onClose} aria-hidden />
      <aside className="lc-try" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Anprobe: ${spec.title}`} data-qa="tryon">
        <header className="lc-try-head">
          <div>
            <p className="lc-try-kicker">{spec.kicker}</p>
            <h3 className="lc-try-title">{spec.title}</h3>
          </div>
          <button type="button" className="lc-try-close" onClick={onClose} data-qa="tryon-close">
            Schließen
          </button>
        </header>
        <div className="lc-try-body">
          <TryOnStage
            look={spec.look}
            playWin={spec.playWin}
            playThrow={spec.playThrow}
            play={play}
            onReplay={() => setPlay((n) => n + 1)}
          />
          <p className="lc-try-hint">
            {spec.playWin || spec.playThrow ? 'So sieht es an deinem Platz aus. Tippen spielt es noch einmal.' : 'So sieht es an deinem Platz aus.'}
          </p>
          <div className="lc-try-price">{spec.price}</div>
          {spec.note && <p className="lc-try-note">{spec.note}</p>}
          {spec.pieces && (
            <ul className="lc-try-pieces" data-qa="tryon-pieces">
              {spec.pieces.map((p) => (
                <li key={p.id} className="lc-try-piece">
                  <span className="lc-try-thumb">{p.thumb}</span>
                  <span className="lc-try-piece-name">{p.name}</span>
                  <span className="lc-try-piece-status">{p.status}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="lc-try-foot">
          <button
            type="button"
            className="lc-try-wear"
            disabled={!spec.action.enabled}
            onClick={spec.action.run}
            data-qa="tryon-wear"
          >
            {spec.action.label}
          </button>
        </footer>
      </aside>
    </>,
    document.body,
  );
}

function TryOnStage({ look, playWin, playThrow, play, onReplay }: {
  look: CosmeticLoadout;
  playWin: boolean;
  playThrow: boolean;
  play: number;
  onReplay: () => void;
}) {
  const back = look.deck ? DECK_BACK_SRC[look.deck] : CARD_BACK_SRC;
  const floor = look.background ? BACKGROUND_SRC[look.background] : STONE_SRC;
  const art = THROW_ART[look.throw ?? 'tomato'];
  const title = look.title ? catalogItem(look.title)?.nameDe : undefined;
  return (
    <div
      className="lc-try-stage"
      onClick={onReplay}
      role="img"
      aria-label="Vorschau am eigenen Platz"
      data-qa="tryon-stage"
    >
      <img className="lc-try-floor" src={floor} alt="" draggable={false} />
      <img className="lc-try-table" src={TABLE_SRC} alt="" draggable={false} />
      <span className="lc-try-cards">
        <img src={back} alt="" draggable={false} />
        <img src={back} alt="" draggable={false} />
      </span>
      <span className="lc-exhibit-chips lc-exhibit-chipset lc-try-bet">
        <ChipStack variant="streetBet" columns={TRY_BET} skin={look.chips} />
      </span>
      <span className="lc-exhibit-chips lc-exhibit-chipset lc-try-stack">
        <ChipStack variant="playerStack" columns={TRY_STACK} skin={look.chips} />
      </span>
      <span className="lc-try-stool">
        <img className="lc-try-stool-img" src={STOOL_SRC} alt="" draggable={false} />
        {look.frame && <span className="lc-stool-ring" data-finish={look.frame} />}
        {look.badge && <img className="lc-try-badge" src={BADGE_SRC[look.badge]} alt="" draggable={false} />}
        <span className="lc-try-name">
          {title && <span className="lc-try-name-title">{title}</span>}
          <span className="lc-try-name-main">Du</span>
          <span className="lc-try-name-stack">1.625</span>
        </span>
        {playWin && look.win && <WinMoment key={`w${play}`} effect={look.win} delay={0.15} seed={play} subtle={false} />}
        {playThrow && (
          <span key={`t${play}`} className="lc-try-throw" aria-hidden>
            <img className="lc-try-throw-flight" src={art.flight} alt="" draggable={false} />
            <img className="lc-try-throw-impact" src={art.impact} alt="" draggable={false} />
          </span>
        )}
      </span>
    </div>
  );
}
