import { useEffect, useRef, useState, type ReactNode } from 'react';
import { social, useSocial, type SocialProblem } from '../../social/socialStore';
import type { Navigate } from '../../hooks/useRoute';
import { goToParty, watchFriend } from '../../hooks/useSocialLink';
import type { PartyInvite, PlayerRef, Relation } from '../../../shared/social/types';
import { problemText, stateWord } from '../../social/socialWords';
import { feel } from '../../utils/feel';
import HudIcon from '../hud/HudIcon';

/** What a player window can do in the lobby only. */
export interface LobbyWays {
  onSignIn: () => void;
  navigate: Navigate;
}

interface Props {
  who: PlayerRef;
  name: string;
  /** The answer about them is here. */
  known: boolean;
  /** Your row about them, if you have one. */
  own: { relation: Relation; id: string } | null;
  refused: boolean;
  /** Nobody is signed in on this device. */
  guest: boolean;
  lobby?: LobbyWays;
  onDone: () => void;
}

/**
 * Runs one request at a time and says what went wrong. The answer counts even when the plate that asked is gone by then:
 * what was shown as done and then refused is remembered by the store, so it is said wherever the person shows again.
 */
export function useAsk(name: string) {
  const { refused } = useSocial();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (ask: () => Promise<SocialProblem | null>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    const failed = await ask();
    setBusy(false);
    // What the store remembers is said from there only, so it goes once the server shows that the step worked.
    setProblem(failed && social.get().refused?.name !== name ? problemText(failed, name) : null);
    feel(failed ? 'no' : 'place');
    return !failed;
  };
  return { busy, problem: problem ?? (refused?.name === name ? problemText(refused.problem, name) : null), run };
}

/** Yes leads straight to the table when the party is at one. */
export function useAcceptInvite(invite: PartyInvite, navigate: Navigate, onJoined?: () => void) {
  const { busy, problem, run } = useAsk(invite.from);
  const answer = (yes: boolean) =>
    void run(() => social.answerInvite(invite.id, yes)).then((ok) => {
      if (!ok || !yes) return;
      const table = social.get().party?.table;
      if (table) goToParty(table, navigate);
      else onJoined?.();
    });
  return { busy, problem, answer };
}

/** The lower end of a player window: what the two are to each other and the one thing to do about it. */
export default function FriendActions({ who, name, known, own, refused, guest, lobby, onDone }: Props) {
  const { friends } = useSocial();
  const { busy, problem, run } = useAsk(name);
  const [step, setStep] = useState<'account' | 'remove' | null>(null);
  const relation = refused ? 'refused' : own?.relation ?? 'none';
  const id = own?.id ?? '';
  const friend = friends.find((f) => f.id === id);
  /** Closes this window, never the one of somebody else that was opened in the meantime. */
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const close = (ok: boolean) => {
    if (ok && here.current) onDone();
  };

  let said: ReactNode = null;
  let buttons: ReactNode;
  /** The last line of a friend: how it stands, and the way out of it. */
  let standing: string | null = null;
  if (step === 'account') {
    said = lobby ? 'Für Freunde brauchst du ein Konto.' : 'Für Freunde brauchst du ein Konto. Anmelden kannst du dich in der Lobby.';
    buttons = lobby && (
      <button type="button" className="friend-btn" data-qa="friend-signin" onClick={lobby.onSignIn}>
        Anmelden
      </button>
    );
  } else if (step === 'remove') {
    said = `${name} wirklich entfernen?`;
    buttons = (
      <>
        <button type="button" className="friend-btn is-quiet" autoFocus onClick={() => setStep(null)}>
          Behalten
        </button>
        {/* It stands where "Freund entfernen" was: the second tap of a double tap (`detail` 2) removes nobody. */}
        <button type="button" className="friend-btn is-quiet is-danger" data-qa="friend-remove-yes" disabled={busy} onClick={(e) => { if (e.detail < 2) void run(() => social.removeFriend(id)).then(close); }}>
          Entfernen
        </button>
      </>
    );
  } else if (relation === 'none') {
    buttons = (
      <button type="button" className="friend-btn" data-qa="friend-add" disabled={busy || !known} onClick={() => (guest ? setStep('account') : void run(() => social.askFriend(who, name)))}>
        <HudIcon name="friend-add" size={18} stroke={1.6} />
        Freund hinzufügen
      </button>
    );
  } else if (relation === 'asked') {
    said = 'Du hast eine Anfrage gesendet.';
    buttons = (
      // Without an id the request is still on its way to the server.
      <button type="button" className="friend-btn is-quiet" data-qa="friend-withdraw" disabled={busy || !id} onClick={() => void run(() => social.removeFriend(id))}>
        Zurückziehen
      </button>
    );
  } else if (relation === 'asks') {
    said = `${name} möchte mit dir befreundet sein.`;
    buttons = (
      <>
        <button type="button" className="friend-btn is-quiet" data-qa="friend-no" disabled={busy} onClick={() => void run(() => social.answerFriend(id, false))}>
          Ablehnen
        </button>
        <button type="button" className="friend-btn" data-qa="friend-yes" disabled={busy} onClick={() => void run(() => social.answerFriend(id, true))}>
          Annehmen
        </button>
      </>
    );
  } else if (relation === 'refused') said = `${name} hat deine Anfrage abgelehnt.`;
  else {
    const free = lobby && !!friend && friend.presence !== 'table' && !friend.busy && !friend.inParty;
    const watchable = lobby && !!friend?.plays;
    standing = free ? '' : watchable || (lobby && friend?.presence === 'table') ? stateWord(friend) : friend?.inParty ? 'Ist in deiner Party' : friend?.busy ? stateWord(friend) : 'Ihr seid befreundet';
    buttons = watchable ? (
      <button type="button" className="friend-btn" data-qa="friend-watch" disabled={busy} onClick={() => void run(() => watchFriend(id, lobby.navigate)).then(close)}>
        Zuschauen
      </button>
    ) : (
      free && (
        <>
          <button type="button" className="friend-btn is-quiet" data-qa="friend-duel" disabled={busy} title="Eins gegen eins an einem eigenen Tisch" onClick={() => void run(() => social.invite(id, { duel: true })).then(close)}>
            Herausfordern
          </button>
          <button type="button" className="friend-btn" data-qa="friend-invite" disabled={busy} onClick={() => void run(() => social.invite(id)).then(close)}>
            Einladen
          </button>
        </>
      )
    );
  }
  return (
    <footer className="pw-foot">
      {(problem ?? said) && (
        <p className={problem ? 'pw-problem' : undefined} role={problem ? 'alert' : undefined}>
          {problem ?? said}
        </p>
      )}
      {buttons && <div className="pw-buttons">{buttons}</div>}
      {standing !== null && (
        <div className="pw-standing">
          {standing && <p>{standing}</p>}
          <button type="button" className="friend-remove" data-qa="friend-remove" onClick={() => setStep('remove')}>
            Freund entfernen
          </button>
        </div>
      )}
    </footer>
  );
}
