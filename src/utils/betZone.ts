/**
 * Hit test for the table's inner betting line (the magnetic drop zone).
 *
 * The line painted into table-topdown.webp is a stadium (a rectangle with two semicircular ends, radius =
 * half its height). For a wide rect this is the ellipse equation generalised: the ends ARE circles, so the
 * test is exact where a plain inscribed ellipse would reject drops that are visibly inside the line near
 * its straight edges. For a square rect it reduces to the circle / ellipse case.
 */
export interface ZoneRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function pointInBetZone(rect: ZoneRect, x: number, y: number): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = Math.abs(x - cx);
  const dy = Math.abs(y - cy);
  if (rect.width <= rect.height) {
    // Degenerate (tall) rect: plain ellipse equation.
    const a = rect.width / 2;
    const b = rect.height / 2;
    return (dx * dx) / (a * a) + (dy * dy) / (b * b) <= 1;
  }
  const r = rect.height / 2;
  const straight = rect.width / 2 - r;
  if (dx <= straight) return dy <= r;
  const ex = dx - straight;
  return ex * ex + dy * dy <= r * r;
}
