import { useResolvedImage } from '../../hooks/useRasterAsset';

interface Props {
  src: string;
  fallback: string;
  label: string;
  className?: string;
}

/**
 * Emoji sticker. Images are not generated yet: until they exist we render a small
 * labelled hairline token (never an OS emoji).
 */
export default function Sticker({ src, fallback, label, className }: Props) {
  const url = useResolvedImage([src, fallback]);
  if (url) return <img className={`sticker-img ${className ?? ''}`} src={url} alt={label} draggable={false} />;
  return (
    <span className={`sticker-token ${className ?? ''}`} role="img" aria-label={label}>
      {label}
    </span>
  );
}
