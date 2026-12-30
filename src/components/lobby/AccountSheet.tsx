import { useEffect, useState } from 'react';
import {
  checkAccount,
  clearReturned,
  deleteAccount,
  signInWith,
  signOut,
  useAccount,
  type ReturnResult,
} from '../../account/accountStore';
import AccountGate from './AccountGate';
import PushSwitches from './PushSwitches';
import { PrivacyLink, PROVIDER_NAME, providerNames } from './SignIn';

/** One line after coming back from Google / Discord. */
const RETURN_LINE: Record<ReturnResult, string> = {
  neu: 'Konto angelegt. Name und Look von diesem Gerät sind jetzt darin.',
  angemeldet: 'Angemeldet. Name und Look kommen jetzt aus deinem Konto.',
  verbunden: 'Verbunden. Du kannst dich jetzt auch damit anmelden.',
  abgebrochen: 'Anmeldung abgebrochen. Du spielst weiter als Gast.',
  vergeben: 'Dieser Login gehört schon zu einem anderen Konto.',
  fehler: 'Das hat nicht geklappt. Bitte versuch es noch einmal.',
  aus: 'Diese Anmeldung ist gerade nicht verfügbar.',
  abgemeldet: 'Du bist nicht mehr angemeldet. Bitte zuerst anmelden.',
};

/**
 * "Konto" reading view, opened from the name in the top line. Same editorial sheet as Rangliste and Shop: type and
 * hairlines in front of the dimmed room, no card.
 */
export default function AccountSheet() {
  const { status, account, providers, returned, busy } = useAccount();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [line, setLine] = useState<string | null>(returned ? RETURN_LINE[returned] : null);

  const outcome = (done: string) => (ok: boolean) => setLine(ok ? done : RETURN_LINE.fehler);

  useEffect(() => {
    if (!returned) return;
    setLine(RETURN_LINE[returned]);
    clearReturned();
  }, [returned]);

  if (status === 'loading' || status === 'off' || status === 'unreachable') {
    return (
      <section className="lc-sheet lc-account" data-qa="account-sheet" data-status={status}>
        <header className="lc-sheet-head">
          <div className="lc-sheet-heading">
            <h2 className="lc-sheet-title">Konto</h2>
            <p className="lc-sheet-sub" role="status">
              {status === 'loading'
                ? 'Wird geladen'
                : status === 'off'
                  ? 'Konten kommen bald. Bis dahin bleiben Name und Look auf diesem Gerät.'
                  : 'Dein Konto ist gerade nicht erreichbar. Du kannst trotzdem spielen; was du hier änderst, reichen wir nach.'}
            </p>
          </div>
        </header>
        {status === 'unreachable' && (
          <div className="lc-account-actions">
            <button type="button" className="lc-ghost" data-qa="account-retry" onClick={() => void checkAccount()}>
              Erneut versuchen
            </button>
          </div>
        )}
      </section>
    );
  }

  if (status === 'guest' || !account) {
    return (
      <AccountGate
        qa="account-sheet"
        title="Konto"
        text="Mit einem Konto spielst du auf jedem Gerät mit deinem Namen und deinem Look. Was du hier als Gast eingestellt hast, kommt beim ersten Anmelden mit."
        line={line}
      />
    );
  }

  const missing = providers.filter((p) => !account.logins.includes(p));
  return (
    <section className="lc-sheet lc-account" data-qa="account-sheet" data-status="signed-in">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{account.name}</h2>
          <p className="lc-sheet-sub">Angemeldet mit {providerNames(account.logins)}. Name und Look gelten auf allen deinen Geräten.</p>
        </div>
      </header>
      {line && <p className="lc-account-line" role="status" data-qa="account-line">{line}</p>}
      <PushSwitches />
      <div className="lc-account-rows">
        {missing.map((p) => (
          <div className="lc-account-row" key={p}>
            <span>{PROVIDER_NAME[p]}</span>
            <button type="button" className="lc-ghost" onClick={() => signInWith(p, true)} data-qa={`link-${p}`}>
              Verbinden
            </button>
          </div>
        ))}
        <div className="lc-account-row">
          <span>Dieses Gerät</span>
          <button type="button" className="lc-ghost" disabled={busy} onClick={() => void signOut().then(outcome('Abgemeldet. Du spielst als Gast weiter.'))} data-qa="signout">
            Abmelden
          </button>
        </div>
        <div className="lc-account-row">
          <span>{confirmDelete ? 'Konto und alle Anmeldungen endgültig löschen?' : 'Dein Konto'}</span>
          {confirmDelete ? (
            <span className="lc-account-confirm">
              <button type="button" className="lc-ghost" onClick={() => setConfirmDelete(false)}>
                Behalten
              </button>
              <button
                type="button"
                className="lc-ghost is-danger"
                disabled={busy}
                data-qa="delete-confirm"
                onClick={() => void deleteAccount().then(outcome('Konto gelöscht. Du spielst als Gast weiter.'))}
              >
                Löschen
              </button>
            </span>
          ) : (
            <button type="button" className="lc-ghost" onClick={() => setConfirmDelete(true)} data-qa="delete">
              Löschen
            </button>
          )}
        </div>
      </div>
      <p className="lc-account-fine is-plain"><PrivacyLink /></p>
    </section>
  );
}
