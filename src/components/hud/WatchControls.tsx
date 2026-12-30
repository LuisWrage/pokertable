import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import { isPublicTable } from '../../../shared/utils/tableCodes';
import { awaitsRebuy } from '../../room/rebuy';

interface Props {
  state: PublicTableState;
  /** The player sits here with an empty stack; otherwise somebody is watching. */
  busted: PublicSeatState | false;
  invited: boolean;
  connected: boolean;
  search: { searching: boolean; error: string; next: () => Promise<void> };
  inviteCopied: boolean;
  onPlay: () => void;
  onRebuy: () => void;
  onStandUp: () => void;
  onInvite: (from: HTMLElement) => void;
}

/** Public table, without chips in play: sit down, buy in again, or look at the next table. */
export default function WatchControls({ state, busted, invited, connected, search, inviteCopied, onPlay, onRebuy, onStandUp, onInvite }: Props) {
  const { bigBlind, startingStack } = state.config;
  const stackBB = Math.round(startingStack / bigBlind);
  // New players do not know "BB": spell it out once, quietly, under the button that uses it.
  const bigBlindHint = (
    <small className="casual-bb" data-qa="bb-hint">
      Big Blind: <span className="tabular-nums">{fmtInt(bigBlind)}</span>
      <img src="/assets/ui/icons/coin.svg" width={12} height={12} alt="" draggable={false} />
    </small>
  );
  if (busted) {
    const asksHost = !isPublicTable(state) && !busted.isHost;
    const asked = asksHost && awaitsRebuy(state, busted);
    return (
      <div className="casual-watch casual-watch--rebuy" data-qa="rebuy-controls">
        <span role="status">
          {asked
            ? 'Der Host sieht deine Anfrage. Danach spielst du ab der nächsten Hand weiter.'
            : `Dein Stack ist leer. Mit ${stackBB} BB spielst du ab der nächsten Hand weiter.`}
        </span>
        <button className="hud-btn hud-btn--call" type="button" data-qa="casual-rebuy" disabled={!connected || asked} onClick={onRebuy}>
          {asked ? 'Angefragt' : asksHost ? 'Nachkauf anfragen' : 'Nachkaufen'}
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
      <button className="hud-btn hud-btn--call" type="button" data-qa="casual-play" disabled={search.searching || !connected} aria-busy={search.searching} onClick={onPlay}>
        Mitspielen · {stackBB} BB
      </button>
      {invited ? (
        <button className="hud-btn" type="button" data-qa="watch-invite" data-opens-invite="" onClick={(e) => onInvite(e.currentTarget)}>
          {inviteCopied ? 'Link kopiert' : 'Freunde einladen'}
        </button>
      ) : (
        <button className="hud-btn" type="button" data-qa="next-table" disabled={search.searching} aria-busy={search.searching} onClick={() => void search.next()}>
          {search.searching ? 'Suche …' : 'Nächster Tisch'}
        </button>
      )}
      {bigBlindHint}
    </div>
  );
}
