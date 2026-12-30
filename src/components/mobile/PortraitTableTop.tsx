import type { ReactNode } from 'react';
import { fineSrcSet, type TableSkinId } from '../../../shared/cosmetics/loadout';
import { TABLE_CORNER, type PortraitGeometry } from '../../config/mobileSeatAnchors';
import { useTableArt } from '../../hooks/useTableArt';

interface Props {
  table: PortraitGeometry['table'];
  skin?: TableSkinId;
  children?: ReactNode;
}

/** The desktop table on its long axis: upper cap, straight run (as long as the oval needs), lower cap. */
export default function PortraitTableTop({ table: t, skin, children }: Props) {
  const { art, onError } = useTableArt(skin);
  const height = t.bottom - t.top;
  return (
    <div
      className={`m-table${skin ? ' has-skin' : ''}`}
      style={{ left: `${t.left}cqw`, top: `${t.top}cqw`, width: `${t.right - t.left}cqw`, height: `${height}cqw`, borderRadius: `${TABLE_CORNER.rx}cqw` }}
    >
      <img className="m-table-piece is-mid" src={art.mid} srcSet={fineSrcSet(art.mid)} onError={onError} alt="" draggable={false} style={{ top: `calc(${TABLE_CORNER.ry}cqw - 2px)`, height: `calc(${height - 2 * TABLE_CORNER.ry}cqw + 4px)` }} />
      <img className="m-table-piece is-top" src={art.top} srcSet={fineSrcSet(art.top)} onError={onError} alt="" draggable={false} style={{ height: `${TABLE_CORNER.ry}cqw` }} />
      <img className="m-table-piece is-bottom" src={art.bottom} srcSet={fineSrcSet(art.bottom)} onError={onError} alt="" draggable={false} style={{ height: `${TABLE_CORNER.ry}cqw` }} />
      <span className="m-table-light" />
      {children}
    </div>
  );
}
