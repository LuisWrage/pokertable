import { OPENS_PLAYER } from './playerContext';

interface Props {
  name: string;
  className: string;
  /** Missing: a plain name. Otherwise the whole row around it is the button. */
  onOpen?: (from: Element) => void;
}

/** A name in a ranking or a list that leads to the player's window. */
export default function PlayerName({ name, className, onOpen }: Props) {
  if (!onOpen) return <span className={className}>{name}</span>;
  return (
    <button type="button" className={`${className} player-name`} aria-haspopup="dialog" title={`${name} ansehen`} {...OPENS_PLAYER} onClick={(e) => onOpen(e.currentTarget)}>
      {name}
    </button>
  );
}
