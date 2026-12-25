import { useMemo, useRef } from 'react';
import { encode } from 'uqr';
import { useDialog } from '../../hooks/useDialog';
import { roomUrl } from '../../hooks/useRoute';

/** The link to this table for the camera of whoever stands beside you. */
export default function QrWindow({ code, onClose }: { code: string; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useDialog(panel, true, onClose);
  const { size, data } = useMemo(() => encode(roomUrl(code), { ecc: 'M', border: 3 }), [code]);
  const dots = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  return (
    <div className="hud-modal-scrim" onClick={onClose}>
      <div className="hud-modal qr-window" role="dialog" aria-modal="true" aria-label="QR-Code zum Tisch" ref={panel} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <svg className="qr-code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR-Code" shapeRendering="crispEdges" data-qa="qr-code">
          <path d={dots} />
        </svg>
        <div className="qr-words">
          <p className="hud-note">Mit der Kamera scannen und direkt am Tisch landen.</p>
          <p className="qr-room">{code}</p>
          <button type="button" className="hud-btn hud-btn--quiet" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}
