interface Props {
  name: string;
  /** Picture of the league rim somebody has earned (`stoolSrc`). Without it a plain chip of ivory. */
  rim?: string;
  /** 32 in a dense list, 40 in a row, 72 at the head of a window. */
  size?: 32 | 40 | 72;
  /** Is there right now. The word for it stands beside it. */
  here?: boolean;
  className?: string;
}

/** A person: a round chip of ivory with the first letter of the name. */
export default function Avatar({ name, rim, size = 40, here, className }: Props) {
  return (
    <span className={`${className ? `${className} ` : ''}ui-avatar is-${size}${rim ? ' has-rim' : ''}${here ? ' is-here' : ''}`} aria-hidden="true">
      {rim && <img src={rim} alt="" draggable={false} />}
      <span className="ui-avatar-letter">{Array.from(name.trim())[0]?.toLocaleUpperCase('de') ?? '?'}</span>
    </span>
  );
}
