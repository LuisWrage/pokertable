import { site } from '#platform/server';
import { signInWith, type ProviderId } from '../../account/accountStore';
import Note from '../ui/Note';
import ProviderMark from './ProviderMark';

export const PROVIDER_NAME: Record<ProviderId, string> = { apple: 'Apple', google: 'Google', discord: 'Discord' };
export const joinNames = (ps: ProviderId[]) => ps.map((p) => PROVIDER_NAME[p]).join(' und ');

export const PrivacyLink = () => <a className="lc-account-privacy" href={`${site()}/datenschutz`} data-qa="privacy">Datenschutz</a>;

/** The sign-in buttons and what the club learns through them. */
export default function SignIn({ providers }: { providers: ProviderId[] }) {
  if (!providers.length) return <Note tone="info">Gerade ist keine Anmeldung eingerichtet. Als Gast spielst du weiter wie bisher.</Note>;
  return (
    <div className="lc-account-ways">
      <div className="lc-account-actions">
        {providers.map((p) => (
          <button key={p} type="button" className={`lc-signin is-${p}`} onClick={() => signInWith(p)} data-qa={`signin-${p}`}>
            <span className="lc-signin-lid">
              <ProviderMark provider={p} />
              Mit {PROVIDER_NAME[p]} anmelden
            </span>
          </button>
        ))}
      </div>
      <p className="lc-account-fine">
        Wir bekommen von {joinNames(providers)} nur eine Kennung und deinen Anzeigenamen, keine E-Mail und keine Kontakte. <PrivacyLink />
      </p>
    </div>
  );
}
