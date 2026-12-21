-- Player accounts with Google / Discord sign-in (decision luis 21.12.2026), additive.
-- An account is the existing pair players(kind 'human') + accounts from 0001; sign-ins use identities (0001) and
-- the session cookie the existing sessions table (SHA-256 of the token, never the token itself).
-- Account players use name_key 'acct:<id>' like ledger guests use 'id:<pid>': names are not reserved yet.
-- The slot table `loadout` (0003) stays for later purchases; it needs seeded items, which do not exist yet.

-- identities allowed only apple/google/email. It has never been written by any code (accounts did not exist),
-- so it is rebuilt with 'discord' added; the copy keeps any row should one exist.
CREATE TABLE identities_v2 (
  provider TEXT NOT NULL CHECK(provider IN ('apple','google','email','discord')),
  subject_key TEXT NOT NULL, account_id TEXT NOT NULL REFERENCES accounts, verified_ms INTEGER NOT NULL,
  PRIMARY KEY(provider,subject_key)
) STRICT;
INSERT INTO identities_v2 SELECT provider, subject_key, account_id, verified_ms FROM identities;
DROP INDEX account_identities;
DROP TABLE identities;
ALTER TABLE identities_v2 RENAME TO identities;
CREATE INDEX account_identities ON identities(account_id);

-- One pending sign-in per browser: `id` is the OAuth state (also in a short-lived HttpOnly cookie), `verifier` the
-- PKCE secret. account_id set = "connect this provider to the signed-in account". Valid 10 minutes, used once.
CREATE TABLE oauth_states (
  id TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider IN ('google','discord')),
  verifier TEXT NOT NULL, account_id TEXT REFERENCES accounts,
  created_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL, CHECK(expires_ms > created_ms)
) STRICT;
CREATE INDEX oauth_states_expiry ON oauth_states(expires_ms);

-- Every device guest id (localStorage kyoto_match_player / competitive profile id) that was moved into an account.
-- A guest id belongs to one account only (first one wins). `snapshot` keeps what that device had stored as a guest
-- (name, loadout, competitive profile) as untrusted JSON, so nothing of the guest phase is lost.
CREATE TABLE account_devices (
  guest_id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts,
  kind TEXT NOT NULL CHECK(kind IN ('match','competitive')), snapshot TEXT, linked_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX account_device_list ON account_devices(account_id);

-- What the account wears at the table (src/cosmetics/loadout.ts, sanitized by the server before it is stored).
CREATE TABLE account_loadouts (
  account_id TEXT PRIMARY KEY REFERENCES accounts, loadout TEXT NOT NULL, updated_ms INTEGER NOT NULL
) STRICT;
