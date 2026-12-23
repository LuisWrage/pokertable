import { useAccount } from '../../account/accountStore';
import SignIn from '../lobby/SignIn';
import { LineIcon } from './CompIcon';

/** Competitive without an account: the stakes stay visible in the dark, in front of them stands what is missing. */
export default function CompetitiveGate() {
  const { providers } = useAccount();
  return (
    <section className="lc-gate" data-qa="competitive-gate" aria-labelledby="lc-gate-title">
      <LineIcon name="lock" size={28} className="lc-gate-lock" />
      <h2 className="lc-gate-title" id="lc-gate-title">
        Für Competitive brauchst du ein Konto
      </h2>
      <p className="lc-gate-text">
        Melde dich an, dann gehören deine Ranking Points zu dir und nicht zu diesem Gerät. Casual spielst du weiter ohne Konto.
      </p>
      <SignIn providers={providers} />
    </section>
  );
}
