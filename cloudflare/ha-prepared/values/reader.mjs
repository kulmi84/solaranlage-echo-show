import { metrics } from './self-host-metrics.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const key = /^[0-9a-f]{64}$/;
const origin = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/;
const limit = 24576;

function unavailable() {
  return Object.assign(new Error('snapshot_unavailable'), { code: 'snapshot_unavailable', status: 503 });
}

async function boundedJSON(response) {
  const reader = response.body?.getReader();
  if (!reader) throw unavailable();
  const buffer = new Uint8Array(limit);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.byteLength > limit) {
      void reader.cancel().catch(() => {});
      throw unavailable();
    }
    buffer.set(value, length);
    length += value.byteLength;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
}

function time(value, now) {
  if (typeof value !== 'string' || value.length !== 24 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) throw unavailable();
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp) || stamp > now + 60000 || new Date(stamp).toISOString() !== value) throw unavailable();
  return value;
}

async function remoteReading(row, env, now, fetchSource) {
  try {
    const source = JSON.parse(env.SELF_HOST_SOURCE || '{}');
    if (!origin.test(source.origin) || !uuid.test(source.tenant) || !key.test(source.readKey)
      || !key.test(source.writeHash) || source.writeHash !== row.write_hash) throw unavailable();
    const response = await fetchSource(source.origin + '/self-host/v1/snapshot', {
      redirect: 'manual',
      signal: AbortSignal.timeout(2000),
      headers: { Authorization: 'Bearer ' + source.readKey, Accept: 'application/json' }
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw unavailable();
    }
    const snapshot = await boundedJSON(response);
    if (snapshot.tenant !== source.tenant || !snapshot.live || typeof snapshot.live !== 'object'
        || Array.isArray(snapshot.live) || !snapshot.live.display) throw unavailable();
    const live = metrics({ ...snapshot.live, kind: 'live' });
    if (!live.display) throw unavailable();
    let history = null, historyAt = null;
    if (snapshot.history !== null) {
      if (!snapshot.history || typeof snapshot.history !== 'object' || Array.isArray(snapshot.history)) throw unavailable();
      history = metrics({ ...snapshot.history, kind: 'history' });
      historyAt = time(snapshot.historyAt, now);
    } else if (snapshot.historyAt !== null) {
      throw unavailable();
    }
    return {
      live_at: time(snapshot.liveAt, now),
      live_json: JSON.stringify(live),
      history_at: historyAt,
      history_json: history && JSON.stringify(history)
    };
  } catch {
    throw unavailable();
  }
}

// Called only after the existing grant, registration or delivery checks.
export async function selfHostedReading(row, env, now, { cache = env.__selfHostCache, fetchSource = globalThis.fetch } = {}) {
  const household = row.id ?? row.household;
  if (!env.SELF_HOST_HOUSEHOLD || household !== env.SELF_HOST_HOUSEHOLD) return row;
  if (env.SELF_HOST_ENABLED !== 'true' || !uuid.test(household)) throw unavailable();
  // Sharing the remote read does not share the binding or authorization of another device.
  const cacheKey = row.write_hash;
  let pending = cache?.get(cacheKey);
  if (!pending) {
    pending = remoteReading(row, env, now, fetchSource);
    cache?.set(cacheKey, pending);
  }
  const measurement = await pending;
  const seconds = Math.floor(Math.max(now, Date.now()) / 1000);
  const current = await env.DB.prepare(
    'SELECT 1 FROM households h WHERE h.id=? AND h.write_hash=? AND h.disabled=0 ' +
    'AND (EXISTS(SELECT 1 FROM access_tokens a WHERE a.tenant=h.id AND a.expires>?) ' +
    'OR EXISTS(SELECT 1 FROM refresh_tokens r WHERE r.tenant=h.id AND r.expires>?))'
  ).bind(household, row.write_hash, seconds, seconds).first();
  if (!current) throw unavailable();
  return { ...row, ...measurement };
}
