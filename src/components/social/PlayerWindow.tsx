import { useEffect, useRef } from 'react';
import { useAccount } from '../../account/accountStore';
import { useDialog } from '../../hooks/useDialog';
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
import { rimOf } from '../../../shared/challenges/keepsakes';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import HandCards from '../challenges/HandCards';
import Avatar from '../ui/Avatar';
import Icon from '../ui/Icon';
import IconButton from '../ui/IconButton';
import Note from '../ui/Note';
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

/** Large number, small word below it. What follows the number ("184 BB an dich") belongs to the word; without a number the words stand there in the size of text. */
function FigureTiles({ figures }: { figures: readonly Figure[] }) {
  return (
    <dl className="pw-figures">
      {figures.map((f) => {
        const [, number, rest] = /^([\d.]+(?: (?:%|BB))?)(.*)$/.exec(f.value) ?? [];
        return (
          <div key={f.label} title={f.title}>
            <dt>
              {f.label}
              {rest}
            </dt>
            <dd className={number ? 'num' : 'is-word'}>{number ?? f.value}</dd>
          </div>
        );
      })}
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
      {lines.length > 0 && <FigureTiles figures={lines} />}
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
/** You and this friend. At the table one figure among the others says it. */
function Rivals({ lines }: { lines: readonly Figure[] }) {
  return (
    <section className="pw-part" data-qa="player-rivals">
      <h3>Ihr beide</h3>
      <FigureTiles figures={lines} />
    </section>
  );
}

/** The hands a friend shared last. Only in the lobby: at the table the window stays small enough to keep the own cards free. */
function SharedHands({ hands }: { hands: AlbumHand[] }) {
  return (
    <section className="pw-part pw-hands" data-qa="player-hands">
      <h3>Geteilte Hände</h3>
      <ul>
        {hands.slice(0, 3).map((hand) => (
          <li key={hand.id}>
            <a href={handUrl(hand.id)} target="_blank" rel="noreferrer">
              <Icon name="play" size={16} />
              <span>{hand.sentence}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
const NO_CARDS: readonly never[] = [];

/** "Silber, 412 RP". Empty until the answer is here. */
function leagueLine(profile: PlayerProfile | null): string {
  if (!profile) return '';
  if (profile.league) return `${getRank(profile.league).name}, ${fmtInt(profile.rp ?? 0)} RP`;
  return { you: 'Du', player: 'Noch ohne Liga', guest: 'Gast' }[profile.kind];
}

/**
 * Somebody's name and numbers in a small window beside the stool or row that was tapped, and the way to become friends.
 * It never locks the table (`useWindowPlace`).
 */
export default function PlayerWindow({ who, name, anchor, onClose, lobby, keepClear = NOTHING }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const social = useSocial();
  const { status } = useAccount();
  const own = relationTo(name, social);
  const answer = useProfile(who, own?.relation);
  const profile = answer.kind === 'here' ? answer.profile : null;
  const rivals = lobby && profile?.rivalry ? rivalryOf(profile.rivalry) : [];
  const development = lobby && profile?.weeks ? developmentOf(profile.weeks) : null;
  useEffect(() => {
    if (development) markWeekSeen(Date.now());
  }, [development]);
  const at = useWindowPlace(panel, anchor, keepClear, '[data-opens-player]', onClose);
  useDialog(panel, true, onClose);

  const failed = answer.kind === 'gone' ? 'Sitzt nicht mehr an diesem Tisch.' : answer.kind === 'unreachable' ? 'Die Zahlen lassen sich gerade nicht laden. Schließ das Fenster und versuch es gleich noch einmal.' : null;

  return (
    <div ref={panel} className={`pw ui-window on-ivory${lobby ? ' is-lobby' : ''}${at ? ' is-placed' : ''}`} style={at ?? undefined} role="dialog" aria-label={`Spieler ${name}`} tabIndex={-1} data-qa="player-window">
      <header className="pw-head">
        <Avatar name={profile?.name ?? name} rim={profile?.league ? stoolSrc(rimOf(profile.league)) : undefined} />
        <div>
          <h2 className="pw-name">{profile?.name ?? name}</h2>
          <p className="pw-league num">{leagueLine(profile)}</p>
        </div>
        <IconButton icon="close" label="Schließen" size={20} hint="none" className="pw-close" data-qa="player-close" onClick={onClose} />
      </header>
      {failed ? <Note tone="info">{failed}</Note> : <Figures profile={profile} inLobby={!!lobby} />}
      {development && (
        <section className="pw-part" data-qa="player-development">
          <h3>Deine letzte Woche</h3>
          <p>{development}</p>
        </section>
      )}
      {!!rivals.length && <Rivals lines={rivals} />}
      {lobby && !!profile?.hands?.length && <SharedHands hands={profile.hands} />}
      {(profile?.kind === 'player' || answer.kind === 'loading') && (
        <FriendActions who={who} name={profile?.name ?? name} known={!!profile} refused={!own && profile?.relation === 'refused'} own={own} guest={status === 'guest'} lobby={lobby} onDone={onClose} />
      )}
    </div>
  );
}
