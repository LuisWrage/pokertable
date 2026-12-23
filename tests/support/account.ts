/** An account with a session in a test database, and the cookie its browser sends. */
import type { FakeD1 } from './sqlite';

export async function signedInAccount(db: FakeD1, id: string): Promise<string> {
  const token = `token-${id}`;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  addAccount(db, id);
  db.db.prepare('INSERT INTO sessions(token_hash, player_id, issued_ms, expires_ms, revoked_ms) VALUES (?, ?, 1, ?, NULL)').run(hash, id, Date.now() + 1e9);
  return `__Host-pt_session=${token}`;
}

export function addAccount(db: FakeD1, id: string): void {
  db.db.prepare("INSERT INTO players(id, kind, name_key, display_name, created_ms) VALUES (?, 'human', ?, ?, 1)").run(id, `acct:${id}`, id);
  db.db.prepare('INSERT INTO accounts(player_id, linked_ms) VALUES (?, 1)').run(id);
}
