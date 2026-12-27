import Icon from '../ui/Icon';

interface Props {
  text: string;
  /** The table stands still because something has to be put right, not for a break. */
  alert?: boolean;
  /** Phone held upright: its status line is too short for a whole sentence, so it stands in the dock, as the lost connection does. */
  dock?: boolean;
}

/** The table stands still: a small sign at the place of the status line, the one spot that no card and no bet ever takes. */
export default function PauseSign({ text, alert = false, dock = false }: Props) {
  if (dock) return <p className="m-dock-line" role={alert ? 'alert' : 'status'}>{text}</p>;
  return (
    <p className="hud-pause" role={alert ? 'alert' : 'status'}>
      <Icon name={alert ? 'pause' : 'pizza'} size={16} />
      {text}
    </p>
  );
}
