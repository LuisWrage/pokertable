import { useRasterAsset } from '../../hooks/useRasterAsset';

export default function Emblem({ size = 96 }: { size?: number }) {
  const url = useRasterAsset('emblem');
  if (url) return <img src={url} width={size} height={size} alt="Poker Club Wappen" className="emblem-img" draggable={false} />;
  return (
    <div className="emblem-css" style={{ width: size, height: size, fontSize: size * 0.34 }} aria-label="Poker Club Wappen" role="img">
      <span>PC</span>
    </div>
  );
}
