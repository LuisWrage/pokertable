/** The torn edge of the washi sheet. The wobble belongs to the place on the sheet, so nothing shimmers while it changes its size. */
const POINTS = 140;
const STEP = 3.2;
const CORNER = 2.6;

const wobble = Array.from({ length: 8 }, (_, side) => {
  let chance = 41 * (side + 1) + 7;
  let value = 0;
  return Array.from({ length: POINTS }, () => {
    chance = (chance * 16807) % 2147483647;
    value = value * 0.72 + (chance / 2147483647 - 0.5) * (side > 3 ? 0.42 : 0.62);
    return value;
  });
});

/** SVG path of a sheet of this size. `fine`: the second, calmer set of edges (seals, inner sheet). */
export function deckle(width: number, height: number, fine = false): string {
  const edge = (length: number, side: number, place: (along: number, out: number) => [number, number]) => {
    const line: [number, number][] = [];
    for (let i = 0; i * STEP < length - CORNER; i++) {
      const along = Math.max(CORNER, i * STEP);
      const calm = Math.max(0, Math.min(1, (along - CORNER) / 9, (length - CORNER - along) / 9));
      line.push(place(along, (wobble[side + (fine ? 4 : 0)]?.[i % POINTS] ?? 0) * calm));
    }
    line.push(place(length - CORNER, 0));
    return line;
  };
  const around = [
    ...edge(width, 0, (a, o) => [a, o]),
    ...edge(height, 1, (a, o) => [width + o, a]),
    ...edge(width, 2, (a, o) => [a, height + o]).reverse(),
    ...edge(height, 3, (a, o) => [o, a]).reverse(),
  ];
  return `M${around.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
}
