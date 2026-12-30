import { useAccount } from '../../account/accountStore';
import SignIn from './SignIn';

interface Props {
  title: string;
  text: string;
  qa: string;
  /** What came of the last sign-in. */
  line?: string | null;
}

/** The way in for a guest: "Konto" itself and every page that needs an account look the same. */
export default function AccountGate({ title, text, qa, line }: Props) {
  const { providers } = useAccount();
  return (
    <section className="lc-sheet lc-account" data-qa={qa} data-status="guest" aria-label={title}>
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{title}</h2>
          <p className="lc-sheet-sub">{text}</p>
        </div>
      </header>
      {line && <p className="lc-account-line" role="status" data-qa="account-line">{line}</p>}
      <SignIn providers={providers} />
    </section>
  );
}
