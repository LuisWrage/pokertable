import { useAccount } from '../../account/accountStore';
import Icon from '../ui/Icon';
import SignIn from './SignIn';

interface Props {
  title: string;
  text: string;
  qa: string;
  className?: string;
}

/** A place that needs an account: what is missing, why, and the way in. */
export default function AccountGate({ title, text, qa, className }: Props) {
  const { providers } = useAccount();
  return (
    <section className={`${className ? `${className} ` : ''}lc-gate`} data-qa={qa} aria-labelledby="lc-gate-title">
      <Icon name="lock" size={24} />
      <h2 className="lc-gate-title" id="lc-gate-title">
        {title}
      </h2>
      <p className="lc-gate-text">{text}</p>
      <SignIn providers={providers} />
    </section>
  );
}
