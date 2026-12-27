import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CosmeticLoadout } from '../../../shared/cosmetics/loadout';
import Drawer from '../common/Drawer';
import Button from '../ui/Button';
import Tag from '../ui/Tag';
import AtelierSeat from './AtelierSeat';

interface TryOnPiece {
  id: string;
  name: string;
  thumb: ReactNode;
  /** Empty when the piece can be worn today, else why not ("Ab April"). */
  status: string;
}

export interface TryOnSpec {
  /** Stable key (item id or set id): a new key replays the stage. */
  key: string;
  kicker: string;
  title: string;
  /** The look on the stage: the own loadout with the piece(s) put on, locked ones included. */
  look: CosmeticLoadout;
  /** The own loadout: what differs from it is put on while the stage is watched. */
  from: CosmeticLoadout;
  /** Play the win moment / the throw on open (the piece is one, or the set holds one). */
  playWin: boolean;
  playThrow: boolean;
  /** Price and condition in one sentence. */
  terms: string;
  pieces?: TryOnPiece[];
  /** Everything it holds is worn already. */
  worn: boolean;
  action: { label: string; enabled: boolean; run: () => void };
}

const NARROW = '(max-width: 639px)';
const onNarrow = (changed: () => void) => {
  const media = window.matchMedia(NARROW);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};

/**
 * Atelier try-on: a tap on any piece or set opens this drawer. The stage shows the own seat as it stands at the table;
 * win moment and throw play on open and again on a tap on the stage. Looking is allowed for every piece, locked ones
 * too; wearing stays with the button.
 */
export default function AtelierTryOn({ spec, onClose }: { spec: TryOnSpec | null; onClose: () => void }) {
  const sheet = useSyncExternalStore(onNarrow, () => window.matchMedia(NARROW).matches, () => false);
  const [play, setPlay] = useState(1);
  useEffect(() => setPlay((n) => n + 1), [spec?.key]);
  // What was tried on last stays in the drawer while it slides away.
  const last = useRef(spec);
  useEffect(() => {
    if (spec) last.current = spec;
  }, [spec]);
  const shown = spec ?? last.current;

  if (typeof document === 'undefined') return null;
  const moves = shown?.playWin || shown?.playThrow;
  // A portal: the views of the lobby move in with a transform, which would pin a fixed panel to them instead of the window.
  return createPortal(
    <Drawer
      open={spec !== null}
      title={shown?.title ?? ''}
      onClose={onClose}
      sheet={sheet}
      footer={
        shown && (
          <Button
            kind="main"
            size="l"
            wide
            disabled={!shown.action.enabled}
            icon={shown.worn ? 'check' : shown.action.enabled ? undefined : 'lock'}
            onClick={shown.action.run}
            data-qa="tryon-wear"
          >
            {shown.action.label}
          </Button>
        )
      }
    >
      {shown && (
        <div className="at-try" data-qa="tryon">
          <AtelierSeat
            key={shown.key}
            look={shown.look}
            from={shown.from}
            win={shown.playWin}
            thrown={shown.playThrow}
            play={play}
            onReplay={moves ? () => setPlay((n) => n + 1) : undefined}
            label="So sieht es an deinem Platz aus"
            qa="tryon-stage"
          />
          <div className="at-try-text">
            <p className="at-try-terms">
              <span className="at-try-kind">{shown.kicker}</span>
              {shown.terms}
            </p>
            {moves && (
              <Button kind="text" size="s" icon="again" onClick={() => setPlay((n) => n + 1)}>
                Noch einmal abspielen
              </Button>
            )}
          </div>
          {shown.pieces && (
            <ul className="at-try-pieces" data-qa="tryon-pieces">
              {shown.pieces.map((p) => (
                <li key={p.id} className="ui-row">
                  <span className="at-thumb">{p.thumb}</span>
                  <span className="ui-row-text">
                    <span className="ui-row-name">{p.name}</span>
                  </span>
                  {p.status && <Tag icon="lock">{p.status}</Tag>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Drawer>,
    document.body,
  );
}
