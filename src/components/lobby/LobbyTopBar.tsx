import { EMBLEM_SRC } from '../../../shared/config/assets';
import type { SeasonRank } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import { KYOTO_CLAY_CHIPS } from '../../utils/chipBreakdown';
import type { LobbyView } from './lobbyState';
import CountUp from '../ui/CountUp';
import LobbyIcon from './LobbyIcons';
import LobbyNav from './LobbyNav';
import Qty from './Qty';

interface Props {
  view: LobbyView;
  onNavigate: (view: LobbyView) => void;
  /** The destinations of the rail, none where the line stands without one. */
  nav: ReadonlyArray<{ id: LobbyView; label: string }>;
  /** Chips for the Competitive tables. */
  bankroll: number;
  rank: SeasonRank;
  /** Ranking Points of the account, null for a guest: without an account there are none, so none are shown. */
  rp: number | null;
  name: string;
  /** 'Anmelden' for a guest, 'Konto' when signed in, absent while accounts are off. A guest reads it on the chip. */
  accountLabel?: string | null;
  /** Friends who are around, and whether somebody waits for an answer: that mark goes first. Absent while accounts are off. */
  friends?: { online: number; waiting: boolean } | null;
  /** Destinations that need an account first: greyed out with a lock, they still open and say so. */
  lockedView?: LobbyView | null;
}

/** What the profile chip says to a screen reader: where a press leads, who plays and how they stand. */
function profileWords(name: string, rank: SeasonRank, rp: number | null): string {
  if (rp === null) return `Anmelden. ${name ? `${name}, du` : 'Du'} spielst als Gast`;
  return `Konto: ${name || 'Name wählen'}, ${fmtInt(rp)} RP, Liga ${rank.name}`;
}

/**
 * The top of the lobby, on the room itself: at the left the club sign, the chips and the friends, at the right the player
 * as one button to "Konto", where the name is changed. The rail of views stands between them, or below the line where
 * that gets narrow. The chip picture stands for the unit of the number beside it, the word is read out.
 */
export default function LobbyTopBar({ view, onNavigate, nav, bankroll, rank, rp, name, accountLabel = null, friends = null, lockedView = null }: Props) {
  const guest = rp === null;
  const shownName = name || (guest ? '' : 'Name wählen');

  return (
    <header className="lc-top" data-qa="lobby-top">
      <div className="lc-brand">
        <img className="lc-brand-mark" src={EMBLEM_SRC} width={28} height={28} alt="" draggable={false} />
        <span className="lc-brand-name">Poker Club</span>
      </div>

      {nav.length > 0 && <LobbyNav view={view} views={nav} onNavigate={onNavigate} lockedView={lockedView} />}

      <div className="lc-status">
        <Qty
          className={`lc-bankroll${fmtInt(bankroll).length > 6 ? ' is-long' : ''}`}
          mark={<img className="lc-bankroll-chip" src={KYOTO_CLAY_CHIPS[5].webpSrc} width={18} height={18} alt="" draggable={false} />}
          value={<CountUp value={bankroll} />}
          unit="Chips"
          qa="bankroll"
          tabular
        />
        {friends && (
          <button
            type="button"
            className={`lc-friends${view === 'freunde' ? ' is-active' : ''}`}
            aria-current={view === 'freunde' ? 'page' : undefined}
            aria-label={`Freunde${friends.online ? `, ${friends.online} online` : ''}${friends.waiting ? ', jemand wartet auf deine Antwort' : ''}`}
            data-qa="friends-open"
            onClick={() => onNavigate('freunde')}
          >
            <span className={`lc-friends-icon${friends.waiting ? ' is-waiting' : friends.online ? ' has-online' : ''}`}>
              <LobbyIcon name="friends" size={20} />
            </span>
            <span className="lc-friends-word">Freunde</span>
            {friends.online > 0 && <span className="lc-num lc-friends-online">{friends.online}</span>}
          </button>
        )}
        <button
          type="button"
          className={`lc-profile${guest ? ' is-guest' : ''}${view === 'konto' ? ' is-active' : ''}`}
          aria-current={view === 'konto' ? 'page' : undefined}
          aria-label={profileWords(name, rank, rp)}
          data-qa="account"
          onClick={() => onNavigate('konto')}
        >
          {guest ? (
            <LobbyIcon name="person" size={18} className="lc-profile-person" />
          ) : (
            <img className="lc-profile-rank" src={rank.iconPath} width={22} height={22} alt={rank.name} draggable={false} />
          )}
          {shownName && (
            <span className={`lc-profile-name${name ? '' : ' is-empty'}`} data-qa="name">
              {shownName}
            </span>
          )}
          {shownName && (!guest || accountLabel) && (
            <span className="lc-profile-dot" aria-hidden="true">·</span>
          )}
          {rp === null ? (
            accountLabel && <span className="lc-profile-way">{accountLabel}</span>
          ) : (
            <Qty className="lc-profile-rp" value={<CountUp value={rp} />} unit="RP" qa="rp" tabular />
          )}
        </button>
      </div>
    </header>
  );
}
