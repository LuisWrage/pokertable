import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  checkAccount,
  clearReturned,
  deleteAccount,
  signInWith,
  signOut,
  useAccount,
  type ReturnResult,
} from '../../account/accountStore';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import { useLoadout } from '../../cosmetics/loadoutStore';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import EmptyState from '../ui/EmptyState';
import Icon, { type IconName } from '../ui/Icon';
import Loader from '../ui/Loader';
import Note, { type Tone } from '../ui/Note';
import PushSwitches from './PushSwitches';
import SignIn, { joinNames, PrivacyLink, PROVIDER_NAME } from './SignIn';

interface Line {
  tone: Tone;
  text: string;
}

const NO_ANSWER: Line = { tone: 'bad', text: 'Der Server antwortet nicht. Es hat sich nichts geändert, versuch es gleich noch einmal.' };

/** One line after coming back from Google / Discord. */
const RETURN_LINE: Record<ReturnResult, Line> = {
  neu: { tone: 'good', text: 'Konto angelegt. Name und Look von diesem Gerät sind jetzt darin.' },
  angemeldet: { tone: 'good', text: 'Angemeldet. Name und Look kommen jetzt aus deinem Konto.' },
  verbunden: { tone: 'good', text: 'Verbunden. Du kannst dich jetzt auf beiden Wegen anmelden.' },
  abgebrochen: { tone: 'info', text: 'Anmeldung abgebrochen. Du spielst weiter als Gast.' },
  vergeben: { tone: 'bad', text: 'Dieser Zugang gehört schon zu einem anderen Konto. Verbinde einen anderen.' },
  fehler: { tone: 'bad', text: 'Die Anmeldung kam nicht durch. Versuch es noch einmal.' },
  aus: { tone: 'bad', text: 'Auf diesem Weg klappt das Anmelden gerade nicht. Nimm solange den anderen.' },
  abgemeldet: { tone: 'bad', text: 'Du bist nicht mehr angemeldet. Melde dich zuerst wieder an.' },
};

/** What a guest gets with an account. */
const GAINS: ReadonlyArray<{ icon: IconName; text: string }> = [
  { icon: 'face', text: 'Dein Name und dein Look auf jedem Gerät. Was du als Gast eingestellt hast, kommt mit.' },
  { icon: 'trophy', text: 'Competitive und Challenges: Beides bringt dir Ranking Points, kurz RP, für deine Liga.' },
  { icon: 'friends', text: 'Freunde finden, einladen und ihnen zuschauen.' },
];

/** The view "Konto", opened from the head: signing in, notifications of this device, ways to sign in, deleting. */
export default function AccountSheet() {
  const { status, account, providers, returned, busy } = useAccount();
  const { rim } = useLoadout();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [asking, setAsking] = useState(false);
  const [line, setLine] = useState<Line | null>(returned ? RETURN_LINE[returned] : null);

  const outcome = (done: string) => (ok: boolean) => {
    setConfirmDelete(false);
    setLine(ok ? { tone: 'good', text: done } : NO_ANSWER);
  };

  useEffect(() => {
    if (!returned) return;
    setLine(RETURN_LINE[returned]);
    clearReturned();
  }, [returned]);

  const said = line && (
    <div role="status" data-qa="account-line">
      <Note tone={line.tone}>{line.text}</Note>
    </div>
  );

  if (status === 'loading' || status === 'off' || status === 'unreachable') {
    let content: ReactNode = <Loader>Dein Konto wird geladen</Loader>;
    if (status === 'off') content = <EmptyState mark="seat" title="Hier gibt es gerade keine Konten">Name und Look bleiben auf diesem Gerät.</EmptyState>;
    if (status === 'unreachable') {
      const again = () => {
        setAsking(true);
        void checkAccount().finally(() => setAsking(false));
      };
      content = (
        <EmptyState mark="offline" title="Dein Konto ist gerade nicht erreichbar" action={<Button icon="reload" loading={asking} data-qa="account-again" onClick={again}>Noch einmal</Button>}>
          Spielen kannst du trotzdem. Was du inzwischen änderst, reichen wir nach.
        </EmptyState>
      );
    }
    return (
      <section className="lc-sheet lc-account" data-qa="account-sheet" data-status={status}>
        <h2 className="lc-sheet-title">Konto</h2>
        {content}
      </section>
    );
  }

  if (status === 'guest' || !account) {
    return (
      <section className="lc-sheet lc-account" data-qa="account-sheet" data-status="guest">
        <header className="lc-sheet-head">
          <h2 className="lc-sheet-title">Konto</h2>
          <p className="lc-sheet-sub">Du spielst gerade als Gast. Mit einem Konto bekommst du:</p>
        </header>
        <ul className="lc-account-gains">
          {GAINS.map(({ icon, text }) => (
            <li key={icon}>
              <Icon name={icon} size={24} />
              <span>{text}</span>
            </li>
          ))}
        </ul>
        {said}
        <SignIn providers={providers} />
      </section>
    );
  }

  const missing = providers.filter((p) => !account.logins.includes(p));
  return (
    <section className="lc-sheet lc-account" data-qa="account-sheet" data-status="signed-in">
      <header className="lc-account-head">
        <Avatar name={account.name} rim={stoolSrc(rim)} size={72} />
        <div className="lc-sheet-head">
          <h2 className="lc-sheet-title">{account.name}</h2>
          <p className="lc-sheet-sub">Angemeldet mit {joinNames(account.logins)}. Name und Look gelten auf allen deinen Geräten.</p>
        </div>
      </header>
      {said}
      <PushSwitches />
      <section className="lc-account-group">
        <h3 className="ui-heading">Anmeldung</h3>
        {missing.map((p) => (
          <div className="ui-row" key={p}>
            <span className="ui-row-text">
              <span className="lc-account-what">{PROVIDER_NAME[p]} verbinden</span>
              <span className="ui-row-note">Als zweiter Weg in dasselbe Konto</span>
            </span>
            <Button size="s" onClick={() => signInWith(p, true)} data-qa={`link-${p}`}>
              Verbinden
            </Button>
          </div>
        ))}
        <div className="ui-row">
          <span className="ui-row-text">
            <span className="lc-account-what">Abmelden</span>
            <span className="ui-row-note">Nur auf diesem Gerät</span>
          </span>
          <Button size="s" loading={busy && !confirmDelete} onClick={() => void signOut().then(outcome('Abgemeldet. Du spielst als Gast weiter.'))} data-qa="signout">
            Abmelden
          </Button>
        </div>
        <div className="ui-row">
          <span className="ui-row-text">
            <span className="lc-account-what">Konto löschen</span>
            <span className="ui-row-note">Mit allem, was darin ist</span>
          </span>
          <Button kind="quiet" size="s" onClick={() => setConfirmDelete(true)} data-qa="delete">
            Löschen
          </Button>
        </div>
      </section>
      <p className="lc-account-fine"><PrivacyLink /></p>
      {/* Outside the page, which scrolls and lies below the head: the question darkens all of it. */}
      {createPortal(
        <Dialog
          open={confirmDelete}
          title="Konto endgültig löschen?"
          onClose={() => setConfirmDelete(false)}
          qa="delete-question"
          actions={
            <>
              <Button kind="danger" loading={busy} data-qa="delete-confirm" onClick={() => void deleteAccount().then(outcome('Konto gelöscht. Du spielst als Gast weiter.'))}>
                Endgültig löschen
              </Button>
              <Button kind="main" data-qa="delete-keep" onClick={() => setConfirmDelete(false)}>
                Behalten
              </Button>
            </>
          }
        >
          <p>Name, Look und Ranking Points dieses Kontos sind dann weg, genauso alle Anmeldungen. Das lässt sich nicht zurücknehmen.</p>
        </Dialog>,
        document.body,
      )}
    </section>
  );
}
