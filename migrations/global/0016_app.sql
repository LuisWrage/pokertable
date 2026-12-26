-- The iOS app, additive. Its pages are not of this site, so no cookie reaches them: it signs in
-- with a token of the existing table `sessions`, and what stands in for a cookie on the way there is kept here.
-- Only the app reads and writes these tables; sign-in, notifications and deleting an account work on the website without
-- them. Hashes are SHA-256 of a random key that is never stored. No REFERENCES: a worker that does not know these tables
-- yet has to be able to delete an account. `visitor` is 'a:<account>' or 'g:<random id of the device>', as in 0014.

-- One sign-in at Google or Discord that began in the app: valid 10 minutes, used once. `challenge` is the app's (PKCE),
-- `verifier` ours towards the provider. session_hash set = "add this provider to the account of that session".
CREATE TABLE app_sign_ins (
  state_hash BLOB PRIMARY KEY CHECK(length(state_hash) = 32),
  provider TEXT NOT NULL CHECK(provider IN ('google', 'discord')),
  verifier TEXT NOT NULL,
  challenge TEXT NOT NULL,
  session_hash BLOB,
  expires_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX app_sign_ins_expiry ON app_sign_ins(expires_ms);

-- The provider said who it is; the app fetches its session with the code. Valid 2 minutes, used once.
CREATE TABLE app_codes (
  code_hash BLOB PRIMARY KEY CHECK(length(code_hash) = 32),
  challenge TEXT NOT NULL,
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  name TEXT NOT NULL,
  session_hash BLOB,
  expires_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX app_codes_expiry ON app_codes(expires_ms);

-- Stands for a session where no header can be sent: a socket, or the page of a provider. Used once.
CREATE TABLE app_tickets (
  ticket_hash BLOB PRIMARY KEY CHECK(length(ticket_hash) = 32),
  purpose TEXT NOT NULL CHECK(purpose IN ('socket', 'link')),
  session_hash BLOB NOT NULL,
  expires_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX app_tickets_expiry ON app_tickets(expires_ms);
CREATE INDEX app_tickets_session ON app_tickets(session_hash);

-- What Apple has to be shown when an account that signs in with Apple is deleted. Worth nothing without our key.
CREATE TABLE apple_grants (
  subject TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  at_ms INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX apple_grants_account ON apple_grants(account_id);

-- One row per iPhone that allowed notifications, with what it wants to hear about. An account is told only while the
-- session that signed the device in lasts.
CREATE TABLE app_devices (
  token TEXT PRIMARY KEY,
  -- 1: a test build, which Apple reaches through another address.
  sandbox INTEGER NOT NULL CHECK(sandbox IN (0, 1)),
  visitor TEXT NOT NULL,
  session_hash BLOB,
  invites INTEGER NOT NULL,
  evenings INTEGER NOT NULL,
  hands INTEGER NOT NULL,
  at_ms INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX app_devices_visitor ON app_devices(visitor);
CREATE INDEX app_devices_session ON app_devices(session_hash);

-- How this server names itself to Apple's push service. Apple wants the same token for at least 20 minutes and takes none
-- older than an hour, so all instances of the worker share this one.
CREATE TABLE apns_token (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  key_id TEXT NOT NULL,
  token TEXT NOT NULL,
  issued_ms INTEGER NOT NULL
) STRICT;
