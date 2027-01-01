import type { ReactNode } from 'react';
import { useAccount } from '../../account/accountStore';
import SignIn from './SignIn';

interface Props {
  title: string;
  text: string;
  qa: string;
  /** What came of the last sign-in. */
  line?: string | null;
  /** What a guest can do here without an account, above the way in. */
  children?: ReactNode;
}

/** The way in for a guest: "Konto" itself and every page that needs an account look the same. */
export default function AccountGate({ title, text, qa, line, children }: Props) {
  const { providers } = useAccount();
  return (
    <section className="lc-sheet lc-account" data-qa={qa} data-status="guest" aria-label={title}>
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{title}</h2>
          <p className="lc-sheet-sub">{text}</p>
        </div>
      </header>
      <div className="lc-read">
        <div className="lc-read-list">
          {line && <p className="lc-account-line" role="status" data-qa="account-line">{line}</p>}
          {children}
          <SignIn providers={providers} />
        </div>
      </div>
    </section>
  );
}
