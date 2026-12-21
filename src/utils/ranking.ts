/** Place of row `i` in a list sorted by stack: equal stacks share a place (1, 1, 3). */
export function placeOf(rows: ReadonlyArray<{ stack: number }>, i: number): number {
  const mine = rows[i]?.stack ?? 0;
  return 1 + rows.filter((r) => r.stack > mine).length;
}
