/** Colour emblems (rank-*.svg, tier-*.svg) are drawn as they are. */
export function Emblem({ src, size, alt = '' }: { src: string; size: number; alt?: string }) {
  return <img className="kc-emblem" src={src} width={size} height={size} alt={alt} draggable={false} />;
}
