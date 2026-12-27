import { useEffect, useRef, useState, type ReactNode } from 'react';
import { social, useSocial, type SocialProblem } from '../../social/socialStore';
import type { Navigate } from '../../hooks/useRoute';
import { watchFriend } from '../../hooks/useSocialLink';
import type { PlayerRef, Relation } from '../../../shared/social/types';
import { problemText, stateWord } from '../../social/socialWords';
import Button from '../ui/Button';
import Note from '../ui/Note';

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
 * Runs one request at a time and says what went wrong. The answer counts even when the plate that asked is gone by then.
 * While it runs the buttons are `aria-disabled`: a second press does nothing, and the focus stays where it is.
 */
export function useAsk(name: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (ask: () => Promise<SocialProblem | null>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    const failed = await ask();
    setBusy(false);
    setProblem(failed && problemText(failed, name));
    return !failed;
  };
  return { busy, problem, run };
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
  if (step === 'account') {
    said = lobby ? 'Für Freunde brauchst du ein Konto.' : 'Für Freunde brauchst du ein Konto. Anmelden kannst du dich in der Lobby.';
    buttons = lobby && (
      <Button kind="main" data-qa="friend-signin" onClick={lobby.onSignIn}>
        Anmelden
      </Button>
    );
  } else if (step === 'remove') {
    said = `${name} wirklich entfernen?`;
    buttons = (
      <>
        <Button kind="danger" data-qa="friend-remove-yes" aria-label={`Entfernen: ${name}`} aria-disabled={busy} onClick={() => void run(() => social.removeFriend(id)).then(close)}>
          Entfernen
        </Button>
        <Button onClick={() => setStep(null)}>Behalten</Button>
      </>
    );
  } else if (relation === 'none') {
    buttons = (
      <Button kind="friend" icon="friend-add" data-qa="friend-add" disabled={!known} loading={busy} onClick={() => (guest ? setStep('account') : void run(() => social.askFriend(who)))}>
        Freund hinzufügen
      </Button>
    );
  } else if (relation === 'asked') {
    said = 'Anfrage gesendet';
    buttons = (
      <Button kind="quiet" data-qa="friend-withdraw" aria-label={`Zurückziehen: Anfrage an ${name}`} aria-disabled={busy} onClick={() => void run(() => social.removeFriend(id))}>
        Zurückziehen
      </Button>
    );
  } else if (relation === 'asks') {
    said = 'Möchte mit dir befreundet sein';
    buttons = (
      <>
        <Button kind="friend" icon="check" data-qa="friend-yes" aria-label={`Annehmen: ${name}`} aria-disabled={busy} onClick={() => void run(() => social.answerFriend(id, true))}>
          Annehmen
        </Button>
        <Button kind="quiet" data-qa="friend-no" aria-label={`Ablehnen: ${name}`} aria-disabled={busy} onClick={() => void run(() => social.answerFriend(id, false))}>
          Ablehnen
        </Button>
      </>
    );
  } else if (relation === 'refused') said = 'Hat deine Anfrage abgelehnt';
  else {
    const free = lobby && !!friend && friend.presence !== 'table' && !friend.busy && !friend.inParty;
    const watchable = lobby && !!friend?.plays;
    said = free ? null : watchable || (lobby && friend?.presence === 'table') ? stateWord(friend) : friend?.inParty ? 'Ist in deiner Party' : friend?.busy ? 'Hat gerade keine Zeit' : 'Befreundet';
    buttons = (
      <>
        {watchable && (
          <Button kind="friend" icon="eye" data-qa="friend-watch" aria-label={`Zuschauen: ${name}`} aria-disabled={busy} onClick={() => void run(() => watchFriend(id, lobby.navigate)).then(close)}>
            Zuschauen
          </Button>
        )}
        {free && (
          <>
            <Button kind="friend" data-qa="friend-invite" aria-label={`Einladen: ${name}`} aria-disabled={busy} onClick={() => void run(() => social.invite(id)).then(close)}>
              Einladen
            </Button>
            <Button kind="quiet" data-qa="friend-duel" aria-label={`Herausfordern: ${name}`} aria-disabled={busy} title="Eins gegen eins an einem eigenen Tisch" onClick={() => void run(() => social.invite(id, { duel: true })).then(close)}>
              Herausfordern
            </Button>
          </>
        )}
        <Button kind="text" size="s" className="pw-remove" data-qa="friend-remove" onClick={() => setStep('remove')}>
          Freund entfernen
        </Button>
      </>
    );
  }
  return (
    <div className="pw-foot">
      {problem ? <Note>{problem}</Note> : said && <p>{said}</p>}
      {buttons && <div className="ui-actions">{buttons}</div>}
    </div>
  );
}
