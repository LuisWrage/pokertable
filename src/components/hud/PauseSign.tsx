import Icon from '../ui/Icon';

/** The host has stopped the game for a moment: a small sign on the cloth. */
export default function PauseSign({ text }: { text: string }) {
  return (
    <p className="hud-pause" role="status">
      <Icon name="pizza" size={20} />
      {text}
    </p>
  );
}
