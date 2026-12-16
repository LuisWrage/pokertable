/** The five competitive line icons (/assets/ui/icons/*.svg), tinted with currentColor through a CSS mask. */
export type CompLineIcon = 'lock' | 'orbit' | 'afk' | 'reload' | 'crown-minimal';

export function LineIcon({ name, size = 14, className }: { name: CompLineIcon; size?: number; className?: string }) {
  return (
    <span
      className={`kc-line-icon kc-line-icon--${name}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
      aria-hidden
    />
  );
}

/** Colour emblems (rank-*.svg, tier-*.svg) are drawn as they are. */
export function Emblem({ src, size, alt = '' }: { src: string; size: number; alt?: string }) {
  return <img className="kc-emblem" src={src} width={size} height={size} alt={alt} draggable={false} />;
}
