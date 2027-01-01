import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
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
import { MAX_PLAYER_NAME } from './lobbyState';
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

interface Props {
  /** The player's name, empty before the first one. */
  name: string;
  /** Receives the raw edit; the lobby cleans it and saves it for Casual and Competitive at once. */
  onCommitName: (raw: string) => void;
  /** Something needs the name ("Platz nehmen"): the field takes the focus. */
  asksName: boolean;
}

/**
 * "Dein Name": the one place where it is changed, for guests and accounts alike. Enter or leaving the field saves,
 * Escape takes the edit back, an empty one counts as that too.
 */
function NameLine({ name, onCommitName, asksName }: Props) {
  /** What is being typed, null while the field shows the saved name. */
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const takenBack = useRef(false);

  useEffect(() => {
    if (asksName) field.current?.focus();
  }, [asksName]);

  const leave = () => {
    if (!takenBack.current && draft !== null) onCommitName(draft);
    takenBack.current = false;
    setDraft(null);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    takenBack.current = e.key === 'Escape';
    e.currentTarget.blur();
  };

  return (
    <div className="lc-account-rows lc-account-you">
      <label className="lc-account-row lc-account-name">
        <span>Dein Name</span>
        <input
          ref={field}
          className="lc-set-input"
          type="text"
          value={draft ?? name}
          maxLength={MAX_PLAYER_NAME}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={leave}
          onKeyDown={onKey}
          placeholder="Wie heißt du?"
          spellCheck={false}
          enterKeyHint="done"
          autoCapitalize="words"
          autoComplete="nickname"
          data-qa="name-edit"
        />
      </label>
    </div>
  );
}

/**
 * "Konto", opened from the player's chip in the top line. Built like the other pages that are read: the head in front of
 * the stone, lines and hairlines on the ground of the menu.
 */
export default function AccountSheet(props: Props) {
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
        <div className="lc-read">
          <div className="lc-read-list">
            <NameLine {...props} />
            {status === 'unreachable' && (
              <div className="lc-account-actions">
                <button type="button" className="lc-ghost" data-qa="account-retry" onClick={() => void checkAccount()}>
                  Erneut versuchen
                </button>
              </div>
            )}
          </div>
        </div>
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
      >
        <NameLine {...props} />
      </AccountGate>
    );
  }

  const missing = providers.filter((p) => !account.logins.includes(p));
  return (
    <section className="lc-sheet lc-account" data-qa="account-sheet" data-status="signed-in">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">Konto</h2>
          <p className="lc-sheet-sub">Angemeldet mit {providerNames(account.logins)}. Name und Look gelten auf allen deinen Geräten.</p>
        </div>
      </header>
      <div className="lc-read">
        <div className="lc-read-list">
          {line && <p className="lc-account-line" role="status" data-qa="account-line">{line}</p>}
          <NameLine {...props} />
          <PushSwitches />
          <div className="lc-account-rows">
            {missing.map((p) => (
              <div className="lc-account-row" key={p}>
                <span>{PROVIDER_NAME[p]}</span>
                <button type="button" className="lc-ghost is-small" onClick={() => signInWith(p, true)} data-qa={`link-${p}`}>
                  Verbinden
                </button>
              </div>
            ))}
            <div className="lc-account-row">
              <span>Dieses Gerät</span>
              <button type="button" className="lc-ghost is-small" disabled={busy} onClick={() => void signOut().then(outcome('Abgemeldet. Du spielst als Gast weiter.'))} data-qa="signout">
                Abmelden
              </button>
            </div>
            <div className="lc-account-row">
              <span>{confirmDelete ? 'Konto und alle Anmeldungen endgültig löschen?' : 'Dein Konto'}</span>
              {confirmDelete ? (
                <span className="lc-account-confirm">
                  <button type="button" className="lc-ghost is-small" onClick={() => setConfirmDelete(false)}>
                    Behalten
                  </button>
                  <button
                    type="button"
                    className="lc-ghost is-small is-danger"
                    disabled={busy}
                    data-qa="delete-confirm"
                    onClick={() => void deleteAccount().then(outcome('Konto gelöscht. Du spielst als Gast weiter.'))}
                  >
                    Löschen
                  </button>
                </span>
              ) : (
                <button type="button" className="lc-ghost is-small" onClick={() => setConfirmDelete(true)} data-qa="delete">
                  Löschen
                </button>
              )}
            </div>
          </div>
          <p className="lc-account-fine is-plain"><PrivacyLink /></p>
        </div>
      </div>
    </section>
  );
}
