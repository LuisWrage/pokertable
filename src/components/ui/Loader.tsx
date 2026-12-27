import type { ReactNode } from 'react';
import Rim from './Rim';

/** Something is on its way: the rolling rim and one sentence that says what. */
export default function Loader({ children, inline, className }: { children: ReactNode; inline?: boolean; className?: string }) {
  return (
    <p className={`${className ? `${className} ` : ''}ui-loader${inline ? ' is-inline' : ''}`} role="status">
      <Rim size={inline ? 24 : 56} />
      <span>{children}</span>
    </p>
  );
}
