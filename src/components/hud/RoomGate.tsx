import { useRef, type ReactNode } from 'react';
import { tableArt } from '../../../shared/cosmetics/loadout';
import { minStageH, portraitGeometry } from '../../config/mobileSeatAnchors';
import { useTableLayoutMode } from '../../hooks/useMobileLayout';
import PortraitTableTop from '../mobile/PortraitTableTop';
import { useStageFit } from '../mobile/portraitStage';
import { TABLE_FRAME } from '../table/layout';

/** Most tables have six seats; with more the oval changes by a few pixels only. */
const SEATS = 6;

interface Props {
  /** A message, written on the free cloth; beside a table that is too low for it. */
  children?: ReactNode;
  /** A window in front of the table. */
  dialog?: ReactNode;
}

/**
 * The room before its table has answered: the bare table lies where the real one will lie, so stools and cards only
 * join it (`data-bare` tells the two apart). Loading, password, no answer and a closed table all speak from here.
 */
export default function RoomGate({ children, dialog }: Props) {
  const mode = useTableLayoutMode(9);
  const front = dialog && <div className="hud-center-note">{dialog}</div>;
  if (mode === 'portrait') {
    return (
      <div className="m-room" data-layout="portrait">
        <div className="m-floor" data-room-floor aria-hidden />
        <div className="m-hud" />
        <main className="m-table-zone" data-room-table>
          <PortraitTable>{children}</PortraitTable>
        </main>
        <div className="m-dock-zone" />
        {front}
      </div>
    );
  }
  const column = mode === 'landscape' || mode === 'column';
  return (
    <div className={`hud-room${column ? ' is-column' : ''}${mode === 'landscape' ? ' is-mobile-landscape' : ''}`} data-layout={mode}>
      <div className="kyoto-viewport kyoto-viewport--live" data-room-floor>
        <div className="kyoto-stage" data-room-table data-bare>
          <div className="kyoto-table-wrap" style={{ left: `${TABLE_FRAME.centerX}%`, top: `${TABLE_FRAME.centerY}%`, width: `${TABLE_FRAME.widthPct}%` }}>
            <img className="kyoto-table-img" src={tableArt(undefined).full} alt="" draggable={false} />
            {mode !== 'landscape' && <div className="table-word">{children}</div>}
          </div>
        </div>
      </div>
      {mode === 'landscape' && <div className="table-aside">{children}</div>}
      {front}
    </div>
  );
}

function PortraitTable({ children }: { children?: ReactNode }) {
  const zone = useRef<HTMLDivElement>(null);
  const fit = useStageFit(zone, minStageH(SEATS));
  return (
    <div className="m-stage-fit" ref={zone}>
      <div className="kyoto-stage is-portrait" data-bare style={{ width: `${fit.w}px`, height: `${(fit.w * fit.h) / 100}px` }}>
        <PortraitTableTop table={portraitGeometry(fit.h, SEATS).table}>
          <div className="table-word">{children}</div>
        </PortraitTableTop>
      </div>
    </div>
  );
}
