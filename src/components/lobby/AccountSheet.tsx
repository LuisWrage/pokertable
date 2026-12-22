import { useEffect, useState } from 'react';
import {
  clearReturned,
  deleteAccount,
  signInWith,
  signOut,
  useAccount,
  type ProviderId,
  type ReturnResult,
} from '../../account/accountStore';
import ProviderMark from './ProviderMark';

const PROVIDER_NAME: Record<ProviderId, string> = { google: 'Google', discord: 'Discord' };

/** One line after coming back from Google / Discord. */
const RETURN_LINE: Record<ReturnResult, string> = {
  neu: 'Konto angelegt. Name und Look von diesem Gerät sind jetzt darin.',
  angemeldet: 'Angemeldet. Name und Look kommen jetzt aus deinem Konto.',
  verbunden: 'Verbunden. Du kannst dich jetzt mit beiden Wegen anmelden.',
  abgebrochen: 'Anmeldung abgebrochen. Du spielst weiter als Gast.',
  vergeben: 'Dieser Login gehört schon zu einem anderen Konto.',
  fehler: 'Das hat nicht geklappt. Bitte versuch es noch einmal.',
  aus: 'Diese Anmeldung ist gerade nicht verfügbar.',
  abgemeldet: 'Du bist nicht mehr angemeldet. Bitte zuerst anmelden.',
};

const PrivacyLink = () => <a className="lc-account-privacy" href="/datenschutz" data-qa="privacy">Datenschutz</a>;

const joinNames = (ps: ProviderId[]) => ps.map((p) => PROVIDER_NAME[p]).join(' und ');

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

  if (status === 'loading') return null;

  if (status === 'off' || status === 'unreachable') {
    return (
      <section className="lc-sheet lc-account" data-qa="account-sheet" data-status={status}>
        <header className="lc-sheet-head">
          <div className="lc-sheet-heading">
            <h2 className="lc-sheet-title">Konto</h2>
            <p className="lc-sheet-sub" role="status">
              {status === 'off'
                ? 'Konten kommen bald. Bis dahin bleiben Name und Look auf diesem Gerät.'
                : 'Dein Konto ist gerade nicht erreichbar. Du kannst trotzdem spielen; was du hier änderst, reichen wir nach.'}
            </p>
          </div>
        </header>
      </section>
    );
  }

  if (status === 'guest' || !account) {
    return (
      <section className="lc-sheet lc-account" data-qa="account-sheet" data-status="guest">
        <header className="lc-sheet-head">
          <div className="lc-sheet-heading">
            <h2 className="lc-sheet-title">Konto</h2>
            <p className="lc-sheet-sub">
              Mit einem Konto spielst du auf jedem Gerät mit deinem Namen und deinem Look. Was du hier als Gast eingestellt
              hast, kommt beim ersten Anmelden mit.
            </p>
          </div>
        </header>
        {line && <p className="lc-account-line" role="status" data-qa="account-line">{line}</p>}
        <div className="lc-account-actions">
          {providers.map((p) => (
            <button key={p} type="button" className={`lc-signin is-${p}`} onClick={() => signInWith(p)} data-qa={`signin-${p}`}>
              <ProviderMark provider={p} />
              Mit {PROVIDER_NAME[p]} anmelden
            </button>
          ))}
          {providers.length === 0 && <p className="lc-sheet-sub">Gerade ist keine Anmeldung eingerichtet.</p>}
        </div>
        <p className="lc-account-fine">
          Wir bekommen von {joinNames(providers.length ? providers : ['google', 'discord'])} nur eine Kennung und deinen
          Anzeigenamen, keine E-Mail und keine Kontakte. <PrivacyLink />
        </p>
      </section>
    );
  }

  const missing = providers.filter((p) => !account.logins.includes(p));
  return (
    <section className="lc-sheet lc-account" data-qa="account-sheet" data-status="signed-in">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{account.name}</h2>
          <p className="lc-sheet-sub">Angemeldet mit {joinNames(account.logins)}. Name und Look gelten auf allen deinen Geräten.</p>
        </div>
      </header>
      {line && <p className="lc-account-line" role="status" data-qa="account-line">{line}</p>}
      <div className="lc-account-rows">
        {missing.map((p) => (
          <div className="lc-account-row" key={p}>
            <span>{PROVIDER_NAME[p]} als zweiten Weg verbinden</span>
            <button type="button" className="lc-ghost" onClick={() => signInWith(p, true)} data-qa={`link-${p}`}>
              Verbinden
            </button>
          </div>
        ))}
        <div className="lc-account-row">
          <span>Auf diesem Gerät abmelden</span>
          <button type="button" className="lc-ghost" disabled={busy} onClick={() => void signOut().then(outcome('Abgemeldet. Du spielst als Gast weiter.'))} data-qa="signout">
            Abmelden
          </button>
        </div>
        <div className="lc-account-row">
          <span>{confirmDelete ? 'Konto und alle Anmeldungen endgültig löschen?' : 'Konto löschen'}</span>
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
