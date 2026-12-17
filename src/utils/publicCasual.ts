export function isPublicCasual(code: string): boolean {
  return /^CASUAL-[A-Z0-9]{8}$/.test(code);
}

/** Watching consumes no chair. The room serializes actual joins against current occupancy. */
export async function watchCasual(exclude?: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch('/api/match/watch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exclude }), signal,
  });
  if (res.status === 429) throw Error('Bitte warte kurz vor dem nächsten Wechsel.');
  if (!res.ok) throw Error('Gerade ist kein Tisch verfügbar.');
  const { roomCode } = await res.json() as {roomCode?: unknown};
  if (typeof roomCode !== 'string' || !isPublicCasual(roomCode) || roomCode === exclude) throw Error('Kein weiterer Tisch verfügbar.');
  return roomCode;
}
