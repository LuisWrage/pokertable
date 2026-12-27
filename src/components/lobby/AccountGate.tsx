import type { ReactNode } from 'react';
import { useAccount } from '../../account/accountStore';
import type { CardCode } from '../../../shared/types/protocol';
import { buildStackPile, tableChips } from '../../utils/chipBreakdown';
import CardFace from '../common/CardFace';
import ChipStack from '../table/ChipStack';
import SignIn from './SignIn';

interface Props {
  title: string;
  /** What an account brings here, in one sentence. */
  text: string;
  qa: string;
  className?: string;
  /** Below the title of a view that has one of its own. */
  below?: boolean;
  /** Between the sentence and the way in: a list, or how the last try ended. */
  children?: ReactNode;
}

const DEALT: readonly CardCode[] = ['AS', 'KH'];
const PILE = buildStackPile(1625, tableChips(5, 10), 2);

/**
 * A place that needs an account, the same everywhere: a free stool with cards and chips already in front of it, what an
 * account brings, and the way in. Where the table itself stands beside it, that is the picture.
 */
export default function AccountGate({ title, text, qa, className, below, children }: Props) {
  const { providers } = useAccount();
  const Title = below ? 'h2' : 'h1';
  return (
    <section className={`${className ? `${className} ` : ''}lc-gate`} data-qa={qa} aria-labelledby={`${qa}-title`}>
      <span className="lc-gate-place" aria-hidden="true">
        <span className="lc-gate-stool seat-empty" />
        {DEALT.map((code) => (
          <CardFace key={code} code={code} className="lc-gate-card" width={60} height={84} alt="" />
        ))}
        <span className="lc-gate-chips at-chips">
          <ChipStack variant="playerStack" columns={PILE} />
        </span>
      </span>
      <Title className="lc-gate-title" id={`${qa}-title`}>
        {title}
      </Title>
      <p className="lc-gate-text">{text}</p>
      {children}
      <SignIn providers={providers} />
    </section>
  );
}
