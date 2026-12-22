/** One JSON line per failure, so the Worker logs can be filtered by `evt`. */
export function logFailure(evt: string, err: unknown, fields: Record<string, string | number | null> = {}): void {
  console.error(JSON.stringify({ evt, ...fields, message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' }));
}
