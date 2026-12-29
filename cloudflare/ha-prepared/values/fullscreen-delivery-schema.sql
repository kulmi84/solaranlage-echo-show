-- Independent, OAuth-started fullscreen delivery; never a widget registration.
CREATE TABLE IF NOT EXISTS echo_fullscreen_deliveries (
 device_id TEXT PRIMARY KEY, subject_hash TEXT NOT NULL, capability TEXT NOT NULL,
 occurred_at INTEGER NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS echo_fullscreen_delivery_expiry ON echo_fullscreen_deliveries(expires_at);
