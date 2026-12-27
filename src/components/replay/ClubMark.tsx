import type { MouseEvent } from 'react';
import { EMBLEM_SRC } from '../../../shared/config/assets';

interface Props {
  onHome: () => void;
  /** Stands by itself in the corner, where no table is. */
  alone?: boolean;
}

/** Whose page this is, for somebody who came by a link: the mark and the name of the club, and the way to its door. */
export default function ClubMark({ onHome, alone }: Props) {
  const go = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    onHome();
  };
  return (
    <a className={`club-mark${alone ? ' is-alone' : ''}`} href="/" aria-label="Poker Club, zur Startseite" data-qa="club-mark" onClick={go}>
      <img src={EMBLEM_SRC} width={40} height={40} alt="" draggable={false} />
      <span>Poker Club</span>
    </a>
  );
}
