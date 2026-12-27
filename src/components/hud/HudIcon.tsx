import Icon, { type IconName } from '../ui/Icon';

export type HudIconName = Extract<
  IconName,
  'sound' | 'sticker' | 'ledger' | 'host' | 'face' | 'close' | 'friends' | 'friend-add' | 'check' | 'share' | 'play' | 'pause' | 'again' | 'trash' | 'clock'
>;

interface Props {
  name: HudIconName;
  off?: boolean;
  /** Any number; the set knows 16, 20 and 24 and takes the nearest. */
  size?: number;
  /** Has no effect: the set has one weight. */
  stroke?: number;
}

/** The icons under their name at the table, handed on to the one set. New places take <Icon> itself. */
export default function HudIcon({ name, off, size = 20 }: Props) {
  return <Icon name={name} off={off} size={size < 18 ? 16 : size < 22 ? 20 : 24} className="hud-icon" />;
}
