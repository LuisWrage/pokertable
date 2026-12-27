import type { CSSProperties } from 'react';
/** Six inlays on a circle of radius 9: 56.55 around, one inlay every 9.42. */
const INLAYS = '4 5.425';

/**
 * The rim of a chip with its six inlays, rolling: something is on its way. `flat` is the small one inside a line of
 * text, drawn in the colour of the text; the other one is a real chip with an edge below.
 */
export default function Rim({ size = 48, flat = false }: { size?: number; flat?: boolean }) {
  return (
    <span className={`ui-rim${flat ? ' is-flat' : ''}`} style={{ '--rim': `${size}px` } as CSSProperties} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="ui-rim-chip" focusable="false">
        <circle className="ui-rim-ring" cx="12" cy="12" r="9" />
        <circle className="ui-rim-inlays" cx="12" cy="12" r="9" strokeDasharray={INLAYS} />
      </svg>
    </span>
  );
}
