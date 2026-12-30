import { useEffect, useRef, useState } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import { useAccount } from '../../account/accountStore';
import { FADE, SHEET, WINDOW } from '../../config/motion';
import { useDialog } from '../../hooks/useDialog';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useUprightPhone } from '../../hooks/useUprightPhone';
import { getRank } from '../../../shared/competitive/tiers';
import { developmentOf, markWeekSeen } from '../../social/development';
import type { OpenPlayer } from '../../social/openPlayer';
import { relationTo, useProfile } from '../../social/profiles';
import { useSocial } from '../../social/socialStore';
import type { AlbumHand } from '../../../shared/replay/sharedHand';
import { handUrl } from '../../hooks/useRoute';
import type { PlayerProfile } from '../../../shared/social/types';
import { figuresOf, handName, rivalryOf, shareText, type Figure } from '../../social/socialWords';
import { fmtInt } from '../../../shared/utils/format';
import HandCards from '../challenges/HandCards';
import { Emblem } from '../competitive/CompIcon';
import HudIcon from '../hud/HudIcon';
import { withNumbers } from '../lobby/SetupRows';
import FriendActions, { type LobbyWays } from './FriendActions';
import { useWindowPlace, type KeepClear } from './useWindowPlace';

interface Props extends OpenPlayer {
  onClose: () => void;
  /** In the lobby friends can be invited and watched from here, and a guest can sign in. */
  lobby?: LobbyWays;
  keepClear?: KeepClear;
}

const NOTHING: KeepClear = [];

const LINES = ['Hände gespielt', 'Hände gewonnen', 'Eingestiegen', 'Showdown gewonnen', 'Gute Folds', 'Größter Pot'].map((label) => ({ label, value: '' }));

function FigureLines({ lines }: { lines: readonly Figure[] }) {
  return (
    <dl className="pw-figures">
      {lines.map((f) => (
        <div key={f.label} title={f.title}>
          <dt>{f.label}</dt>
          <dd>{withNumbers(f.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Figures({ profile, inLobby }: { profile: PlayerProfile | null; inLobby: boolean }) {
  const career = profile?.career;
  const here = profile?.here;
  const lines: Figure[] = !profile ? LINES : career?.hands ? figuresOf(career) : [];
  if (here && here.hands > 0) lines.push({ label: 'Hier gewonnen', value: shareText(here.won, here.hands), title: 'Anteil der Hände an diesem Tisch' });
  const duel = inLobby ? null : profile?.rivalry;
  if (duel && duel.won + duel.lost > 0) lines.push({ label: 'Gegen dich gewonnen', value: shareText(duel.lost, duel.won + duel.lost), title: 'Anteil der Hände, in denen ihr beide mitgegangen seid' });
  return (
    <>
      {profile && profile.kind === 'guest' && <p className="pw-text">Spielt ohne Konto. Gezählt wird nur an diesem Tisch.</p>}
      {career && !career.hands && <p className="pw-text">Noch keine Hand an einem öffentlichen Tisch.</p>}
      {lines.length > 0 && <FigureLines lines={lines} />}
      {(career?.best || !profile) && (
        <div className="pw-best">
          <p>
            Beste Hand
            <strong>{career?.best && handName(career.best.cards)}</strong>
          </p>
          <HandCards codes={career?.best?.cards ?? NO_CARDS} />
        </div>
      )}
    </>
  );
}
/** You and this friend. At the table one line among the numbers says it. */
function Rivals({ lines }: { lines: readonly Figure[] }) {
  return (
    <section className="pw-rivals" data-qa="player-rivals">
      <p>Ihr beide</p>
      <FigureLines lines={lines} />
    </section>
  );
}

/** The hands a friend shared last. Only in the lobby: at the table the window stays small enough to keep the own cards free. */
function SharedHands({ hands }: { hands: AlbumHand[] }) {
  return (
    <div className="pw-hands" data-qa="player-hands">
      <p>Geteilte Hände</p>
      <ul>
        {hands.slice(0, 3).map((hand) => (
          <li key={hand.id}>
            <a href={handUrl(hand.id)} target="_blank" rel="noreferrer">
              <HudIcon name="play" size={14} />
              <span>{hand.sentence}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
const NO_CARDS: readonly never[] = [];

function League({ profile }: { profile: PlayerProfile | null }) {
  if (!profile) return <p className="pw-league" />;
  const rank = profile.league && getRank(profile.league);
  const who = { you: 'Du', player: 'Noch ohne Rang', guest: 'Gast' }[profile.kind];
  return (
    <p className="pw-league">
      {rank ? (
        <>
          <Emblem src={rank.iconPath} size={16} />
          {rank.name}
          <span className="lc-num">{fmtInt(profile.rp ?? 0)}</span> RP
        </>
      ) : (
        who
      )}
    </p>
  );
}

/**
 * Somebody's name and numbers in a small window beside the stool or row that was tapped, and the way to become friends.
 * It never locks the table (`useWindowPlace`). In the lobby of a phone held upright it is a sheet docked to the foot.
 */
export default function PlayerWindow({ who, name, anchor, onClose, lobby, keepClear = NOTHING }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const social = useSocial();
  const { status } = useAccount();
  const own = relationTo(name, social);
  /** False while the window is on its way out: then it takes no tap and no key. */
  const present = useIsPresent();
  const [tries, setTries] = useState(0);
  const answer = useProfile(who, `${own?.relation ?? ''} ${tries}`);
  const profile = answer.kind === 'here' ? answer.profile : null;
  const rivals = lobby && profile?.rivalry ? rivalryOf(profile.rivalry) : [];
  const development = lobby && profile?.weeks ? developmentOf(profile.weeks) : null;
  useEffect(() => {
    if (development) markWeekSeen(Date.now());
  }, [development]);
  const at = useWindowPlace(panel, anchor, keepClear, '[data-opens-player]', onClose, present);
  useDialog(panel, present, onClose);
  const docked = useUprightPhone() && !!lobby;
  const still = useReducedMotion();
  const way = !docked ? WINDOW : still ? FADE : SHEET;

  const pane = (
    <motion.div {...way} ref={panel} className={`pw${docked ? ' is-docked' : ''}${at ? ' is-placed' : ''}${present ? '' : ' is-leaving'}`} style={docked ? undefined : at ?? undefined} role="dialog" aria-label={`Spieler ${name}`} tabIndex={-1} data-qa={present ? 'player-window' : undefined}>
      <header className="pw-head">
        <h2 className="pw-name">{profile?.name ?? name}</h2>
        <League profile={profile} />
        <button type="button" className="pw-close" aria-label="Schließen" data-qa="player-close" onClick={onClose}>
          <HudIcon name="close" size={18} stroke={1.6} />
        </button>
      </header>
      {answer.kind === 'gone' ? (
        <p className="pw-text">Sitzt nicht mehr an diesem Tisch.</p>
      ) : answer.kind === 'unreachable' ? (
        <>
          <p className="pw-text" role="alert">Die Zahlen lassen sich gerade nicht laden.</p>
          <button type="button" className="friend-btn is-quiet pw-retry" data-qa="player-retry" onClick={() => setTries((n) => n + 1)}>
            Erneut versuchen
          </button>
        </>
      ) : (
        <Figures profile={profile} inLobby={!!lobby} />
      )}
      {development && (
        <section className="pw-rivals" data-qa="player-development">
          <p>Deine letzte Woche</p>
          <p className="pw-sentence">{development}</p>
        </section>
      )}
      {!!rivals.length && <Rivals lines={rivals} />}
      {lobby && !!profile?.hands?.length && <SharedHands hands={profile.hands} />}
      {(profile?.kind === 'player' || answer.kind === 'loading') && (
        <FriendActions who={who} name={profile?.name ?? name} known={!!profile} refused={!own && profile?.relation === 'refused'} own={own} guest={status === 'guest'} lobby={lobby} onDone={onClose} />
      )}
    </motion.div>
  );
  if (!docked) return pane;
  return (
    <>
      <motion.div className="pw-scrim" {...FADE} aria-hidden />
      {pane}
    </>
  );
}
