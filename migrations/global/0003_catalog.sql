-- No secrets, raw provider payloads or card numbers. Store signed-event digests only after verification.
CREATE TABLE items (
  id TEXT PRIMARY KEY, category TEXT NOT NULL CHECK(category IN ('emote','throw','deck','frame','background','badge','title'))
) STRICT;
CREATE TABLE catalog_versions (version INTEGER PRIMARY KEY, published_ms INTEGER) STRICT;
CREATE TABLE listings (
  version INTEGER NOT NULL REFERENCES catalog_versions, item_id TEXT NOT NULL REFERENCES items,
  name_de TEXT NOT NULL, rarity TEXT NOT NULL, preview_key TEXT,
  base INTEGER NOT NULL CHECK(base IN (0,1)), pass INTEGER NOT NULL CHECK(pass IN (0,1)),
  daily INTEGER NOT NULL CHECK(daily IN (0,1)), PRIMARY KEY(version,item_id)
) STRICT;
CREATE TABLE products (
  version INTEGER NOT NULL REFERENCES catalog_versions, sku TEXT NOT NULL, item_id TEXT,
  kind TEXT NOT NULL CHECK(kind IN ('pass','permanent')), cents INTEGER NOT NULL CHECK(cents>0),
  currency TEXT NOT NULL CHECK(currency='EUR'), PRIMARY KEY(version,sku),
  CHECK((kind='pass')=(item_id IS NULL)), FOREIGN KEY(version,item_id) REFERENCES listings(version,item_id)
) STRICT;
CREATE TABLE daily_rotation (
  day_utc INTEGER NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3),
  version INTEGER NOT NULL, item_id TEXT NOT NULL, PRIMARY KEY(day_utc,slot), UNIQUE(day_utc,item_id),
  FOREIGN KEY(version,item_id) REFERENCES listings(version,item_id)
) STRICT;
CREATE TRIGGER eligible_daily BEFORE INSERT ON daily_rotation BEGIN
 SELECT RAISE(ABORT,'not eligible for rotation') WHERE NOT EXISTS(
  SELECT 1 FROM listings l JOIN items i ON l.item_id=i.id WHERE l.version=NEW.version AND
  l.item_id=NEW.item_id AND l.daily=1 AND i.category='emote');
END;
CREATE TABLE orders (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts, idempotency_key TEXT NOT NULL,
  total_cents INTEGER NOT NULL CHECK(total_cents>0), currency TEXT NOT NULL CHECK(currency='EUR'),
  created_ms INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','paid','partial_refund','refunded','cancelled','disputed')),
  UNIQUE(account_id,idempotency_key), UNIQUE(id,account_id)
) STRICT;
CREATE INDEX account_orders ON orders(account_id,created_ms);
CREATE TABLE order_lines (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders, version INTEGER NOT NULL, sku TEXT NOT NULL,
  cents INTEGER NOT NULL CHECK(cents>0), UNIQUE(order_id,sku), UNIQUE(id,order_id),
  FOREIGN KEY(version,sku) REFERENCES products(version,sku)
) STRICT;
CREATE TABLE attempts (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders,
  provider TEXT NOT NULL CHECK(provider IN ('stripe','paypal')), merchant TEXT NOT NULL,
  payment_ref TEXT, request_key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','failed','captured','cancelled')),
  created_ms INTEGER NOT NULL, UNIQUE(provider,merchant,payment_ref), UNIQUE(provider,merchant,request_key),
  UNIQUE(id,order_id)
) STRICT;
CREATE INDEX order_attempts ON attempts(order_id);
CREATE TABLE provider_events (
  provider TEXT NOT NULL, merchant TEXT NOT NULL, event_ref TEXT NOT NULL, event_type TEXT NOT NULL,
  payment_ref TEXT NOT NULL, digest TEXT NOT NULL, verified_ms INTEGER NOT NULL, processed_ms INTEGER,
  state TEXT NOT NULL CHECK(state IN ('pending','applied','ignored','review')),
  PRIMARY KEY(provider,merchant,event_ref)
) STRICT;
CREATE INDEX event_queue ON provider_events(state,verified_ms);
CREATE TABLE reversals (
  attempt_id TEXT NOT NULL REFERENCES attempts, reversal_ref TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('refund','chargeback','reinstatement')),
  cents INTEGER NOT NULL CHECK(cents>0), at_ms INTEGER NOT NULL, PRIMARY KEY(attempt_id,reversal_ref)
) STRICT;
-- A successful line is fulfilled once even across provider event IDs or retried attempts.
CREATE TABLE fulfilled (
  line_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, attempt_id TEXT NOT NULL,
  account_id TEXT NOT NULL, granted_ms INTEGER NOT NULL, revoked_ms INTEGER,
  FOREIGN KEY(line_id,order_id) REFERENCES order_lines(id,order_id),
  FOREIGN KEY(attempt_id,order_id) REFERENCES attempts(id,order_id),
  FOREIGN KEY(order_id,account_id) REFERENCES orders(id,account_id), UNIQUE(line_id,account_id)
) STRICT;
CREATE TABLE passes (
  line_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL,
  CHECK(end_ms-start_ms=604800000), FOREIGN KEY(line_id,account_id) REFERENCES fulfilled(line_id,account_id),
  UNIQUE(line_id,account_id)
) STRICT;
CREATE INDEX active_pass ON passes(account_id,start_ms,end_ms);
CREATE TABLE pass_claims (
  line_id TEXT NOT NULL REFERENCES passes, pass_day INTEGER NOT NULL CHECK(pass_day BETWEEN 1 AND 7),
  claimed_ms INTEGER NOT NULL, tokens INTEGER NOT NULL CHECK(tokens>=0), PRIMARY KEY(line_id,pass_day)
) STRICT;
CREATE TABLE pass_milestones (
  account_id TEXT NOT NULL REFERENCES accounts, milestone INTEGER NOT NULL CHECK(milestone>0),
  item_id TEXT NOT NULL REFERENCES items, achieved_ms INTEGER NOT NULL, PRIMARY KEY(account_id,milestone)
) STRICT;
CREATE TABLE season_badges (
  season_id TEXT NOT NULL, pool TEXT NOT NULL CHECK(pool='ranked'), player_id TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES items, awarded_ms INTEGER NOT NULL, PRIMARY KEY(season_id,player_id),
  FOREIGN KEY(season_id,pool,player_id) REFERENCES final_ranks(season_id,pool,player_id)
) STRICT;
-- Source rows coexist. Keys for purchases and passes refer to the paid line.
CREATE TABLE entitlements (
  player_id TEXT NOT NULL REFERENCES players, item_id TEXT NOT NULL REFERENCES items,
  source TEXT NOT NULL CHECK(source IN ('purchase','pass','daily','milestone','season','simulation','earned')),
  source_key TEXT NOT NULL, line_id TEXT, from_ms INTEGER NOT NULL, until_ms INTEGER, revoked_ms INTEGER,
  CHECK(until_ms IS NULL OR until_ms>from_ms),
  CHECK((source IN ('purchase','pass'))=(line_id IS NOT NULL)),
  CHECK(line_id IS NULL OR source_key=line_id),
  CHECK(source NOT IN ('pass','daily') OR until_ms IS NOT NULL),
  PRIMARY KEY(player_id,item_id,source,source_key),
  FOREIGN KEY(line_id,player_id) REFERENCES fulfilled(line_id,account_id)
) STRICT;
CREATE INDEX inventory ON entitlements(player_id,until_ms) WHERE revoked_ms IS NULL;
CREATE TABLE loadout (
  player_id TEXT NOT NULL REFERENCES players, slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 8),
  preferred_item TEXT NOT NULL REFERENCES items, PRIMARY KEY(player_id,slot)
) STRICT;
