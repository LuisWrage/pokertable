import Icon, { type IconName } from '../ui/Icon';

export type CompLineIcon = 'lock' | 'orbit' | 'afk' | 'reload' | 'crown-minimal';

/** The icons under their name in Competitive, handed on to the one set. New places take <Icon> itself. */
export function LineIcon({ name, size = 16, className }: { name: CompLineIcon; size?: number; className?: string }) {
  const shape: IconName = name === 'crown-minimal' ? 'crown' : name;
  return <Icon name={shape} size={size < 18 ? 16 : size < 22 ? 20 : 24} className={className} />;
}

/** Colour emblems (rank-*.svg, tier-*.svg) are drawn as they are. */
export function Emblem({ src, size, alt = '' }: { src: string; size: number; alt?: string }) {
  return <img className="kc-emblem" src={src} width={size} height={size} alt={alt} draggable={false} />;
}
