import { useEffect } from 'react';
import { preloadPassingTables } from '../../utils/assetPreloader';
import type { PublicTableState } from '../../types/protocol';
import { fmtChips } from '../../utils/format';

interface Props {
  state: PublicTableState;
  /** The player sits here with an empty stack; otherwise somebody is watching. */
  busted: boolean;
  invited: boolean;
  connected: boolean;
  search: { searching: boolean; error: string; next: () => Promise<void> };
  inviteCopied: boolean;
  onPlay: () => void;
  onRebuy: () => void;
  onStandUp: () => void;
  onInvite: () => void;
}

/** Public table, without chips in play: sit down, buy in again, or look at the next table. */
export default function WatchControls({ state, busted, invited, connected, search, inviteCopied, onPlay, onRebuy, onStandUp, onInvite }: Props) {
  useEffect(preloadPassingTables, []);
  const { bigBlind, startingStack } = state.config;
  const stackBB = Math.round(startingStack / bigBlind);
  // New players do not know "BB": spell it out once, quietly, under the button that uses it.
  const bigBlindHint = (
    <small className="casual-bb" data-qa="bb-hint">
      Big Blind: <span className="tabular-nums">{fmtChips(bigBlind)}</span>
      <img src="/assets/ui/icons/coin.svg" width={12} height={12} alt="" draggable={false} />
    </small>
  );
  if (busted) {
    return (
      <div className="casual-watch casual-watch--rebuy" data-qa="rebuy-controls">
        <span role="status">Dein Stack ist leer. Mit {stackBB} BB spielst du ab der nächsten Hand weiter.</span>
        <button className="hud-btn hud-btn--call" type="button" data-qa="casual-rebuy" disabled={!connected} onClick={onRebuy}>
          Nachkaufen · {stackBB} BB
        </button>
        <button className="hud-btn" type="button" data-qa="casual-stand" onClick={onStandUp}>Aufstehen</button>
        {bigBlindHint}
      </div>
    );
  }
  const empty = state.seats.every((s) => s === null);
  return (
    <div className="casual-watch" data-qa="watch-controls">
      <span role="status">{search.error || (invited && empty ? 'Dein Tisch ist offen. Setz dich, dann geht es los.' : 'Du schaust zu.')}</span>
      <button className="hud-btn hud-btn--call" type="button" data-qa="casual-play" disabled={search.searching || !connected} onClick={onPlay}>
        Mitspielen · {stackBB} BB
      </button>
      {invited ? (
        <button className="hud-btn" type="button" data-qa="watch-invite" onClick={onInvite}>
          {inviteCopied ? 'Link kopiert' : 'Freunde einladen'}
        </button>
      ) : (
        <button className="hud-btn" type="button" data-qa="next-table" disabled={search.searching} onClick={() => void search.next()}>
          {search.searching ? 'Suche …' : 'Nächster Tisch'}
        </button>
      )}
      {bigBlindHint}
    </div>
  );
}
