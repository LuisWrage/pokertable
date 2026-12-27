import { useMemo } from 'react';
import { encode } from 'uqr';
import { roomUrl } from '../../hooks/useRoute';
import Dialog from '../ui/Dialog';

/** The link to this table for the camera of whoever stands beside you. */
export default function QrWindow({ code, onClose }: { code: string; onClose: () => void }) {
  const { size, data } = useMemo(() => encode(roomUrl(code), { ecc: 'M', border: 0 }), [code]);
  const dots = data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  return (
    <Dialog open closable onClose={onClose} className="invite-qr" title="Scannen und mitspielen">
      <svg className="invite-qr-code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR-Code" shapeRendering="crispEdges" data-qa="qr-code">
        <path d={dots} />
      </svg>
      <p>
        Mit der Kamera scannen und direkt am Tisch <span className="invite-qr-room num">{code}</span> landen.
      </p>
    </Dialog>
  );
}
