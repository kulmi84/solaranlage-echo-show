CREATE TABLE IF NOT EXISTS echo_delivery_backoff(namespace TEXT NOT NULL, device_id TEXT NOT NULL, attempts INTEGER NOT NULL, retry_at INTEGER NOT NULL, PRIMARY KEY(namespace,device_id));
