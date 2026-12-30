import { site } from '#platform/server';
import { signInWith, type ProviderId } from '../../account/accountStore';
import { listNames } from '../../social/socialWords';
import ProviderMark from './ProviderMark';

export const PROVIDER_NAME: Record<ProviderId, string> = { apple: 'Apple', google: 'Google', discord: 'Discord' };
export const providerNames = (ps: ProviderId[]) => listNames(ps.map((p) => PROVIDER_NAME[p]));

export const PrivacyLink = () => <a className="lc-account-privacy" href={`${site()}/datenschutz`} data-qa="privacy">Datenschutz</a>;

/** The sign-in buttons and what the club learns through them. */
export default function SignIn({ providers }: { providers: ProviderId[] }) {
  return (
    <>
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
        Wir bekommen von {providerNames(providers.length ? providers : ['google', 'discord'])} nur eine Kennung und deinen
        Anzeigenamen, keine E-Mail und keine Kontakte. <PrivacyLink />
      </p>
    </>
  );
}
