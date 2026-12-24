import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useAccount } from '../../account/accountStore';
import { useDialog } from '../../hooks/useDialog';
import { getRank } from '../../competitive/tiers';
import type { OpenPlayer } from '../../social/openPlayer';
import { placeWindow, type Zone } from '../../social/placeWindow';
import { relationTo, useProfile } from '../../social/profiles';
import { useSocial } from '../../social/socialStore';
import type { PlayerProfile } from '../../social/types';
import { figuresOf, handName, shareText } from '../../social/words';
import { fmtInt } from '../../utils/format';
import HandCards from '../challenges/HandCards';
import { Emblem } from '../competitive/CompIcon';
import HudIcon from '../hud/HudIcon';
import { withNumbers } from '../lobby/SetupRows';
import FriendActions from './FriendActions';

interface Props extends OpenPlayer {
  onClose: () => void;
  /** In the lobby friends can be invited from here, and a guest can sign in. */
  lobby?: { onSignIn: () => void };
  /** What a player needs to see while the window is open: selector and how much it hurts to cover it. */
  keepClear?: ReadonlyArray<readonly [selector: string, weight: number]>;
}

const NOTHING: NonNullable<Props['keepClear']> = [];
/** The second tap of a double tap does not close what the first one opened. */
const SETTLED_MS = 250;

const LINES = ['Hände gespielt', 'Hände gewonnen', 'Eingestiegen', 'Showdown gewonnen', 'Gute Folds', 'Größter Pot'].map((label) => ({ label, value: '' }));

function Figures({ profile }: { profile: PlayerProfile | null }) {
  const career = profile?.career;
  const here = profile?.here;
  const lines: ReturnType<typeof figuresOf> = !profile ? LINES : career?.hands ? figuresOf(career) : [];
  if (here && here.hands > 0) lines.push({ label: 'Hier gewonnen', value: shareText(here.won, here.hands), title: 'Anteil der Hände an diesem Tisch' });
  return (
    <>
      {profile && profile.kind === 'guest' && <p className="pw-text">Spielt ohne Konto. Gezählt wird nur an diesem Tisch.</p>}
      {profile && profile.kind === 'bot' && <p className="pw-text">Ein Bot, den der Host dazugesetzt hat.</p>}
      {career && !career.hands && <p className="pw-text">Noch keine Hand an einem öffentlichen Tisch.</p>}
      {lines.length > 0 && (
        <dl className="pw-figures">
          {lines.map((f) => (
            <div key={f.label} title={f.title}>
              <dt>{f.label}</dt>
              <dd>{withNumbers(f.value)}</dd>
            </div>
          ))}
        </dl>
      )}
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
const NO_CARDS: readonly never[] = [];

function League({ profile }: { profile: PlayerProfile | null }) {
  if (!profile) return <p className="pw-league" />;
  const rank = profile.league && getRank(profile.league);
  const who = { you: 'Du', player: 'Noch ohne Rang', guest: 'Gast', bot: 'Bot' }[profile.kind];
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
 * It never locks the table: a tap beside it closes it and still does what it was meant for, a tap inside never does.
 */
export default function PlayerWindow({ who, name, anchor, onClose, lobby, keepClear = NOTHING }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const social = useSocial();
  const { status } = useAccount();
  const own = relationTo(name, social);
  const answer = useProfile(who, own?.relation);
  const profile = answer.kind === 'here' ? answer.profile : null;
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useDialog(panel, true, onClose);

  const place = useEffectEvent(() => {
    const el = panel.current;
    if (!el) return;
    const zones: Zone[] = keepClear.flatMap(([selector, weight]) =>
      [...document.querySelectorAll(selector)].map((z) => {
        const { left, top, width, height } = z.getBoundingClientRect();
        return { left, top, width, height, weight };
      }),
    );
    // On very large screens the controls around the table are enlarged, and lengths inside count in enlarged pixels.
    const zoom = Number(getComputedStyle(el).zoom) || 1;
    const spot = placeWindow(anchor, { width: el.offsetWidth * zoom, height: el.offsetHeight * zoom }, { width: window.innerWidth, height: window.innerHeight }, zones);
    setAt({ left: spot.left / zoom, top: spot.top / zoom });
  });
  useLayoutEffect(() => {
    place();
    const watch = new ResizeObserver(() => place());
    if (panel.current) watch.observe(panel.current);
    window.addEventListener('resize', onClose);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  useEffect(() => {
    const since = performance.now();
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || panel.current?.contains(e.target) || e.target.closest('[data-opens-player]')) return;
      if (performance.now() - since > SETTLED_MS) onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);

  return (
    <div ref={panel} className={`pw${at ? ' is-placed' : ''}`} style={at ?? undefined} role="dialog" aria-label={`Spieler ${name}`} tabIndex={-1} data-qa="player-window">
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
        <p className="pw-text">Die Zahlen lassen sich gerade nicht laden.</p>
      ) : (
        <Figures profile={profile} />
      )}
      {(profile?.kind === 'player' || answer.kind === 'loading') && (
        <FriendActions who={who} name={profile?.name ?? name} known={!!profile} refused={!own && profile?.relation === 'refused'} own={own} guest={status === 'guest'} lobby={lobby} onDone={onClose} />
      )}
    </div>
  );
}

