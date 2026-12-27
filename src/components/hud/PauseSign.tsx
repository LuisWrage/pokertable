import Icon from '../ui/Icon';

interface Props {
  text: string;
  /** The table stands still because something has to be put right, not for a break. */
  alert?: boolean;
}

/** The table stands still: a small sign at the place of the status line, the one spot that no card and no bet ever takes. */
export default function PauseSign({ text, alert = false }: Props) {
  return (
    <p className="hud-pause" role={alert ? 'alert' : 'status'}>
      <Icon name={alert ? 'pause' : 'pizza'} size={16} />
      {text}
    </p>
  );
}
