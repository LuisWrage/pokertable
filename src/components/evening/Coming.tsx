import type { ReactNode } from 'react';
import type { PlannedEvening } from '../../../shared/evening/types';
import Avatar from '../ui/Avatar';

const SHOWN = 4;

/** Who has said yes, as a row of chips, and the words beside it. */
export default function Coming({ coming, title, children }: Pick<PlannedEvening, 'coming'> & { title: ReactNode; children?: ReactNode }) {
  const more = coming.length - SHOWN;
  return (
    <div className="evening-coming">
      {coming.length > 0 && (
        <span className="evening-people" aria-hidden="true">
          {coming.slice(0, SHOWN).map((name) => <Avatar key={name} name={name} />)}
          {more > 0 && <span className="evening-people-more num">+{more}</span>}
        </span>
      )}
      <div>
        <p className="evening-line" role="status">{title}</p>
        {children && <p className="evening-note">{children}</p>}
      </div>
    </div>
  );
}
