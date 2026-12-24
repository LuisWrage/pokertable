import { useAccount } from '../../account/accountStore';
import { LineIcon } from '../competitive/CompIcon';
import SignIn from './SignIn';

interface Props {
  title: string;
  text: string;
  qa: string;
}

/** A place that needs an account: the room stays visible in the dark, in front of it stands what is missing. */
export default function AccountGate({ title, text, qa }: Props) {
  const { providers } = useAccount();
  return (
    <section className="lc-gate" data-qa={qa} aria-labelledby="lc-gate-title">
      <LineIcon name="lock" size={28} className="lc-gate-lock" />
      <h2 className="lc-gate-title" id="lc-gate-title">
        {title}
      </h2>
      <p className="lc-gate-text">{text}</p>
      <SignIn providers={providers} />
    </section>
  );
}
