-- Local selection is loaded only during an approved migration.
CREATE TABLE IF NOT EXISTS hosting_existing_selection (
  tenant TEXT PRIMARY KEY REFERENCES households(id) ON DELETE CASCADE
);

-- The confirmed selection becomes immutable through the cutover batch.
CREATE TABLE IF NOT EXISTS hosting_existing_households (
  tenant TEXT PRIMARY KEY REFERENCES households(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS hosting_cutover (
  id INTEGER PRIMARY KEY CHECK(id=1)
);

CREATE TABLE IF NOT EXISTS hosting_grants (
  tenant TEXT PRIMARY KEY REFERENCES households(id) ON DELETE CASCADE,
  generation TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('existing','hosted','self_hosted'))
);

CREATE TABLE IF NOT EXISTS hosting_oauth_choices (
  code_hash TEXT PRIMARY KEY REFERENCES oauth_codes(hash) ON DELETE CASCADE,
  claim TEXT,
  plan TEXT NOT NULL CHECK (plan IN ('existing','hosted','self_hosted'))
);

CREATE TABLE IF NOT EXISTS hosting_subscriptions (
  tenant TEXT PRIMARY KEY REFERENCES households(id) ON DELETE CASCADE,
  subject_hash TEXT NOT NULL UNIQUE,
  generation TEXT NOT NULL,
  product_id TEXT NOT NULL,
  subscription_id TEXT,
  valid_until INTEGER NOT NULL,
  cancellation_until INTEGER NOT NULL DEFAULT 0,
  observed_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS hosting_subscription_purchase
ON hosting_subscriptions (product_id, subscription_id) WHERE subscription_id IS NOT NULL;

-- Only an actually exchanged authorization code changes the tariff.
-- Token renewal has no write path to this table.
CREATE TRIGGER IF NOT EXISTS hosting_relink
AFTER UPDATE OF used ON oauth_codes
WHEN OLD.used=0 AND NEW.used=1
  AND EXISTS (SELECT 1 FROM hosting_oauth_choices WHERE code_hash=NEW.hash)
BEGIN
  INSERT INTO hosting_grants(tenant,generation,plan)
    SELECT NEW.tenant,NEW.hash,plan FROM hosting_oauth_choices WHERE code_hash=NEW.hash
    ON CONFLICT(tenant) DO UPDATE SET generation=excluded.generation,plan=excluded.plan;
  DELETE FROM access_tokens WHERE tenant=NEW.tenant;
  DELETE FROM refresh_tokens WHERE tenant=NEW.tenant;
  UPDATE echo_value_devices SET active=0 WHERE household=NEW.tenant AND active=1;
END;
