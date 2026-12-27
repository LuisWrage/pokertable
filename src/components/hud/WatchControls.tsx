import type { ReactNode } from 'react';
import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import { isPublicTable } from '../../../shared/utils/tableCodes';
import { awaitsRebuy } from '../../room/rebuy';
import Button from '../ui/Button';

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

/** One sentence where the action buttons of a player would stand. */
export function WatchNote({ qa, children }: { qa: string; children: ReactNode }) {
  return (
    <div className="casual-watch" role="status" data-qa={qa}>
      <span className="casual-watch-say">{children}</span>
    </div>
  );
}

/** Public table, without chips in play: sit down, buy in again, or look at the next table. */
export default function WatchControls({ state, busted, invited, connected, search, inviteCopied, onPlay, onRebuy, onStandUp, onInvite }: Props) {
  const { bigBlind, startingStack } = state.config;
  if (busted) {
    const asksHost = !isPublicTable(state) && !busted.isHost;
    const asked = asksHost && awaitsRebuy(state, busted);
    return (
      <div className="casual-watch casual-watch--rebuy" data-qa="rebuy-controls">
        <span className="casual-watch-say" role="status">
          {asked ? 'Der Host sieht deine Anfrage. Danach spielst du ab der nächsten Hand weiter.' : 'Dein Stack ist leer. Kauf nach, dann spielst du ab der nächsten Hand weiter.'}
        </span>
        <div className="casual-watch-ways">
          <Button kind="main" size="l" display amount={asked ? undefined : fmtInt(startingStack)} data-qa="casual-rebuy" disabled={!connected || asked} onClick={onRebuy}>
            {asked ? 'Angefragt' : asksHost ? 'Anfragen' : 'Nachkaufen'}
          </Button>
          <Button kind="quiet" size="l" display data-qa="casual-stand" onClick={onStandUp}>
            Aufstehen
          </Button>
        </div>
        <BigBlindHint bigBlind={bigBlind} />
      </div>
    );
  }
  const empty = state.seats.every((s) => s === null);
  return (
    <div className="casual-watch" data-qa="watch-controls">
      <span className="casual-watch-say" role="status">
        {search.error || (invited && empty ? 'Dein Tisch ist offen. Setz dich, dann geht es los.' : 'Du schaust zu.')}
      </span>
      <div className="casual-watch-ways">
        <Button kind="main" size="l" display amount={fmtInt(startingStack)} data-qa="casual-play" disabled={search.searching || !connected} onClick={onPlay}>
          Mitspielen
        </Button>
        {invited ? (
          <Button size="l" data-qa="watch-invite" data-opens-invite="" onClick={(e) => onInvite(e.currentTarget)}>
            {inviteCopied ? 'Link kopiert' : 'Freunde einladen'}
          </Button>
        ) : (
          <Button size="l" data-qa="next-table" loading={search.searching} onClick={() => void search.next()}>
            {search.searching ? 'Suche …' : 'Nächster Tisch'}
          </Button>
        )}
      </div>
      <BigBlindHint bigBlind={bigBlind} />
    </div>
  );
}

/** What the chips on the button are measured by. */
function BigBlindHint({ bigBlind }: { bigBlind: number }) {
  return (
    <small className="casual-bb num" data-qa="bb-hint">
      Big Blind: {fmtInt(bigBlind)}
    </small>
  );
}
